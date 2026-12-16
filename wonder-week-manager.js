import { h, options } from './wonder-common.js?v=20261208-review-submission-order';
import { shortDate, dayName } from './wonder-mission-periods.js?v=20261215a';
import { formats, calendarFor, dateTitle, newItem, changesFor } from './wonder-week-plan.js?v=20261216a';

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
  let plan, weeks, first, last, day, draft, busy = false, review;
  const active = () => weeks[first];
  const groupName = () => groups.find(g => g.id === group).name;
  const weekOptions = index => options(weeks.map(w => [w.index,w.title]),index);
  const discard = () => !panel.hasAttribute('data-unsaved') || confirm('저장하지 않은 주간 편성을 버리고 이동할까요?');
  const mark = () => panel.setAttribute('data-unsaved','');
  const message = (text, error = false) => {
    const status = find('[data-status]');
    status.textContent = text;
    status.classList.toggle('is-error',error);
  };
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
  function selectWeek(index, selectedDay) {
    first = last = index;
    const days = active().days;
    day = days.includes(selectedDay) ? selectedDay : days.find(d => d >= plan.today) || days[0];
    draft = plan.items.filter(t => !t.cancelled && days.includes(t.day)).map(t => ({...t}));
    panel.removeAttribute('data-unsaved');
    const url = new URL(location.href);
    url.searchParams.set('class',group);
    url.searchParams.set('week',first+1);
    url.searchParams.set('period','week');
    url.searchParams.set('day',days[0]);
    url.searchParams.delete('mission');
    url.searchParams.delete('state');
    history.replaceState(null,'',url);
    render();
  }
  async function load(id, index) {
    busy = true;
    panel.innerHTML = '<p role="status">주간 미션을 불러오는 중입니다.</p>';
    try {
      plan = await request(id);
      if (!panel.isConnected) return;
      group = id;
      weeks = calendarFor(plan);
      const current = Math.floor((Date.parse(plan.today)-Date.parse(plan.start))/604800000);
      selectWeek(weeks[index] ? index : Math.max(0,Math.min(weeks.length-1,current)));
    } catch (error) {
      panel.innerHTML = '<p role="alert">' + h(error.message) + '</p><button data-retry>다시 시도</button>';
      find('[data-retry]').onclick = () => load(id,index);
    } finally { busy = false; }
  }
  function daysHtml() {
    return active().days.map(d => {
      const n = draft.filter(t => t.day === d && !t.remove).length;
      return '<button type="button" data-planned="' + d + '" aria-pressed="' + (d===day) + '">' +
        '<strong>' + dayName(d) + '</strong><span>' + shortDate(d) + '</span><small>' + (n ? n+'개' : '–') + '</small></button>';
    }).join('');
  }
  function rowHtml(t,index) {
    const summary = '<span><strong>' + h(t.title || '새 미션') + '</strong><small>' +
      formats[t.kind] + ' · ' + h(t.time) + (t.locked ? ' · ' + h(t.locked) : t.single ? ' · 개별 수정' : '') + '</small></span>';
    if (t.remove) return '<div class="wp-removed"><del>' + h(t.title) + '</del><button data-undo="'+index+'">취소 되돌리기</button></div>';
    return '<details class="wp-item" data-row="' + index + '"' + (t.open ? ' open' : '') + '><summary>' + summary + '</summary>' +
      (t.locked ? '<p>' + h(t.prompt || '안내 없음') + '</p><p class="hint">' + h(t.locked) + ' · 기록 보호를 위해 조회만 가능합니다.</p>' :
      '<div class="wp-fields"><label>미션 제목<input name="title" required maxlength="160" value="' + h(t.title) + '"></label>' +
      '<div><label>제출 방식<select name="kind">' + options(Object.entries(formats),t.kind) + '</select></label>' +
      '<label>마감 시간<input name="time" type="time" required value="' + h(t.time) + '"></label></div>' +
      '<label>과제 안내<textarea name="prompt" rows="2" maxlength="12000">' + h(t.prompt) + '</textarea></label>' +
      '<button class="wp-remove" data-remove="' + index + '">' + (t.id ? '이 미션 취소' : '입력 삭제') + '</button></div>') +
      '</details>';
  }
  function showDay() {
    find('.wp-days').innerHTML = daysHtml();
    find('[data-day-title]').textContent = dateTitle(day) + ' 미션';
    find('[data-add]').disabled = day < plan.today;
    find('[data-add]').textContent = day < plan.today ? '지난 날짜' : '+ 미션 추가';
    find('[data-rows]').innerHTML = draft.map((t,i) => t.day === day ? rowHtml(t,i) : '').join('') ||
      '<p class="wp-empty">이날은 편성된 미션이 없습니다.</p>';
    find('[data-count]').textContent = '주간 미션 ' + draft.filter(t => !t.remove).length + '개';
    find('[data-copy-days]').hidden = !draft.some(t => t.day === day && !t.remove);
    find('[data-copy-days]').open = false;
    find('[data-targets]').innerHTML = active().days.filter(d => d!==day).map(d =>
      '<label class="choice"><input type="checkbox" value="'+d+'">'+dayName(d)+'요일</label>').join('');
  }
  function render() {
    const source = groups.find(g => g.id !== group)?.id || group;
    const releaseDay = new Date(Date.parse(plan.start) + first * 7 * 86400000).toISOString().slice(0,10);
    panel.innerHTML =
      '<header class="wp-title"><h2>미션 관리</h2><button data-refresh>새로고침</button></header>' +
      '<div class="wp-pickers"><label>편성할 반<select data-group>' + groupOptions(group) + '</select></label>' +
      '<label>교육 주차<select data-week>' + weekOptions(first) + '</select></label></div>' +
      '<p class="hint wp-release">' + (releaseDay > plan.today
        ? '학생 공개 예정 · ' + dateTitle(releaseDay) + ' 00:00 (한국 시간)'
        : '공개된 주차입니다. 저장하면 바로 반영됩니다.') + '</p>' +
      '<details class="wp-copy"><summary>다른 반·주차에서 복사</summary>' +
      '<div class="wp-pickers"><label>원본 반<select data-from>' + groupOptions(source) + '</select></label>' +
      '<label>원본 주차<select data-from-week>' + weekOptions(first) + '</select></label></div>' +
      '<p class="hint">기존 미션은 유지하고, 같은 요일에 같은 제목이 있으면 건너뜁니다.</p><button data-import>주간 미션 가져오기</button></details>' +
      '<div class="wp-calendar"><div><strong data-count></strong><span>월~금 · 기본 23:59</span></div>' +
      '<div class="wp-days" role="group" aria-label="미션 편성 날짜"></div></div>' +
      '<div class="wp-heading"><h3 data-day-title></h3><button data-add>+ 미션 추가</button></div>' +
      '<div data-rows></div><details class="wp-copy" data-copy-days><summary>이날 미션을 다른 요일에도 추가</summary>' +
      '<div data-targets></div><button data-duplicate>선택한 요일에 추가</button></details>' +
      '<div class="wp-range"><label>적용 범위<select data-until>' +
      options(weeks.slice(first).map(w=>[w.index,w.index===first ? '이번 주 변경한 날짜만' : (w.index+1)+'주차까지 매주 반복']),last) +
      '</select></label><label class="choice" data-extend hidden><input type="checkbox">변경하지 않은 미션도 반복</label>' +
      '<p class="hint" data-hint></p></div>' +
      '<footer><p data-status role="status"></p><button class="primary" data-preview>변경 내용 확인</button></footer>' +
      '<dialog aria-labelledby="wp-review"></dialog>';
    showDay();
    scopeHint();
  }
  function scopeHint() {
    find('[data-extend]').hidden = first === last;
    find('[data-hint]').textContent = first === last ? '이번 주에 변경한 날짜만 저장합니다. 마감은 한국 시간 기준입니다.' :
      '수정한 미션을 같은 요일에 반복합니다. 다른 주의 개별 수정·취소와 작업을 시작한 미션은 유지합니다.';
  }
  function addRows(rows) {
    const added = [];
    for (const row of rows) {
      if (row.day < plan.today) continue;
      if (draft.some(t=>t.day === row.day && t.title.trim() === row.title.trim())) continue;
      draft.push(row);
      added.push(row);
    }
    if (added.length) { mark(); day = added[0].day; }
    showDay();
    const skipped = rows.length - added.length;
    message((added.length ? added.length+'개를 추가했습니다. 저장 전입니다.' : '가져올 새 미션이 없습니다.') +
      (skipped ? ' 지난 날짜 또는 중복 '+skipped+'개 제외' : ''));
  }
  function preview() {
    for (const [i,t] of draft.entries()) {
      if (t.locked || t.remove) continue;
      if (!t.title.trim() || !t.time) {
        day = t.day; t.open = true; showDay();
        find('[data-row="'+i+'"] [name="'+(!t.title.trim()?'title':'time')+'"]').focus();
        return message('미션 제목과 마감 시간을 입력해 주세요.',true);
      }
    }
    const extend = first !== last && find('[data-extend] input').checked;
    review = changesFor(plan,weeks,first,last,draft.map(t=>({...t,extend})));
    const { changes,skipped } = review;
    if (!changes.length) return message('저장할 변경이 없습니다.');
    const dialog = find('dialog');
    const count = changes.filter(c=>c.remove).length;
    dialog.innerHTML = '<h3 id="wp-review">' + h(groupName()) + ' · 변경 확인</h3><p>' +
      (first+1)+'주차' + (first===last?'':' ~ '+(last+1)+'주차') + ' · 한국 시간</p>' +
      '<p>추가 ' + changes.filter(c=>!c.id).length + '개 · 수정 ' + changes.filter(c=>c.id&&!c.remove).length + '개 · 취소 ' + count + '개</p>' +
      (skipped.length ? '<p>개별 변경 또는 보호된 일정 ' + skipped.length + '개 유지</p>' : '') +
      '<ul>' + changes.sort((a,b)=>a.day.localeCompare(b.day)).map(t=>'<li><b>'+dateTitle(t.day)+' · '+ (t.remove?'취소':t.id?'수정':'추가') +
      '</b><br>'+h(t.title)+' · '+formats[t.kind]+' · '+h(t.time)+'</li>').join('')+'</ul>' +
      '<p class="hint">저장하면 해당 반의 과제에 반영됩니다. 앞으로 진행할 주차는 각 주차 첫날 한국 시간 0시에 공개됩니다.</p><p role="alert"></p>' +
      '<div class="wm-actions"><button data-back>돌아가기</button><button class="primary" data-save>'+changes.length+'개 저장</button></div>';
    dialog.showModal();
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
  }
  panel.addEventListener('toggle',e=>{
    if (e.target.matches('[data-row]')) draft[e.target.dataset.row].open = e.target.open;
  },true);
  panel.oninput = e => {
    const el = e.target, row = el.closest('[data-row]');
    if (!row || !el.name) return;
    const item = draft[row.dataset.row];
    item[el.name] = el.value;
    item.open = true;
    row.querySelector('strong').textContent = item.title || '새 미션';
    row.querySelector('small').textContent = formats[item.kind] + ' · ' + item.time;
    mark(); message('');
  };
  panel.onchange = e => {
    const el = e.target;
    if (el.matches('[data-until]')) { last=Number(el.value); scopeHint(); }
    if (el.matches('[data-group]')) {
      if (discard()) load(el.value,first); else el.value=group;
    }
    if (el.matches('[data-week]')) {
      if (discard()) selectWeek(Number(el.value)); else el.value=first;
    }
  };
  panel.onclick = async e => {
    const button = e.target.closest('button');
    if (!button || busy) return;
    const keys = button.dataset;
    try {
      if ('refresh' in keys) { if (discard()) await load(group,first); }
      else if (keys.planned) {
        day=keys.planned; showDay(); find('[aria-pressed=true]').focus({ preventScroll:true });
      } else if ('add' in keys) {
        draft.push({...newItem(day),open:true});
        mark(); showDay(); message('');
        find('[data-row="'+(draft.length-1)+'"] input').focus();
      } else if ('remove' in keys || 'undo' in keys) {
        const index=Number(keys.remove ?? keys.undo);
        if (!draft[index].id) draft.splice(index,1);
        else draft[index].remove='remove' in keys;
        mark(); showDay();
      } else if ('import' in keys) {
        const id=find('[data-from]').value, sourceWeek=Number(find('[data-from-week]').value);
        if (id===group && sourceWeek===first) return message('다른 반 또는 주차를 선택해 주세요.',true);
        busy=true; panel.inert=true;
        message('주간 미션을 가져오는 중입니다.');
        const source=await request(id);
        if (source.start!==plan.start || source.weeks!==plan.weeks) throw Error('교육 기간이 바뀌었습니다. 새로고침해 주세요.');
        const days=weeks[sourceWeek].days;
        addRows(source.items.filter(t=>!t.cancelled && days.includes(t.day)).map(t=>newItem(active().days[days.indexOf(t.day)],t)));
        find('.wp-copy').open=false;
      } else if ('duplicate' in keys) {
        const targets=[...panel.querySelectorAll('[data-targets] input:checked')];
        const rows=draft.filter(t=>t.day===day && !t.remove);
        if (!targets.length || rows.some(t=>!t.title.trim() || !t.time)) return message('제목과 마감 시간을 입력하고 복사할 요일을 선택해 주세요.',true);
        addRows(targets.flatMap(el=>rows.map(row=>newItem(el.value,row))));
      } else if ('preview' in keys) preview();
      else if ('back' in keys) find('dialog').close();
      else if ('save' in keys) {
        busy=true; button.disabled=true; find('[data-back]').disabled=true;
        find('dialog [role=alert]').textContent='저장 중입니다.';
        plan=await request(group,review.changes);
        if (!panel.isConnected) return;
        find('dialog').close();
        selectWeek(first,day);
        message(review.changes.length+'개 변경을 저장했습니다.');
      }
    } catch (error) {
      const alert=find('dialog[open] [role=alert]');
      if (alert) {
        alert.textContent=error.message;
        find('[data-back]').disabled=false;
        button.disabled=false;
      } else if (find('[data-status]')) message(error.message,true);
    } finally { busy=false; panel.inert=false; }
  };
  await load(group,Number(params.get('week'))-1);
}
