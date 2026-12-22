import { h, options, rpc, run, when, notice, won } from './wonder-common.js?v=20261208-review-submission-order';
import { firstSchedule } from './wonder-placement.js?v=20261222-break';

const methods = { card:'카드', transfer:'계좌이체' };
const statuses = { confirmed:'완료', pending:'대기', investigate:'확인 필요', returned:'반환' };

async function tuition(program, change) {
  const { data, error } = await MONC.sb.rpc('wonder_class_tuition', {
    act:change ? 'confirm' : 'list', p:{program, ...change},
  });
  if (error || !data?.items) {
    if (error?.code === '42501') throw Error('관리자만 수강료를 확인할 수 있습니다.');
    if (['40001','P0001'].includes(error?.code)) throw Error(error.message);
    throw Error('수강료 기록을 확인할 수 없습니다. 명단을 다시 불러와 주세요.');
  }
  return data;
}

// 수업 담당과 원더로그 권한은 별개다. 명단이 늦게 와도 결제와 반 변경을 막지 않는다.
async function linkLogs(host) {
  const entries = [...host.querySelectorAll('[data-log-student]')];
  try {
    const {data,error}=await MONC.sb.rpc('wonder_log',{act:'list',p:{}});
    if (error || !Array.isArray(data)) return;
    const access=new Map(data.filter(x=>!x.trial && !x.mine).map(x=>[x.app,x.group]));
    for (const item of entries) {
      const id=item.dataset.logStudent;
      if (!item.isConnected || access.get(id)!==item.closest('[data-roster]').dataset.roster) continue;
      const link=document.createElement('a');
      link.className='wo-log';
      link.href='wonder-log.html?app='+encodeURIComponent(id);
      link.setAttribute('aria-label',item.firstElementChild.textContent+' 원더로그');
      link.textContent='원더로그';
      item.append(link);
    }
  } catch { /* 권한을 확인하지 못한 경우 바로가기를 표시하지 않는다. */ }
}

// 배정 화면에서 선발번호를 부여하는 작업과 분리한다.
export async function classList(host, desk, url, refresh, feedClasses=[]) {
  const root = document.createElement('section');
  root.textContent = '반별 명단을 불러오고 있습니다.';
  host.replaceChildren(root);
  let payments;
  try { payments = await tuition(desk.program.id); } catch { payments = null; }
  if (!root.isConnected) return;
  root.className = 'wo-list';
  showRoster(root,desk,url,refresh,payments,feedClasses);
}

