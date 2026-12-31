import { isWonderCourse, page } from './wonder-common.js';

const applicationHref = (slug) => page(slug) + '&apply=1';
const trainingHref = (id) => 'wonder-training.html?app=' + encodeURIComponent(id);
const readCatalog = async () => MONC.sb.rpc('wonder_catalog', { p_slug: '' });
const trainingRecords = (records, programs) => {
  const wonderSlugs = new Set(programs.filter(isWonderCourse).map((group) => group.slug));
  return records.filter((record) => record.enrolled && (record.slug === 'wonder-attendance-verification' ||
    isWonderCourse(record) || wonderSlugs.has(record.slug)));
};

function link(parent, title, href, className) {
  const a = document.createElement('a');
  a.className = className;
  a.href = href;
  a.textContent = title;
  parent.append(a);
}
const open = document.getElementById('wonderOpenEntry');
const portal = document.getElementById('wonderHomePortal');
const training = document.getElementById('wonderHomeTraining');
const viewingMine = portal && new URLSearchParams(location.search).get('wonder') === 'mine';
const catalog = open ? readCatalog().catch(error => ({data:null, error})) : null;

async function displayBanners() {
  try {
    const [{ readBanners }, { mountBanners }] = await Promise.all([
      import('./home-banners-data.js'), import('./home-banners.js?v=261231-speed')
    ]);
    const config = await readBanners(catalog);
    const visible=config.items.filter(item=>item.visible);
    // 단독 기본 포스터는 홈에서 텍스트 바로가기로 접힐 수 있어 선요청하지 않는다.
    const compact = !viewingMine && visible.length === 1 && visible[0].poster.split('?')[0] === 'images/home-recruit-wonder.webp';
    if (visible.length && !compact) {
      const poster=new Image();
      poster.fetchPriority='high';
      poster.referrerPolicy='no-referrer';
      poster.src=visible[0].poster;
    }
    const programs = visible.some(item=>item.program || new URL(item.href,location.href).pathname==='/wonder.html')
      ? await catalog : {data:[]};
    mountBanners(open, config, programs.data || [], viewingMine ? portal : null);
  } catch {
    if (viewingMine) return;
    document.getElementById('wonderHomeStatus').textContent = '프로그램 안내를 불러오지 못했습니다.';
    link(portal, '마이페이지에서 내 기록 보기', 'mypage.html', 'wonder-home-retry');
    portal.hidden = false;
  } finally {
    window.moncHomeMeasured?.('banner',open);
    window.dispatchEvent(new Event('monc:banner-ready'));
  }
}
const banners = open ? displayBanners() : null;

