function link(parent, title, href, className) {
  const a = document.createElement('a');
  a.className = className;
  a.href = href;
  a.textContent = title;
  parent.append(a);
}
const open = document.getElementById('wonderOpenEntry');
if (open && window.MONC) {
  MONC.sb.rpc('wonder_catalog', { p_slug: '' }).then(({ data, error }) => {
    if (error) return;
    for (const g of (data || []).filter((g) => g.open)) {
      link(open, g.name + ' · 지원하기', 'wonder.html?program=' + encodeURIComponent(g.slug), 'row');
      open.hidden = false;
      open.style.removeProperty('display');
    }
  }).catch(() => {});
}
export async function myWonderEntries() {
  const { data, error } = await MONC.sb.rpc('wonder_api', { p_action: 'home', p: {} });
  if (error || !data) return;
  const box = document.getElementById('wonderEntries');
  box.replaceChildren();
  for (const n of (data.notices || []).filter((x) => !x.read_at)) {
    const a = document.createElement('a');
    a.className = 'v2-outline';
    a.href = n.training_app
      ? 'wonder-training.html?app=' + encodeURIComponent(n.training_app)
      : 'wonder.html?program=' + encodeURIComponent(n.slug) + '&apply=1';
    a.textContent = n.name + ' · ' + n.title;
    a.onclick = async (e) => {
      e.preventDefault();
      try {
        await MONC.sb.rpc('wonder_api', { p_action: 'notice_read', p: { id: n.id } });
      } finally {
        location.href = a.href;
      }
    };
    box.append(a);
  }
  for (const a of data.mine || []) {
    link(
      box,
      a.name + ' · ' + (a.number ? '지원 현황' : '이어서 작성'),
      'wonder.html?program=' + encodeURIComponent(a.slug) + '&apply=1',
      'v2-outline',
    );
    if (a.enrolled) {
      link(box, a.name + ' · 훈련과 올케어', 'wonder-training.html?app=' + encodeURIComponent(a.id), 'v2-outline');
    }
  }
  if (data.desks?.length) link(box, '배정된 모집·심사 업무', 'wonder-desk.html', 'v2-outline');
  document.getElementById('wonderEntry').hidden = !box.childElementCount;
}