function showRoster(host, desk, url, refresh, payments, feedClasses, expanded) {
  const first = desk.program.slug === 'wonder-1';
  const classes = desk.groups.filter((group) => group.kind === 'class');
  const time = (group) => (first && firstSchedule(group)?.time) || group.schedule?.time || when(group.starts_at);
  const students = desk.rows.filter(r => r.enrollment_id && classes.some(g => g.id === r.class_id));
  const payment = r => {
    const item = payments?.items[r.id];
    return item && item.group === r.class_id && item.enrollment === r.enrollment_id ? item : null;
  };
  const status = r => payment(r)?.status || r.tuition_pay;
  const count = (rows, value) => rows.filter(r => status(r) === value).length;
  const paidBy = method => students.filter(r => status(r)==='confirmed' && payment(r)?.method===method).length;
  const complete = count(students,'confirmed'), pending = count(students,'pending');
  const missing = students.some(r => !payment(r));
  const overview = members => {
    const done = count(members,'confirmed'), waiting = count(members,'pending');
    const rest = members.length - done - waiting;
    return `<span class="wo-counts"><span>완료 ${done}</span>${waiting ? `<span class="wo-wait">대기 ${waiting}</span>` : ''}${rest ? `<span>기타 ${rest}</span>` : ''}</span>`;
  };
  const link = (key, g) => h(url(key) + '&class=' + encodeURIComponent(g.id));
  const row = r => {
    const info=payment(r), state=status(r);
    const method = methods[info?.method] || '수단 미확인';
    const day = info?.planned?.split('-').map(Number);
    return `<li class="wo-person ${state==='pending' ? 'is-waiting' : ''}">
      <span class="wo-links" data-log-student="${h(r.id)}"><a href="wonder-training.html?app=${h(encodeURIComponent(r.id))}">${h(r.name)}</a></span>
      <span class="wo-method"><b data-status="${h(state)}">${h(statuses[state] || '미확인')}</b>${h(method)}${day ? `<small>${day[1]}/${day[2]} 결제 예정</small>` : ''}</span>
      <button type="button" data-move="${h(r.id)}" aria-label="${h(r.name)} 반 변경">반 변경</button>
      ${state==='pending' && info?.can_confirm ? `<button type="button" data-tuition="${h(r.id)}" aria-label="${h(r.name)} 결제 완료 처리">결제 완료 처리</button>` : ''}
    </li>`;
  };
  host.innerHTML = `<div class="wm-line"><h2>수강생 ${students.length}명</h2>
      <a class="wm-btn" data-desk-view="classes" href="${h(url('classes'))}">반·선생님 설정</a></div>
    <div class="wo-totals" aria-label="수강료 현황">
      <div><strong>결제 완료 ${complete}명</strong><span>계좌이체 ${paidBy('transfer')} · 카드 ${paidBy('card')}${complete-paidBy('transfer')-paidBy('card') ? ' · 미확인 '+(complete-paidBy('transfer')-paidBy('card')) : ''}</span></div>
      <strong class="wo-wait">대기 ${pending}명</strong>
    </div>
    ${missing ? '<div class="wo-warning" role="alert">결제수단을 불러오지 못한 학생이 있습니다. <button data-reload>다시 불러오기</button></div>' : ''}
    <div class="wo-grid">${classes.map((g) => {
      const members = students.filter(r => r.class_id === g.id)
        .sort((a,b) => Number(status(b)==='pending')-Number(status(a)==='pending') || String(a.name).localeCompare(b.name,'ko'));
      const open = expanded ? expanded.has(g.id) : count(members,'pending')>0 || matchMedia('(min-width: 1000px)').matches;
      return `<article>
        <div class="wo-title"><h3>${h(g.name)}</h3><strong>${h(time(g))}</strong><span>${members.length}명</span></div>
        <p>담당 선생님 · ${h(g.teachers?.map((t) => t.name).join(', ') || '미지정')}</p>
        <div class="wo-actions">
          <a href="${link('class-training', g)}">출석 체크</a><a href="${link('missions', g)}">미션 현황</a>${feedClasses.some(c=>c.id===g.id)?`<a href="${link('class-feed', g)}">반 피드</a>`:''}
        </div>
        ${members.length ? `<details data-roster="${h(g.id)}" ${open?'open':''}><summary>${h(g.name)} 명단 ${overview(members)}</summary><ul>${members.map(row).join('')}</ul></details>`
          : '<p>정식 배정된 학생이 없습니다.</p>'}
      </article>`;
    }).join('') || '<p>등록된 반이 없습니다.</p>'}</div>
    <dialog class="wo-confirm" aria-labelledby="tuitionHeading"></dialog>`;
  if (first) void linkLogs(host);
  const reload = host.querySelector('[data-reload]');
  if (reload) reload.onclick=run(refresh);
  const dialog = host.querySelector('dialog');
  for (const button of host.querySelectorAll('[data-tuition]')) {
    button.onclick = () => {
      const r = students.find(s=>s.id===button.dataset.tuition);
      const item = payment(r), group = classes.find(g=>g.id===r.class_id);
      if (!item?.can_confirm) return;
      dialog.innerHTML=`<h2 id="tuitionHeading">수강료 결제 확인</h2>
        <div class="wo-bill"><strong>${h(r.name)} 님 · ${h(group.name)}</strong><b>${h(won(payments.amount))}</b></div>
        <form><label>결제수단<select name="method" required>
        ${options([['','결제수단 선택'], ...Object.entries(methods)],item.method || '')}</select></label>
        <p>실제 결제를 마친 뒤 눌러 주세요. 여기서는 결제 완료 사실만 기록합니다.</p>
        <p role="alert"></p><div><button type="button" data-cancel autofocus>취소</button>
        <button class="primary" type="submit">결제 완료 저장</button></div></form>`;
      const form=dialog.querySelector('form'), method=form.elements.method;
      const save=form.querySelector('[type=submit]'), cancel=form.querySelector('[data-cancel]');
      let saving=false;
      cancel.onclick=()=>dialog.close();
      dialog.oncancel=e=>{if(saving)e.preventDefault();};
      form.onsubmit=async e=>{
        e.preventDefault();
        if (saving || !method.value) return;
        const chosen=method.value;
        saving=method.disabled=cancel.disabled=save.disabled=true;
        let updated;
        try {
          updated=await tuition(desk.program.id,{app:r.id,group:group.id,enrollment:r.enrollment_id,
            method:chosen,revision:item.revision,amount:payments.amount});
          if (updated.items[r.id]?.status!=='confirmed' || updated.items[r.id]?.method!==chosen) {
            throw Error('저장 결과를 확인하지 못했습니다. 명단을 다시 불러와 주세요.');
          }
        } catch (error) {
          saving=cancel.disabled=false;
          form.querySelector('[role=alert]').textContent=error.message;
          cancel.textContent='명단 새로고침';
          cancel.onclick=run(async()=>{dialog.close();await refresh();});
          return;
        }
        if (!host.isConnected) return;
        const expanded = new Set([...host.querySelectorAll('details[open]')].map(el=>el.dataset.roster));
        dialog.close();
        showRoster(host,desk,url,refresh,updated,feedClasses,expanded);
        const panel=host.querySelector('[data-roster="'+CSS.escape(group.id)+'"]');
        const done=document.createElement('p');
        done.className='wo-done';
        done.setAttribute('role','status');
        done.textContent=r.name+' 님 · '+methods[chosen]+' 결제 완료';
        panel.querySelector('summary').after(done);
        done.scrollIntoView({block:'nearest'});
      };
      dialog.showModal();
    };
  }
  for (const button of host.querySelectorAll('[data-move]')) {
    button.onclick = () => {
      const r = students.find((s) => s.id === button.dataset.move);
      const previous = classes.find((g) => g.id === r.class_id);
      const old = host.querySelector('.wo-move');
      old?.remove();
      if (old?.dataset.app === r.id) return;
      const box = document.createElement('div');
      box.className = 'wo-move';
      box.dataset.app = r.id;
      button.parentElement.append(box);
      if (r.reply !== 'accepted' || status(r) !== 'confirmed' || !r.final_at || Date.parse(r.final_at) > Date.now()) {
        box.textContent = '기존 배정 기준에 따라 합격 발표·등록 수락·수강료 확인 후 반을 변경할 수 있습니다.';
        return;
      }
      const choices = classes.filter((g) => g.id !== r.class_id && g.capacity > 0);
      if (!choices.length) {
        box.textContent = '정원이 설정된 다른 반이 없습니다.';
        return;
      }
      box.innerHTML = `<select aria-label="${h(r.name)} 이동할 반">${options([['', '이동할 반 선택'], ...choices.map((g) => [g.id, g.name + ' · ' + time(g)])])}</select>
        <button type="button" class="primary" disabled>변경</button><p role="status"></p>`;
      const target = box.querySelector('select'), save = box.querySelector('button');
      target.onchange = () => { save.disabled = !target.value; };
      target.focus();
      save.onclick = run(async () => {
        const next = choices.find((g) => g.id === target.value);
        if (!next || !confirm(r.name + ' 님을 ' + previous.name + '에서 ' + next.name + '으로 변경할까요?')) return;
        target.disabled = true;
        try {
          await rpc('place_class', { app: r.id, group: next.id });
        } catch (error) {
          target.disabled = false;
          box.querySelector('p').textContent = error.message;
          return;
        }
        if (!box.isConnected) return;
        box.remove();
        await refresh();
        notice(r.name + ' 님을 ' + next.name + '으로 변경했습니다.');
      });
    };
  }
}
