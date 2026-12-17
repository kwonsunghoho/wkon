import { formats, newItem, dateTitle } from './wonder-week-plan.js?v=20261216a';
import { dayName } from './wonder-mission-periods.js?v=20261215a';

const fields = ['title','kind','time','prompt'];
const changed = (a,b) => fields.some(k => a[k] !== b[k]);
export const slot = t => t.series + '/' + t.day;
export const activeRows = rows => rows.filter(t => !t.remove && !t.cancelled);

export function edits(plan, rows) {
  const base = new Map(plan.items.map(t => [slot(t), t]));
  return rows.flatMap(t => {
    const old = base.get(slot(t));
    if (t.locked || t.cancelled || (t.remove ? !t.id : old && !changed(t,old))) return [];
    return [{ id:t.id || null, series:t.series, day:t.day, title:t.title.trim(), time:t.time,
      kind:t.kind, prompt:t.prompt, remove:!!t.remove, single:!!(t.single || (t.managed && !t.repeated)) }];
  }).sort((a,b) => a.day.localeCompare(b.day));
}

export function checkRows(rows) {
  const used = new Set();
  for (const row of activeRows(rows)) {
    const title = row.title.trim(), key = row.day + '/' + title;
    const issue = row.locked ? '' : !title || title.length > 160 ? '제목을 1~160자로 입력해 주세요.' :
      used.has(key) ? '같은 날에 ‘' + title + '’ 미션이 두 개입니다. 제목을 구분해 주세요.' :
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.time) ? '마감 시간을 확인해 주세요.' :
      !Object.hasOwn(formats,row.kind) ? '제출 방식을 확인해 주세요.' :
      row.prompt.length > 12000 ? '과제 안내는 12,000자까지 입력할 수 있습니다.' : '';
    if (issue) return { row, message:dateTitle(row.day) + ' · ' + issue };
    used.add(key);
  }
}

// 일괄 작업은 복사본에서 계산한다. 개별 변경과 취소는 다음 반복으로 덮지 않는다.
export function combine(rows, incoming, today, mode='add') {
  const next = rows.map(t => ({...t}));
  let added=0, updated=0, skipped=0;
  const seen = new Set();
  for (const item of incoming) {
    const t = {...item,title:item.title.trim()};
    const key = t.day + '/' + t.title;
    if (seen.has(key)) throw Error(dateTitle(t.day)+' · ‘'+t.title+'’ 제목이 중복됩니다.');
    seen.add(key);
    const same = next.find(r => r.day === t.day && !r.cancelled && r.title.trim() === t.title);
    const series = next.find(r => slot(r) === slot(t));
    const old = series || same;
    if (t.day < today || old?.locked || old?.cancelled || old?.remove ||
        (mode==='repeat' && (old?.single || old?.manual || (same && !series))) ||
        (old && mode==='add') || (!old && mode==='edit')) {
      skipped++; continue;
    }
    if (old) {
      const change = mode==='edit' ? t.patch : Object.fromEntries(fields.map(k=>[k,t[k]]));
      if (!changed(old,{...old,...change})) { skipped++; continue; }
      Object.assign(old,change,{repeated:mode==='repeat'||mode==='edit',manual:mode!=='repeat'});
      updated++;
    } else {
      next.push(t);
      added++;
    }
  }
  const invalid = checkRows(next);
  if (invalid) throw Error(invalid.message);
  return { rows:next,added,updated,skipped };
}

export const sheetHeader = ['주차','요일','미션 제목','제출 방식','마감 시간','과제 안내'];
// 스프레드시트에서 복사한 탭 구분 텍스트의 여러 줄 셀과 쌍따옴표를 유지한다.
function cells(text) {
  const table = [];
  let row=[], value='', quoted=false;
  const input=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  for (let i=0; i<input.length; i++) {
    const c=input[i];
    if (quoted && c==='"' && input[i+1]==='"') { value+='"'; i++; }
    else if (c==='"' && (quoted || !value)) quoted=!quoted;
    else if (!quoted && (c==='\t'||c==='\n')) {
      row.push(value); value='';
      if (c==='\n') {table.push(row);row=[];}
    } else value+=c;
  }
  if (quoted) throw Error('닫히지 않은 큰따옴표가 있습니다. 표를 다시 복사해 주세요.');
  table.push([...row,value]);
  return table;
}
export function parseSheet(text,weeks) {
  const result=[];
  const kinds=new Map(Object.entries(formats).map(([k,v])=>[v,k]));
  const series = new Map();
  for (const [i,cols] of cells(text).entries()) {
    if (!cols.some(x=>x.trim())) continue;
    if (!result.length && cols[0].trim()==='주차') continue;
    const [w,d,title,kind,when='',prompt='']=cols.map(x=>x.trim().replace(/^'(?=[=+@-])/,''));
    const week=weeks[Number(w.replace(/주차$/,''))-1];
    const day=week?.days.find(x=>dayName(x)===d?.replace(/요일$/,''));
    const time=(when || '23:59').replace(/^(\d):/,'0$1:').replace(/^(\d\d:\d\d):00$/,'$1');
    if (!day || !title || !kinds.has(kind) || cols.length>6) throw Error((i+1)+'행의 주차, 요일, 제목, 제출 방식과 열 순서를 확인해 주세요.');
    const row=newItem(day,{title,kind:kinds.get(kind),time,prompt});
    const key=dayName(day)+'/'+title;
    if (!series.has(key)) series.set(key,row.series);
    result.push({...row,series:series.get(key)});
  }
  if (!result.length) throw Error('등록할 미션을 한 줄 이상 붙여넣어 주세요.');
  const invalid=checkRows(result);
  if (invalid) throw Error(invalid.message);
  return result;
}
export function exportSheet(rows,weeks) {
  const quote = s => {
    const v=String(s).replace(/^(\s*[=+@-])/,"'$1");
    return /["\t\r\n]/.test(v) ? '"'+v.replaceAll('"','""')+'"' : v;
  };
  const matrix=[sheetHeader];
  const live=activeRows(rows);
  for (const w of weeks) for (const day of w.days) {
    for (const t of live.filter(t=>t.day===day)) matrix.push([w.index+1,dayName(day),t.title,formats[t.kind],t.time,t.prompt]);
  }
  return matrix.map(row=>row.map(quote).join('\t')).join('\r\n');
}
