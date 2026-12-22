import { missionCalendar, shortDate, dayName } from './wonder-mission-periods.js?v=20261222-break';

export const formats = { text:'글', audio:'음성', video:'영상' };
export function calendarFor(plan) {
  const calendar = missionCalendar([], { training_start:plan.start, weeks:plan.weeks, break_start:plan.break_start }, plan.today);
  return [...calendar.weeks.values()].map(({ days, label }, index) => ({
    start:days[0], end:days[6], days:days.filter(d => ![0,6].includes(new Date(d).getUTCDay())), index, title:label + ' · ' + shortDate(days[0]) + ' – ' + shortDate(days[6]),
  }));
}
export const dateTitle = (day) => shortDate(day) + ' (' + dayName(day) + ')';
export function newItem(day, item = {}) {
  return {
    series:crypto.randomUUID(), day, title:item.title ?? '', prompt:item.prompt ?? '',
    kind:item.kind ?? 'text', time:item.time ?? '23:59',
  };
}

const fields = ['title','kind','prompt','time'];
const changed = (a,b) => fields.some((key) => a[key] !== b[key]);

// 화면에서 확인한 변경만 보낸다. 반복 범위 안에서도 개별 수정과 취소를 보존한다.
export function changesFor(plan, weeks, first, last, draft) {
  const bySlot = new Map(plan.items.map(item => [item.series + item.day, item]));
  const changes = [], skipped = [];
  for (const row of draft) {
    const base = bySlot.get(row.series + row.day);
    if (row.locked || (!base && row.remove)) continue;
    const offset = weeks[first].days.indexOf(row.day);
    if (offset < 0) throw Error('선택한 주차 밖의 날짜입니다.');
    const source = { ...row, title:row.title.trim() };
    if (!row.remove && !source.title) throw Error(dateTitle(row.day) + ' 미션 제목을 입력해 주세요.');
    if (base && !row.remove && !changed(base,source) && !row.extend) continue;
    for (let i = first; i <= last; i++) {
      const day = weeks[i].days[offset];
      const old = bySlot.get(row.series + day);
      if (i !== first && (old?.single || old?.locked || old?.cancelled)) {
        skipped.push(day);
        continue;
      }
      if (row.remove && !old) continue;
      if (old && !row.remove && !changed(old,source)) continue;
      changes.push({
        id:old?.id || null, series:row.series, day,
        kind:source.kind, title:source.title, prompt:source.prompt, time:source.time,
        remove:!!row.remove, single:first === last && !!base?.managed,
      });
    }
  }
  return { changes, skipped };
}
