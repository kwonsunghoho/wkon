import { h, options } from './wonder-common.js?v=20261208-review-submission-order';
import { shortDate, dayName } from './wonder-mission-periods.js?v=20261222-break';
import { formats, calendarFor, dateTitle, newItem } from './wonder-week-plan.js?v=20261222-break';

import { activeRows, slot, edits, checkRows } from './wonder-plan-editor.js?v=20261222-simple';

export async function weekPlan(host, desk) {
  const groups = desk.groups.filter(g => g.kind === 'class');
  const program = desk.program.id;
  const panel = document.createElement('section');
  panel.className = 'wm-plan';
  host.replaceChildren(panel);
  if (!groups.length) {
    panel.textContent = '등록·반 배정에서 클래스를 먼저 만들어 주세요.';
    return;
  }
  const find = s => panel.querySelector(s);
  const groupOptions = id => options(groups.map(g => [g.id,g.name]),id);
  const params = new URLSearchParams(location.search);
  let group = groups.find(g => g.id === params.get('class'))?.id ?? groups[0].id;
  async function request(id, changes) {
    const p = { program, class:id };
    if (changes) Object.assign(p,{ revision:plan.revision,changes });
    const { data,error } = await MONC.sb.rpc('wonder_week_plan',{ p_action:changes ? 'save' : 'list',p });
    if (error) {
      if (['PGRST202','42883'].includes(error.code)) throw Error('주간 편성 연결 전입니다. 미션 현황에서 개별 등록을 이용해 주세요.');
      if (error.code === '42501') throw Error('기수와 반, 관리자 권한을 확인해 주세요.');
      if (['P0001','40001'].includes(error.code) && error.message) throw Error(error.message);
      throw Error('일정을 확인하지 못했습니다. 새로고침 후 다시 확인해 주세요.');
    }
    return data;
  }
  const discard = () => !panel.hasAttribute('data-unsaved') || confirm('저장하지 않은 전체 편성을 버리고 이동할까요?');
  let rows=[], undo=[], dialog, days, weekIndex, activeDay, plan, weeks, busy=false;
  const groupName=()=>groups.find(g=>g.id===group).name;
  const all=s=>[...panel.querySelectorAll(s)];
  const weekOf=d=>weeks.findIndex(w=>w.days.includes(d));
  const startOf=i=>weeks[i].start;
  const savePoint=()=>{
    undo.push(rows.map(t=>({...t})));
    if (undo.length>30) undo.shift();
  };
  function notify(text='',error=false) {
    const el=find('[data-status]');
    el.textContent=text;
    el.classList.toggle('is-error',error);
  }
  async function load(id,index) {
    busy=true;
    panel.inert=true;
    try {
      const result=await request(id);
      if (!panel.isConnected) return;
      group=id;
      plan=result;
      weeks=calendarFor(plan);
      days=weeks.flatMap(w=>w.days);
      const current=weeks.find(w=>w.days.some(d=>d>=plan.today)) || weeks.at(-1);
      const week=weeks[index] || current;
      activeDay=week.days.find(d=>d>=plan.today)||week.days[0];
      render();
    } catch(e) {
      if (plan) {
        find('[data-group]').value=group;
        notify(e.message,true);
      } else panel.innerHTML=`<p role="alert">${h(e.message)}</p><button data-refresh>다시 시도</button>`;
    } finally {busy=false; panel.inert=false;}
  }
  const topics=['보이스','스피치','답변','기업분석'];
  function topicOrder(row) {
    const index=topics.indexOf(row.title);
    return index<0?topics.length:index;
  }
  function render() {
    rows=plan.items.filter(t=>days.includes(t.day)).map(t=>({...t})).sort((a,b)=>
      a.day.localeCompare(b.day) || (a.time||'').localeCompare(b.time||'') ||
      topicOrder(a)-topicOrder(b) ||
      (a.title||'').localeCompare(b.title||'','ko'));
    undo=[];
    panel.innerHTML=`
      <header class="wp-title"><h2>미션 관리</h2><select data-group aria-label="편성할 반">${groupOptions(group)}</select>
        <button data-refresh aria-label="새로고침" title="새로고침"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg></button></header>
      <div class="wp-columns">
        <div class="wp-calendar">
          <div class="wp-band"><div><strong>${weeks.length}주 미션표</strong><small>${shortDate(plan.start)} – ${shortDate(weeks.at(-1).end)} · 한국 시간</small></div>
          <div data-count></div></div>
          <div class="wp-grid"><span>주차</span>${weeks[0].days.map(d=>`<span>${dayName(d)}</span>`).join('')}
          ${weeks.map(w=>`<strong>${w.index+1}주</strong>`+w.days.map(d=>`<button data-planned="${d}"><time datetime="${d}">${shortDate(d).replace(/^0/,'').replace('/0','/')}</time><b></b></button>`).join('')).join('')}</div>
          <p class="wp-key"><span>날짜를 눌러 편집</span><span><i></i>저장 전</span><span>– 비어 있음</span></p>
        </div>
        <section class="wp-editor">
          <div class="wp-nav"><button aria-label="이전 평일" data-step="-1">‹</button><h3 data-day-title></h3><button aria-label="다음 평일" data-step="1">›</button><button data-top>전체표</button></div>
          <p class="wp-release"></p>
          <div data-rows></div>
          <button data-add>+ 미션 추가</button>
          <button data-fullbody hidden>+ 전신 답변 영상</button>
          <button data-intro>+ 1분 자기소개 (가로모드)</button>
        </section>
      </div>
      <footer><p data-status role="status"></p><div class="wp-foot"><button data-undo>되돌리기</button><button class="primary" data-preview>변경 내용 확인</button></div></footer>
      <dialog aria-labelledby="wp-review"></dialog>`;
    dialog=find('dialog');
    selectDay(activeDay);
  }
  function refreshGrid() {
    const changes=edits(plan,rows);
    const dirty=new Set(changes.map(t=>t.day));
    const live=activeRows(rows);
    panel.toggleAttribute('data-unsaved',!!changes.length);
    find('[data-preview]').textContent=changes.length ? `변경 ${changes.length}개 확인` : '변경 내용 확인';
    find('[data-preview]').disabled=!changes.length;
    find('[data-undo]').disabled=!undo.length;
    const map=new Map();
    for(const t of live) {
      if(!map.has(t.day)) map.set(t.day,[]);
      map.get(t.day).push(t.title||'새 미션');
    }
    find('[data-count]').innerHTML=`<b>${live.length}개</b><small>${map.size}일 / ${days.length}일 편성</small>`;
    for (const btn of all('[data-planned]')) {
      const d=btn.dataset.planned, items=map.get(d)||[];
      btn.setAttribute('aria-pressed',String(d===activeDay));
      btn.classList.toggle('is-dirty',dirty.has(d));
      btn.classList.toggle('is-past',d<plan.today);
      btn.classList.toggle('is-empty',!items.length);
      btn.querySelector('b').textContent=items.length?items.length+'개':'–';
      btn.title=items.join(', ')||'미션 없음';
      btn.setAttribute('aria-label',`${dateTitle(d)} ${items.length}개${dirty.has(d)?' 저장 전':''}`);
    }
    find('.wp-foot').hidden=!changes.length && !undo.length;
  }
  function fields(t) {
    return `<div class="wp-fields"><label>미션 제목<input name="title" required maxlength="160" value="${h(t.title)}"></label>
      <div><label>제출 방식<select name="kind">${options(Object.entries(formats),t.kind)}</select></label>
      <label>마감 시간<input name="time" type="time" required value="${h(t.time)}"></label></div>
      <label>과제 안내<textarea name="prompt" rows="3" maxlength="12000">${h(t.prompt)}</textarea></label></div>`;
  }
  function rowHtml(t,i) {
    if(t.remove) return `<div class="wp-removed"><del>${h(t.title)}</del><button data-restore="${i}">취소 철회</button></div>`;
    return `<details class="wp-item" data-row="${i}" ${t.open?'open':''}><summary><span><strong>${h(t.title||'새 미션')}</strong><small>${formats[t.kind]} · ${h(t.time)}${t.locked?' · '+h(t.locked):t.single?' · 개별 수정':''}</small></span></summary>
      ${t.locked?`<p>${h(t.prompt||'안내 없음')}</p><p class="hint">기록 보호를 위해 조회만 가능합니다.</p>`:
        fields(t)+`<button class="wp-remove" data-remove="${i}">${t.id?'이 미션 취소':'입력 삭제'}</button>`}</details>`;
  }
  function selectDay(d,scroll=false) {
    activeDay=d;
    weekIndex=weekOf(d);
    const url=new URL(location.href);
    url.searchParams.set('class',group);
    url.searchParams.set('week',weekIndex+1);
    url.searchParams.set('day',d);
    for(const k of ['mission','state'])url.searchParams.delete(k);
    history.replaceState(null,'',url);
    const release=startOf(weekIndex);
    find('[data-day-title]').textContent=`${weekIndex+1}주차 · ${dateTitle(d)}`;
    find('[data-step="-1"]').disabled=d===days[0];
    find('[data-step="1"]').disabled=d===days.at(-1);
    find('.wp-release').textContent=release>plan.today?`${dateTitle(release)} 00:00 학생 공개 예정`:'공개된 주차입니다. 저장하면 바로 반영됩니다.';
    find('[data-rows]').innerHTML=rows.map((t,i)=>t.day===d&&!t.cancelled?rowHtml(t,i):'').join('')||'<p class="wp-empty">이날은 편성된 미션이 없습니다.</p>';
    find('[data-add]').disabled=d<plan.today;
    find('[data-fullbody]').hidden=weekIndex<1 || d<plan.today || activeRows(rows).some(t=>t.day===d && t.title.replace(/\s/g,'')==='전신답변영상');
    find('[data-intro]').hidden=d<plan.today || activeRows(rows).some(t=>t.day===d && /^1분자기소개(\(가로모드\))?$/.test(t.title.replace(/\s/g,'')));
    find('[data-add]').textContent=d<plan.today?'지난 날짜':'+ 미션 추가';
    refreshGrid();
    if (scroll && matchMedia('(max-width: 900px)').matches) find('.wp-editor').scrollIntoView({block:'nearest'});
  }
  function popup(title,inner,action) {
    dialog.innerHTML=`<h3 id="wp-review">${title}</h3>${inner}<p role="alert"></p>
      <div class="wm-actions"><button data-back>돌아가기</button><button class="primary" data-save>${action}</button></div>`;
    dialog.showModal();
    dialog.scrollTop=0;
  }
  function preview() {
    const invalid=checkRows(rows);
    if(invalid) {
      invalid.row.open=true;
      selectDay(invalid.row.day,true);
      notify(invalid.message,true);
      return;
    }
    const changes=edits(plan,rows);
    if(!changes.length) return;
    const removed=changes.filter(t=>t.remove).length,added=changes.filter(t=>!t.id).length;
    const before=new Map(plan.items.map(t=>[slot(t),t]));
    const list=changes.map(t=>{
      const old=before.get(slot(t)),action=t.remove?'취소':old?'수정':'추가';
      const details=old&&!t.remove?[
        old.title!==t.title&&`기존 제목 ${h(old.title)}`,old.kind!==t.kind&&`${formats[old.kind]} → ${formats[t.kind]}`,
        old.time!==t.time&&`${h(old.time)} → ${h(t.time)}`,old.prompt!==t.prompt&&(t.prompt?'안내 변경':'안내 삭제')].filter(Boolean).join(' · '):'';
      return `<li><b>${weekOf(t.day)+1}주 · ${dateTitle(t.day)} · ${action}</b><br>${h(t.title)} · ${formats[t.kind]} · ${h(t.time)}
        ${details?'<small>'+details+'</small>':''}${t.prompt&&!t.remove?`<details><summary>과제 안내</summary><p>${h(t.prompt)}</p></details>`:''}</li>`;
    }).join('');
    popup(h(groupName())+' · 변경 확인',`<p>추가 ${added}개 · 수정 ${changes.length-added-removed}개 · 취소 ${removed}개</p>
      <ul>${list}</ul><p>공개된 주차는 저장 즉시 반영됩니다. 이후 주차는 첫날 한국 시간 0시에 공개됩니다.</p>`,changes.length+'개 저장');
  }
  panel.addEventListener('toggle',e=>{
    if(e.target.isConnected && e.target.matches('[data-row]'))rows[e.target.dataset.row].open=e.target.open;
  },true);
  panel.addEventListener('focusin',e=>{
    if(e.target.closest('[data-row]')) delete e.target.dataset.tracked;
  });
  panel.oninput=e=>{
    const el=e.target,row=el.closest('[data-row]');
    if(!row || !el.name)return;
    if(!el.dataset.tracked){savePoint();el.dataset.tracked='1';}
    const t=rows[row.dataset.row];
    t[el.name]=el.value;
    t.open=true;
    row.querySelector('strong').textContent=t.title||'새 미션';
    row.querySelector('small').textContent=formats[t.kind]+' · '+t.time;
    refreshGrid();notify();
  };
  panel.onchange=e=>{
    const el=e.target;
    if(el.matches('[data-group]')) {
      if(discard())load(el.value,weekIndex);else el.value=group;
    }
  };
  panel.onclick=async e=>{
    const button=e.target.closest('button');
    if(!button||busy)return;
    const k=button.dataset;
    try {
      if('refresh' in k){if(discard())await load(group,weekIndex);return;}
      if(!dialog.open)notify();
      if(k.planned)selectDay(k.planned,true);
      else if(k.step)selectDay(days[days.indexOf(activeDay)+Number(k.step)]);
      else if('top' in k)panel.scrollIntoView({block:'start'});
      else if('add' in k || 'intro' in k || 'fullbody' in k){
        savePoint();
        const preset='fullbody' in k ? {title:'전신 답변 영상',kind:'video',prompt:'전신이 보이도록 직접 촬영한 답변 영상을 올려 주세요. 반에 공유하면 같은 반 친구들과 영상에 댓글을 남길 수 있어요.'} : 'intro' in k ? {title:'1분 자기소개 (가로모드)',kind:'video',prompt:'가로 화면으로 1분 자기소개를 촬영해 제출해 주세요. 반에 공유하면 같은 반 친구들과 영상에 댓글을 남길 수 있어요.'} : {};
        rows.push({...newItem(activeDay,preset),open:true});
        selectDay(activeDay);
        find(`[data-row="${rows.length-1}"] input`).focus();
      } else if('restore' in k || 'remove' in k) {
        savePoint();
        const i=Number(k.restore??k.remove);
        if(!rows[i].id)rows.splice(i,1);
        else rows[i].remove='remove' in k;
        selectDay(activeDay);
      } else if('undo' in k) {
        rows=undo.pop();
        selectDay(activeDay);
        notify('직전 변경을 되돌렸습니다.');
      } else if('preview' in k)preview();
      else if('back' in k)dialog.close();
      else if('save' in k){
        busy=true;
        button.disabled=true;
        find('[data-back]').disabled=true;
        dialog.oncancel=e=>{if(busy)e.preventDefault();};
        const changes=edits(plan,rows);
        button.textContent='저장 중…';
        plan=await request(group,changes);
        if(!panel.isConnected)return;
        dialog.close();render();
        notify(groupName()+' · '+changes.length+'개 변경을 저장했습니다.');
      }
    } catch(error) {
      if(dialog?.open) {
        const alert=find('dialog [role=alert]');
        alert.textContent=error.message;
        alert.scrollIntoView({block:'nearest'});
        find('[data-back]').disabled=false;
        if('save' in k){button.disabled=false;button.textContent='다시 저장';}
      } else notify(error.message,true);
    } finally {busy=false;}
  };
  await load(group,Number(params.get('week'))-1);
}
