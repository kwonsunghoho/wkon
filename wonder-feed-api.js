export async function feed(action, p) {
  const { data, error } = await MONC.sb.rpc('wonder_feed', { p_action: action, p });
  if (error) throw error;
  return data;
}

const kst = (value) => new Date(Date.parse(value) + 9 * 3600000).toISOString();
export const dayOf = (value) => kst(value).slice(0, 10);
export const clock = (value) => kst(value).slice(11, 19).replace(/:00$/, '');

// 마감 판정은 서버에 다시 묻는다. 기기 시간이 다르더라도 서버의 다음 마감을 기준으로 한다.
export function nextCheck(tasks, now, refresh) {
  const time = Date.parse(now);
  const midnight = Date.parse(dayOf(now) + 'T00:00:00+09:00') + 86400000;
  const next = tasks.reduce((first, t) => {
    const due = Date.parse(t.due_at);
    return t.status === 'upcoming' && due < first ? due : first;
  }, midnight);
  return setTimeout(refresh, Math.max(1000, next - time + 500));
}
