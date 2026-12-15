import { isWonderCourse, page } from './wonder-common.js';

const applicationHref = (slug) => page(slug) + '&apply=1';
const trainingHref = (id) => 'wonder-training.html?app=' + encodeURIComponent(id);
const readCatalog = async () => MONC.sb.rpc('wonder_catalog', { p_slug: '' });

function link(parent, title, href, className) {
  const a = document.createElement('a');
  a.className = className;
  a.href = href;
  a.textContent = title;
  parent.append(a);
}
const open = document.getElementById('wonderOpenEntry');
const portal = document.getElementById('wonderHomePortal');
const viewingMine = portal && new URLSearchParams(location.search).get('wonder') === 'mine';
const template = document.getElementById('homeProgramCard');
const catalog = open && template ? readCatalog() : null;
if (catalog) {

  const format = new Intl.DateTimeFormat('ko-KR', {
    timeZone:'Asia/Seoul', month:'2-digit', day:'2-digit', weekday:'short',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  });
  function dateLabel(iso, withTime) {
    if (!iso || !Number.isFinite(Date.parse(iso))) return '';
    const parts = Object.fromEntries(format.formatToParts(new Date(iso)).map(p => [p.type,p.value]));
    return withTime
      ? Number(parts.day) + '일(' + parts.weekday + ') ' + parts.hour + ':' + parts.minute + ' 마감'
      : parts.month + '.' + parts.day;
  }
  function makeCard(g, withEntry) {
    const card = template.content.firstElementChild.cloneNode(true);
    const title = card.querySelector('.recruit-title');
    title.id = 'campaignTitle' + (open.childElementCount || '');
    card.setAttribute('aria-labelledby', title.id);
    const name = (g.name || '').trim().replace(/\s+모집$/, '');
    title.textContent = (name || '프로그램') + (g.open ? ' 모집' : '');

    const project = card.querySelector('.project-name');
    project.textContent = g.policy?.project || '';
    project.hidden = !project.textContent;
    const isWonder = isWonderCourse(g) || name.includes('원더몬크');
    const description = card.querySelector('.selection-type');
    description.hidden = !isWonder;
    if (isWonder) {
      card.classList.add('is-wonder');
      const photo = card.querySelector('[data-wonder-photo]');
      photo.src = photo.dataset.wonderPhoto;
      if (project.textContent === '신인감독 김몬크') {
        const mark = new Image(510, 284);
        mark.alt = project.textContent;
        mark.addEventListener('error', () => { project.textContent = mark.alt; });
        mark.src = 'images/home-wonder-title.webp';
        project.replaceChildren(mark);
      }
    }

    const guide = card.querySelector('.recruit-link');
    guide.href = page(g.slug);
    const mine = card.querySelector('.wonder-home-mine');
    mine.hidden = !withEntry;
    if (withEntry && viewingMine) {
      portal.classList.remove('shell');
      card.querySelector('.recruit-copy').append(portal);
    }
    const dates = card.querySelector('.dates-copy');
    if (g.open) {
      const period = [dateLabel(g.starts_at,false), dateLabel(g.closes_at,false)].filter(Boolean).join(' – ');
      dates.querySelector('.dates-value').textContent = period;
      dates.querySelector('.dates-deadline').textContent = dateLabel(g.closes_at,true);
      dates.hidden = !period;
    } else {
      dates.hidden = true;
      const state = card.querySelector('.recruit-state');
      state.textContent = g.phase === 'open' && Date.parse(g.starts_at) > Date.now() ? '모집 예정' : '모집 마감';
      state.hidden = false;
      description.textContent = '지원 현황 · 과제 제출 · 출석 · 피드백';
      guide.querySelector('span').textContent = '프로그램 안내';
      guide.classList.remove('admission');
      mine.classList.add('admission');
      guide.before(mine);
    }
    return card;
  }

  function showCatalogError() {
    if (!portal || viewingMine || !open.dataset.pinnedProgram) return;
    document.getElementById('wonderHomeStatus').textContent = '프로그램 안내를 불러오지 못했습니다.';
    link(portal, '마이페이지에서 내 기록 보기', 'mypage.html', 'wonder-home-retry');
    portal.hidden = false;
  }

  catalog.then(({ data, error }) => {
    if (error || !Array.isArray(data)) return showCatalogError();
    // 공개 기수의 홈 고정은 접수 마감·선발 완료와 별도로 해제한다.
    const pinned = data.find(g => g.slug === open.dataset.pinnedProgram && g.phase !== 'draft' && isWonderCourse(g));
    const visible = data.filter(g => g.open && g !== pinned);
    if (pinned) visible.unshift(pinned);
    const entry = pinned || visible.find(isWonderCourse);
    for (const g of visible) open.append(makeCard(g, g === entry));
    open.hidden = !visible.length;
  }).catch(showCatalogError);
}