// 배너 설정과 무관하게 원더로그 진입점을 하나만 유지한다.
const teacherEntry = document.getElementById('wonderLogHome');
if (teacherEntry && !viewingMine) {
  const instant = document.createElement('style');
  instant.textContent = '@view-transition { navigation: none; }';
  let generation = 0;
  let account;
  let restore;
  function showEntry() {
    if (!teacherEntry.hidden) return;
    const card = Array.from(open.querySelectorAll('.is-wonder')).find(panel => {
      const href = panel.querySelector('.recruit-link')?.href;
      return href && new URL(href).searchParams.get('program') === 'wonder-1';
    });
    if (card) {
      const title = card.querySelector('.recruit-title');
      const description = card.querySelector('.selection-type');
      const mine = card.querySelector('.wonder-home-mine');
      const visual = card.querySelector('.recruit-visual');
      const original = [title.textContent, description.textContent, description.hidden,
        visual.href, visual.getAttribute('aria-label'), mine.classList.contains('admission')];
      card.classList.add('log-access');
      title.textContent = '원더몬크 1기';
      description.textContent = '담당 학생의 답변을 함께 작성하고 수정하세요.';
      description.hidden = false;
      visual.href = mine.href;
      visual.setAttribute('aria-label', '내 원더몬크');
      mine.classList.add('admission');
      teacherEntry.classList.remove('shell');
      mine.after(teacherEntry);
      restore = () => {
        card.classList.remove('log-access');
        [title.textContent, description.textContent, description.hidden, visual.href] = original;
        visual.setAttribute('aria-label', original[4]);
        mine.classList.toggle('admission', original[5]);
        teacherEntry.classList.add('shell');
        open.before(teacherEntry);
      };
    }
    teacherEntry.hidden = false;
  }
  function clearEntry() {
    ++generation;
    account = null;
    instant.remove();
    teacherEntry.hidden = true;
    restore?.();
    restore = null;
  }
  async function checkTeacher() {
    const check = ++generation;
    try {
      const session = await MONC.getSession();
      if (check !== generation) return;
      if (!session?.user?.id) return clearEntry();
      if (account && session.user.id !== account) {
        clearEntry();
        return checkTeacher();
      }
      account = session.user.id;
      const { data, error } = await MONC.sb.rpc('wonder_log', { act: 'teacher_home', p: {} });
      if (check !== generation) return;
      if (error || data !== true) return clearEntry();
      await banners;
      if (check === generation) showEntry();
    } catch {
      if (check === generation) clearEntry();
    }
  }
  window.MONC?.sb?.auth?.onAuthStateChange?.((event, session) => {
    if (event === 'SIGNED_OUT' || !session?.user) return clearEntry();
    if (event === 'SIGNED_IN' && session.user.id !== account) {
      clearEntry();
      setTimeout(checkTeacher, 0);
    }
  });
  // 원더로그는 편집 상태 유지를 위해 페이지 간 전환 효과를 사용하지 않는다.
  teacherEntry.addEventListener('pointerenter', () => document.head.append(instant));
  teacherEntry.addEventListener('focusin', () => document.head.append(instant));
  teacherEntry.addEventListener('pointerleave', () => instant.remove());
  teacherEntry.addEventListener('focusout', () => instant.remove());
  window.addEventListener('pagehide', clearEntry);
  window.addEventListener('pageshow', e => { if (e.persisted) { instant.remove(); checkTeacher(); } });
  window.addEventListener('focus', checkTeacher);
  // 수업 중 홈을 계속 열어 둔 경우에도 마지막 반의 권한 회수를 반영한다.
  setInterval(() => {
    if (!document.hidden && !teacherEntry.hidden) checkTeacher();
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearEntry();
    else checkTeacher();
  });
  checkTeacher();
}

if (training && !viewingMine) {
  async function displayTraining() {
    await banners;
    if (open?.querySelector('a[href="index.html?wonder=mine"]:not([hidden])')) return;
    if (!await MONC.getSession()) return;
    const { data, error } = await MONC.sb.rpc('wonder_api', { p_action: 'home', p: {} });
    if (error || !Array.isArray(data?.mine)) return;
    const programs = await catalog;
    training.hidden = !trainingRecords(data.mine, programs?.data || []).length;
  }
  displayTraining().catch(() => {});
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
      if (data.admin === true && !data.mine.some((record) => record.enrolled)) {
        location.replace('wonder-desk.html');
        return;
      }
      if (!data.mine.length) {
        status.textContent = '이 계정의 원더몬크 기록이 없습니다. 지원할 때 사용한 계정인지 확인해 주세요.';
        return;
      }

      available ??= readCatalog();
      const programs = await available;
      const groups = Array.isArray(programs.data) ? programs.data : [];
      let records = trainingRecords(data.mine, groups);
      if (!records.length) {
        if (data.admin === true) {
          location.replace('wonder-desk.html');
          return;
        }
        if (programs.error || !Array.isArray(programs.data)) throw Error('원더몬크 기수 조회 실패');
        const listed = new Map(groups.map((group) => [group.slug, group]));
        records = data.mine.filter((record) => {
          const group = listed.get(record.slug);
          // 전체 목록의 준비 중 공고는 원더몬크 과정만 포함한다.
          return group && (group.phase === 'draft' || isWonderCourse(group));
        });
      }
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
