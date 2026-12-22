import { h, options } from './wonder-common.js?v=20261208-review-submission-order';
import { shortDate, dayName } from './wonder-mission-periods.js?v=20261222-break';
import { formats, calendarFor, dateTitle, newItem } from './wonder-week-plan.js?v=20261222-break';

import { activeRows, slot, edits, checkRows, combine, sheetHeader, parseSheet, exportSheet } from './wonder-plan-editor.js?v=20261216-six';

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
  const weekOptions=i=>options(weeks.map(w=>[w.index,w.title]),i);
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
  function topicOrder(row) {
    const index=presets.findIndex(([title])=>title===row.title);
    return index<0?presets.length:index;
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
      <div class="wp-tools"><button data-bulk>일괄 편집</button><button data-sheet>엑셀 붙여넣기</button><button data-copy>복사·반복</button></div>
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
          <button data-duplicate>이날 미션을 다른 요일에도 추가</button>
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
    find('[data-duplicate]').hidden=!map.has(activeDay);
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
    find('[data-add]').textContent=d<plan.today?'지난 날짜':'+ 미션 추가';
    refreshGrid();
    if (scroll && matchMedia('(max-width: 900px)').matches) find('.wp-editor').scrollIntoView({block:'nearest'});
  }
  function popup(title,inner,action,key='apply') {
    dialog.innerHTML=`<h3 id="wp-review">${title}</h3>${inner}<p role="alert"></p>
      <div class="wm-actions"><button data-back>돌아가기</button><button class="primary" data-${key}>${action}</button></div>`;
    dialog.showModal();
    dialog.scrollTop=0;
  }
  function picks(values,mark,attr) {
    return `<div class="wp-picks">${values.map(([v,label])=>`<label><input type="checkbox" data-${attr} value="${v}" ${mark(v)?'checked':''}><span>${label}</span></label>`).join('')}</div>`;
  }
  function range() {
    return `<fieldset><legend>적용할 주차</legend>${picks(weeks.map(w=>[w.index,(w.index+1)+'주']),i=>weeks[i].days.at(-1)>=plan.today,'pick-week')}</fieldset>
      <fieldset><legend>반복할 요일</legend>${picks(weeks[0].days.map(d=>[dayName(d),dayName(d)]),()=>true,'pick-day')}</fieldset>`;
  }
  const checked=key=>all('[data-'+key+']:checked').map(el=>el.value);
  function chosenDays() {
    const selected=checked('pick-week'), weekdays=checked('pick-day');
    return weeks.filter(w=>selected.includes(String(w.index))).flatMap(w=>w.days).filter(d=>weekdays.includes(dayName(d)) && d>=plan.today);
  }
  const presets=[['보이스','audio'],['스피치','video'],['답변','text'],['기업분석','text']];
  const selectedRows=()=>activeRows(rows).filter(t=>!t.locked && t.day>=plan.today);
  let mode;
  function bulkField(t) {
    return `<div class="wp-batch">${fields(t)}<button data-drop>이 줄 삭제</button></div>`;
  }
  function bulk() {
    mode='bulk';
    const titles=[...new Set(selectedRows().map(t=>t.title.trim()).filter(Boolean))];
    popup('일괄 편집',`<div class="wp-tabs"><button data-mode="add" aria-pressed="true">새 미션 등록</button><button data-mode="edit" aria-pressed="false" ${titles.length?'':'disabled'}>같은 제목 수정</button></div>
      ${range()}<p data-amount></p>
      <div data-create><button data-starter>보이스·스피치·답변·기업분석 불러오기</button>
        <div data-batch>${bulkField(newItem(activeDay))}</div><button data-more>+ 미션 한 줄 추가</button>
        <p class="hint">같은 날 같은 제목은 건너뜁니다.</p></div>
      <div data-edit hidden><label>수정할 미션<select name="match">${options(titles.map(t=>[t,t]))}</select></label>
        <p>체크한 항목만 바꿉니다. 같은 제목의 개별 수정분도 포함됩니다.</p>
        ${[['time','마감 시간','<input type="time" value="23:59">'],['kind','제출 방식','<select>'+options(Object.entries(formats))+'</select>'],['title','새 제목','<input maxlength="160">'],['prompt','과제 안내','<textarea rows="3" maxlength="12000"></textarea>']].map(([key,label,control])=>`<div class="wp-patch"><label class="choice"><input type="checkbox" data-patch="${key}">${label}</label>${control}</div>`).join('')}
      </div>`,'편집표에 적용');
    countTargets();
  }
  function countTargets() {
    const dates=chosenDays(), title=find('[name=match]').value;
    const n=selectedRows().filter(t=>t.title.trim()===title && dates.includes(t.day)).length;
    const create=!find('[data-create]').hidden;
    find('[data-amount]').textContent=create?`선택한 평일 ${dates.length}일 · 기본 마감 23:59`:`수정 가능 ${n}개 · 마감 및 작업 시작 건 제외`;
    find('[data-apply]').disabled=create?!dates.length:!n;
  }
  function sheet() {
    mode='sheet';
    popup('엑셀 붙여넣기',`<p>미션 복사 파일이나 엑셀에서 아래 순서로 붙여넣으세요. 첫 줄의 열 이름은 생략해도 됩니다.</p>
      <details><summary>챌린지 자동 인정과 유튜브 과제</summary>
      <p>안내 맨 앞에 [보신각 DAY 1] 또는 [영합각 DAY 1]처럼 적으세요. 개강 요일부터 평일 순서로 1~10을 붙입니다. 첫 주 월요일에 시작한 해당 챌린지에 참여한 학생만 연결됩니다.</p>
      <p>심화과제는 안내에 유튜브 주소를 붙이고 결과 제출 방식을 선택하세요. 시청만으로는 제출되지 않습니다.</p></details>
      <div class="wp-sample">${sheetHeader.map(s=>'<span>'+s+'</span>').join('')}<span>1</span><span>${dayName(days[0])}</span><span>보이스</span><span>음성</span><span>23:59</span><span>발음 연습</span></div>
      <button data-template>${weeks.length}주 기본 4종 양식 받기 (.tsv)</button>
      <div class="wp-line"><button data-example>예시 넣기</button><button data-download>현재 표 내려받기</button></div>
      <textarea data-paste rows="7" aria-label="미션 표 붙여넣기" placeholder="여기에 표를 붙여넣으세요"></textarea>
      <p>제출 방식은 글·음성·영상 중 하나입니다. 빈 마감 시간은 23:59로 채웁니다.</p>
      <label class="choice"><input type="checkbox" data-replace>같은 날 같은 제목의 미션도 수정</label>
      <p class="hint">체크하면 해당 미션의 방식·마감·안내가 교체됩니다. 빈 안내는 지워집니다. 표에 없는 미션은 유지합니다.</p>`,'편집표에 적용');
  }
  function download(template) {
    const source=template ? days.flatMap(day=>presets.map(([title,kind])=>newItem(day,{title,kind}))) : rows;
    const content=exportSheet(source,weeks);
    const url=URL.createObjectURL(new Blob(['\uFEFF'+content],{type:'text/tab-separated-values;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=url;
    a.download=groupName()+'-'+weeks.length+'주-'+(template?'기본양식':'미션표')+'.tsv';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  function copy(oneDay) {
    mode=oneDay?'day':'copy';
    if (oneDay) {
      popup(dateTitle(activeDay)+' 미션 복사',`<p>같은 주에 추가할 요일을 선택하세요.</p>
        ${picks(weeks[weekIndex].days.filter(d=>d!==activeDay && d>=plan.today).map(d=>[d,dayName(d)]),()=>false,'target')}
        <p>같은 날 같은 제목은 유지합니다.</p>`,'편집표에 추가');
    } else {
      popup('복사·반복',`<label>가져올 반<select data-from>${groupOptions(group)}</select></label>
        <label>가져올 주차<select data-origin>${weekOptions(weekIndex)}</select></label>
        <div data-receive><fieldset><legend>붙여넣을 주차</legend><div data-week-picks></div></fieldset></div>
        <p data-explain></p><p class="hint">마감·작업 시작·개별 수정·취소 기록은 유지합니다. 제출본과 댓글은 복사하지 않습니다.</p>`,'편집표에 적용');
      copyHint();
    }
  }
  function copyHint() {
    const same=find('[data-from]').value===group, select=find('[data-origin]');
    const source=select.value==='all' && same ? weekIndex : select.value;
    select.innerHTML=(same?'':'<option value="all">전체 주차</option>')+(same?weekOptions(-1):options(weeks.map(w=>[w.index,(w.index+1)+'주차']),-1));
    select.value=source;
    const whole=select.value==='all';
    find('[data-receive]').hidden=whole;
    find('[data-week-picks]').innerHTML=picks(weeks.filter(w=>w.days.at(-1)>=plan.today && (!same||w.index!==Number(source))).map(w=>[w.index,(w.index+1)+'주']),
      i=>same&&Number(source)===weekIndex ? i>weekIndex : i===weekIndex,'target');
    find('[data-explain]').textContent=same?'편집 중인 주의 미션을 같은 요일에 반복합니다. 이미 연결된 미션은 수정하며, 다른 미션과 제목이 겹치면 건너뜁니다.':
      `‘${groupName()}’에 같은 요일로 ${whole?'전체 기간을 ':''}추가합니다. 기존 미션은 유지합니다.`;
  }
  function getBatch() {
    return all('.wp-batch').map(el=>Object.fromEntries([...el.querySelectorAll('[name]')].map(x=>[x.name,x.value])));
  }
  async function apply() {
    const incoming=[];
    let method='add';
    if(mode==='sheet') {
      incoming.push(...parseSheet(find('[data-paste]').value,weeks));
      if(find('[data-replace]').checked) method='replace';
    } else if(mode==='bulk') {
      const dates=chosenDays();
      if(!find('[data-create]').hidden) {
        const batch=getBatch();
        for(const day of weeks[0].days) for(const fields of batch) {
          const template=newItem(day,fields);
          for(const d of dates.filter(d=>dayName(d)===dayName(day))) incoming.push({...template,day:d});
        }
      } else {
        method='edit';
        const patch={};
        for(const box of all('[data-patch]:checked')) patch[box.dataset.patch]=box.parentElement.nextElementSibling.value;
        if (patch.title!=null) patch.title=patch.title.trim();
        if(!Object.keys(patch).length) throw Error('바꿀 항목을 체크해 주세요.');
        for(const t of selectedRows()) {
          if(dates.includes(t.day) && t.title.trim()===find('[name=match]').value) incoming.push({...t,patch});
        }
      }
    } else if(mode==='day') {
      for(const d of checked('target')) for(const t of activeRows(rows)) if(t.day===activeDay) incoming.push(newItem(d,t));
    } else {
      const from=find('[data-from]').value, source=find('[data-origin]').value;
      const same=from===group, whole=source==='all';
      const targets=whole ? weeks.map(w=>w.index) : checked('target').map(Number);
      if(!targets.length) throw Error('붙여넣을 주차를 선택해 주세요.');
      const origin=same?plan:await request(from);
      if(origin.start!==plan.start || origin.weeks!==plan.weeks) throw Error('교육 기간이 달라 다시 확인해 주세요.');
      const sourceWeeks=same?weeks:calendarFor(origin);
      const list=activeRows(same?rows:origin.items);
      const copies=new Map();
      if(same) method='repeat';
      for(const i of targets) {
        const src=sourceWeeks[whole?i:Number(source)];
        for(const t of list) {
          const index=src.days.indexOf(t.day);
          if(index<0)continue;
          const d=weeks[i].days[index];
          const item=newItem(d,t);
          if(!copies.has(t.series)) copies.set(t.series,item.series);
          item.series=same?t.series:copies.get(t.series);
          incoming.push(item);
        }
      }
    }
    if(!incoming.length) throw Error('적용할 미션과 대상 날짜를 확인해 주세요.');
    const result=combine(rows,incoming,plan.today,method);
    if(!result.added && !result.updated) throw Error(`변경할 내용이 없습니다. 중복·지난 날짜·보호된 미션 등 ${result.skipped}개를 유지했습니다.`);
    savePoint();
    rows=result.rows;
    dialog.close();
    selectDay(activeDay);
    notify(`추가 ${result.added}개 · 수정 ${result.updated}개`+(result.skipped?` · 유지 ${result.skipped}개`:'')+' · 저장 전');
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
      <ul>${list}</ul><p>공개된 주차는 저장 즉시 반영됩니다. 이후 주차는 첫날 한국 시간 0시에 공개됩니다.</p>`,changes.length+'개 저장','save');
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
    t.manual=true; t.open=true; t.repeated=false;
    row.querySelector('strong').textContent=t.title||'새 미션';
    row.querySelector('small').textContent=formats[t.kind]+' · '+t.time;
    refreshGrid();notify();
  };
  panel.onchange=e=>{
    const el=e.target;
    if(el.matches('[data-group]')) {
      if(discard())load(el.value,weekIndex);else el.value=group;
    }
    if(el.matches('[data-from],[data-origin]'))copyHint();
    if(el.matches('[data-pick-week],[data-pick-day],[name=match]'))countTargets();
    if(el.closest('.wp-patch')&&!el.matches('[data-patch]')) el.closest('.wp-patch').querySelector('input').checked=true;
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
      else if('add' in k){
        savePoint();
        rows.push({...newItem(activeDay),open:true});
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
      } else if('bulk' in k)bulk();
      else if('sheet' in k)sheet();
      else if('duplicate' in k||'copy' in k)copy('duplicate' in k);
      else if('download' in k || 'template' in k)download('template' in k);
      else if('example' in k){
        const area=find('[data-paste]');
        if(!area.value.trim()||confirm('붙여넣은 내용을 예시로 바꿀까요?')) {
          area.value=sheetHeader.join('\t')+'\n'+weeks.map(w=>[w.index+1,dayName(w.days[0]),'보이스','음성','23:59',`${w.index+1}주차 발음 연습`].join('\t')).join('\n');
        }
      } else if('mode' in k){
        for(const btn of all('[data-mode]'))btn.setAttribute('aria-pressed',String(btn===button));
        find('[data-create]').hidden=k.mode==='edit';
        find('[data-edit]').hidden=k.mode==='add';
        countTargets();
      } else if('drop' in k)button.closest('.wp-batch').remove();
      else if('more' in k){
        find('[data-batch]').insertAdjacentHTML('beforeend',bulkField(newItem(activeDay)));
        find('.wp-batch:last-child input').focus();
      } else if('starter' in k){
        if(getBatch().some(t=>t.title||t.prompt)&&!confirm('입력한 줄을 기본 4종으로 바꿀까요?'))return;
        find('[data-batch]').innerHTML=presets.map(([title,kind])=>bulkField(newItem(activeDay,{title,kind}))).join('');
      } else if('apply' in k){
        busy=true;dialog.inert=true;
        dialog.oncancel=e=>{if(busy)e.preventDefault();};
        await apply();
      }
    } catch(error) {
      if(dialog?.open) {
        const alert=find('dialog [role=alert]');
        alert.textContent=error.message;
        alert.scrollIntoView({block:'nearest'});
        find('[data-back]').disabled=false;
        if('save' in k){button.disabled=false;button.textContent='다시 저장';}
      } else notify(error.message,true);
    } finally {busy=false;if(dialog)dialog.inert=false;}
  };
  await load(group,Number(params.get('week'))-1);
}
