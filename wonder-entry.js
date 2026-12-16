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
      import('./home-banners-data.js'), import('./home-banners.js')
    ]);
    const [config, programs] = await Promise.all([readBanners(catalog), catalog]);
    mountBanners(open, config, programs.data || [], viewingMine ? portal : null);
  } catch {
    if (viewingMine) return;
    document.getElementById('wonderHomeStatus').textContent = '프로그램 안내를 불러오지 못했습니다.';
    link(portal, '마이페이지에서 내 기록 보기', 'mypage.html', 'wonder-home-retry');
    portal.hidden = false;
  }
}
const banners = open ? displayBanners() : null;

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
