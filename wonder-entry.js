function link(parent, title, href, className) {
  const a = document.createElement('a');
  a.className = className;
  a.href = href;
  a.textContent = title;
  parent.append(a);
}
const open = document.getElementById('wonderOpenEntry');
if (open && window.MONC) {
  const template = document.getElementById('homeProgramCard');
  const format = new Intl.DateTimeFormat('ko-KR', {
    timeZone:'Asia/Seoul', month:'numeric', day:'numeric', weekday:'short',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  });
  function dateLabel(iso, withTime) {
    if (!iso || !Number.isFinite(Date.parse(iso))) return '';
    const parts = Object.fromEntries(format.formatToParts(new Date(iso)).map(p => [p.type,p.value]));
    return parts.month + '.' + parts.day + '(' + parts.weekday + ')' + (withTime ? ' ' + parts.hour + ':' + parts.minute : '');
  }
  MONC.sb.rpc('wonder_catalog', { p_slug: '' }).then(({ data, error }) => {
    if (error) return;
    for (const g of (data || []).filter((g) => g.open)) {
      const href = 'wonder.html?program=' + encodeURIComponent(g.slug);
      if (template) {
        const card = template.content.firstElementChild.cloneNode(true);
        const title = card.querySelector('h1');
        title.id = 'campaignTitle' + (open.childElementCount || '');
        card.setAttribute('aria-labelledby', title.id);
        const name = (g.name || '').trim().split(/\s+/);
        const group = /^\d+기$/.test(name[1] || '') ? 2 : 1;
        title.querySelector('.team-name').textContent = name.slice(0, group).join(' ');
        title.querySelector('.cohort-name').textContent = name.slice(group).join(' ') || '모집';
        const project = card.querySelector('.project-name');
        project.textContent = g.policy?.project || '';
        project.hidden = !project.textContent;
        const isWonder = g.name?.includes('원더몬크');
        card.querySelector('.selection-type').hidden = !isWonder;
        const photo = card.querySelector('[data-wonder-photo]');
        if (photo && isWonder) {
          card.classList.add('is-wonder');
          photo.src = photo.dataset.wonderPhoto;
          if (project.textContent === '신인감독 김몬크') {
            const mark = new Image(510, 284);
            mark.alt = project.textContent;
            mark.src = 'images/home-wonder-title.webp';
            mark.addEventListener('error', () => { project.textContent = mark.alt; });
            project.replaceChildren(mark);
          }
        }
        const period = [dateLabel(g.starts_at,false), dateLabel(g.closes_at,true)].filter(Boolean).join(' ~ ');
        card.querySelector('.dates-value').textContent = period;
        card.querySelector('.dates-copy').hidden = !period;
        card.querySelector('.recruit-link').href = href;
        open.append(card);
      } else {
        link(open, g.name + ' · 지원하기', href, 'row');
      }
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
