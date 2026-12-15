// 운영 DB에 접근하지 않고 한국 시간 마감일과 개강일 기준 주차 경계를 검사한다.
import assert from 'node:assert/strict';
import { missionCalendar, missionSummary } from '../wonder-mission-periods.js';

const policy = { training_start:'2026-12-29', weeks:3 };
const tasks = [
  { id:'a', title:'답변', due_at:'2026-12-29T14:59:59Z', status:'submitted' },
  { id:'b', title:'답변', due_at:'2026-12-29T15:00:00Z', status:'late' },
  { id:'c', title:'보이스', due_at:'2027-01-04T14:59:59Z', status:'missing' },
  { id:'d', title:'스피치', due_at:'2027-01-04T15:00:00Z', status:'missing' },
  { id:'e', title:'기업분석', due_at:'2027-01-05T01:00:00Z', status:'missing' },
];
const students = [
  { app:'one', tasks },
  { app:'two', tasks:[{ ...tasks[3], status:'excused' }, { ...tasks[4], status:'upcoming' }] },
];
const calendar = missionCalendar(students, policy, '2027-01-05');
assert.equal(calendar.defaultDay, '2027-01-05');
assert.deepEqual(calendar.ordered.map((t) => t.day),
  ['2026-12-29', '2026-12-30', '2027-01-04', '2027-01-05', '2027-01-05']);
assert.equal(calendar.weeks.get(calendar.weekOf('2027-01-04')).label, '1주차');
assert.equal(calendar.weeks.get(calendar.weekOf('2027-01-05')).label, '2주차');
assert.equal(calendar.weeks.get('2027-01-12').label, '3주차');
assert.equal(calendar.dates.length, 21);
const day = calendar.ordered.filter((task) => task.day === calendar.defaultDay);
const summary = missionSummary(students, day, 'missing');
assert.equal(summary.rows.length, 1);
assert.equal(summary.matches, 2);
assert.equal(summary.total, 4);
assert.deepEqual(summary.counts, { submitted:0, late:0, missing:2, upcoming:1, excused:1 });
const first = calendar.ordered.filter((t) => calendar.weekOf(t.day) === '2026-12-29');
assert.equal(missionSummary(students, first).total, 3);
assert.equal(missionSummary(students, first).rows.length, 1);
assert.equal(missionSummary(students, []).matches, 0);
assert.equal(missionSummary(students, calendar.ordered).total, 7);
const empty = missionCalendar([], null, '2027-01-05');
assert.equal(empty.scheduled, false);
assert.equal(empty.weekOf(empty.defaultDay), '2027-01-04');
assert.equal(empty.ordered.length, 0);
console.log('마감 자정·연말 개강·7일 경계·미션 없는 주·반 이동·명단 중복 제거 검사 통과');