if (viewingMine) {
  portal.hidden = false;

  const status = document.getElementById('wonderHomeStatus');
  const choices = document.getElementById('wonderHomeChoices');
  const retry = document.getElementById('wonderHomeRetry');
  let available = catalog;

  function addChoice(title, href) {
    const row = document.createElement('li');
    link(row, title, href, '');
    choices.append(row);
    choices.hidden = false;
  }

  async function openMine() {
    retry.hidden = true;
    choices.replaceChildren();
    choices.hidden = true;
    status.textContent = '내 원더몬크 기록을 불러오는 중입니다.';
    try {
      if (!await MONC.requireSession() || !await MONC.requireConsent()) return;
      const { data, error } = await MONC.sb.rpc('wonder_api', { p_action: 'home', p: {} });
      if (error || !Array.isArray(data?.mine)) throw Error('원더몬크 기록 조회 실패');
      if (!data.mine.length) {
        status.textContent = '이 계정의 원더몬크 기록이 없습니다. 지원할 때 사용한 계정인지 확인해 주세요.';
        return;
      }

      available ??= readCatalog();
      const programs = await available;
      if (programs.error || !Array.isArray(programs.data)) throw Error('원더몬크 기수 조회 실패');
      const listed = new Map(programs.data.map((g) => [g.slug, g]));
      const records = data.mine.filter((record) => {
        const group = listed.get(record.slug);
        // 전체 목록의 준비 중 공고는 원더몬크 과정만 포함한다.
        if (group) return group.phase === 'draft' || isWonderCourse(group);
        return record.enrolled && isWonderCourse(record);
      });
      const destination = (record) => record.enrolled ? trainingHref(record.id) : applicationHref(record.slug);
      if (records.length === 1) {
        location.replace(destination(records[0]));
        return;
      }
      if (!records.length) {
        status.textContent = '홈에서 열 수 있는 원더몬크 기록을 찾지 못했습니다.';
        addChoice('마이페이지에서 기록 보기', 'mypage.html');
        return;
      }
      status.textContent = '확인할 원더몬크 기수를 선택해 주세요.';
      for (const record of records) {
        const label = record.enrolled ? '나의 원더몬크' : record.number ? '지원 현황' : '지원 기록 보기';
        addChoice(record.name + ' · ' + label, destination(record));
      }
    } catch {
      available = null;
      status.textContent = '내 원더몬크 기록을 불러오지 못했습니다.';
      retry.hidden = false;
    }
  }

  retry.addEventListener('click', openMine);
  openMine();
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
      ? trainingHref(n.training_app)
      : applicationHref(n.slug);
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
      applicationHref(a.slug),
      'v2-outline',
    );
    if (a.enrolled) {
      link(box, a.name + ' · 훈련과 올케어', trainingHref(a.id), 'v2-outline');
    }
  }
  if (data.desks?.length) link(box, '배정된 모집·심사 업무', 'wonder-desk.html', 'v2-outline');
  document.getElementById('wonderEntry').hidden = !box.childElementCount;
}
