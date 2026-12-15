import { dayOf } from './wonder-feed-api.js?v=20261215a';

export const states = { submitted:'정시', late:'지각', missing:'미제출', upcoming:'대기', excused:'예외' };
export const shortDate = (date) => date.slice(5).replace('-', '/');
export const dayName = (date) => '일월화수목금토'[new Date(date).getUTCDay()];
const shift = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);

// 한국 날짜로 바꾼 뒤 날짜끼리만 연산한다. 개강 요일과 관계없이 개강일부터 7일이 1주차다.
export function missionCalendar(students, policy, today) {
  const tasks = new Map();
  for (const student of students) {
    for (const task of student.tasks) {
      if (!tasks.has(task.id)) tasks.set(task.id, { ...task, day: dayOf(task.due_at) });
    }
  }
  const ordered = [...tasks.values()].sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at) ||
    a.title.localeCompare(b.title, 'ko'));
  const assigned = new Set(ordered.map((t) => t.day));
  const start = policy?.training_start;
  const scheduled = /^\d{4}-\d\d-\d\d$/.test(start) && Number.isFinite(Date.parse(start));
  const count = Math.min(52, Math.max(0, Number(policy?.weeks) || 0));
  const days = new Set(assigned);
  if (scheduled) {
    for (let i = 0; i < count * 7; i++) days.add(shift(start, i));
  }
  if (!days.size) days.add(today);
  const dates = [...days].sort();
  const weekOf = (date) => {
    const offset = scheduled ? (Date.parse(date) - Date.parse(start)) / 86400000 :
      (new Date(date).getUTCDay() + 6) % 7;
    return shift(date, -((offset % 7 + 7) % 7));
  };
  const weeks = new Map();
  for (const date of dates) {
    const first = weekOf(date);
    if (weeks.has(first)) continue;
    const number = scheduled ? 1 + (Date.parse(first) - Date.parse(start)) / 604800000 : 0;
    const label = number > 0 && (!count || number <= count) ? number + '주차' : '';
    weeks.set(first, { label, days: Array.from({length: 7}, (_, i) => shift(first, i)) });
  }
  const defaultDay = dates.includes(today) ? today : ordered.filter((t) => t.day <= today).at(-1)?.day ||
    ordered[0]?.day || dates[0];
  return { ordered, dates, assigned, weeks, weekOf, scheduled, defaultDay };
}

// 명단에 실제로 내려온 학생별 과제만 센다. 반 이동 전후의 미배정 과제는 누락이 아니다.
export function missionSummary(students, tasks, filter = '') {
  const ids = new Set(tasks.map((t) => t.id));
  const counts = Object.fromEntries(Object.keys(states).map((key) => [key, 0]));
  const rows = [];
  let total = 0, matches = 0;
  for (const student of students) {
    const assigned = student.tasks.filter((task) => ids.has(task.id));
    for (const task of assigned) counts[task.status]++;
    total += assigned.length;
    const visible = filter ? assigned.filter((task) => task.status === filter) : assigned;
    if (!visible.length) continue;
    matches += visible.length;
    rows.push({ student, assigned, visible });
  }
  return { counts, total, matches, rows };
}
