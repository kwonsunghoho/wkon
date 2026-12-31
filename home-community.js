/* 홈 커뮤니티 탭에는 공개 목록의 제목과 상태만 표시한다. */
const LIST_SIZE = 3;
const DATE = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: '2-digit',
  day: '2-digit'
});
const MATERIAL_NEW_MS = 14 * 24 * 60 * 60 * 1000;
const BOARDS = {
  study: {
    label: '면접 스터디',
    archive: 'community.html?view=studies&study_category=interview&recruitment=open',
    detail: id => 'community.html?view=study&id=' + id + '&panel=info',
    empty: '모집 중인 면접 스터디가 없습니다.'
  },
  experience: {
    label: '합격 노하우',
    archive: 'community.html?view=experiences',
    detail: id => 'community.html?view=thread&id=' + id,
    empty: '공개된 합격 노하우가 없습니다.'
  },
  news: {
    label: '항공사 뉴스',
    archive: 'news.html',
    detail: id => 'news.html?a=' + id,
    empty: '공개된 항공사 뉴스가 없습니다.'
  },
  material: {
    label: '면접 자료·기출',
    archive: 'lab-airline.html',
    detail: id => 'lab-airline.html?r=' + id,
    empty: '공개된 자료 목록이 없습니다.'
  }
};

function post(row, date = row.created_at) {
  return {id: row.id, title: row.title.trim(), date};
}

function validPost(row) {
  return typeof row?.id === 'string' && !!row.id &&
    typeof row.title === 'string' && !!row.title.trim();
}

function publicRows(result) {
  if (result.error || result.data?.ok !== true || !Array.isArray(result.data.items)) {
    throw new Error('공개 게시판 목록을 읽지 못했습니다.');
  }
  return result.data.items.filter(validPost);
}

function publicTitles(result) {
  if (result.error || !Array.isArray(result.data)) {
    throw new Error('공개 제목 목록을 읽지 못했습니다.');
  }
  return result.data.filter(validPost);
}

function remainingSeats(row) {
  if (row.capacity == null || row.members == null) return null;
  const seats = Number(row.capacity) - Number(row.members);
  return Number.isSafeInteger(seats) ? Math.max(seats, 0) : null;
}

function publishedTitles(query, now) {
  return query.select('id,title,published_at')
    .lte('published_at', now)
    .order('published_at', {ascending: false})
    .order('id', {ascending: true})
    .limit(LIST_SIZE);
}

const READ_BOARD = {
  async study(client) {
    const result = await client.rpc('community_read', {
      p_action: 'studies',
      p_data: {study_category: 'interview', recruitment: 'open', limit: LIST_SIZE}
    });
    return publicRows(result).filter(row => row.status === 'open').slice(0, LIST_SIZE)
      .map(row => ({...post(row), seats: remainingSeats(row)}));
  },
  async experience(client) {
    const result = await client.rpc('community_experience_read', {
      p_data: {kind: 'note', sort: 'latest', limit: 8}
    });
    const titles = new Set();
    return publicRows(result).filter(row => {
      const title = row.title.trim().replace(/\s+/g, ' ');
      if (titles.has(title)) return false;
      titles.add(title);
      return true;
    }).slice(0, LIST_SIZE).map(row => post(row));
  },
  async news(client) {
    const result = await publishedTitles(client.from('news_articles'), new Date().toISOString());
    return publicTitles(result).map(row => post(row, row.published_at));
  },
  async material(client) {
    const now = new Date().toISOString();
    const results = await Promise.all(['airline', 'question'].map(shelf =>
      publishedTitles(client.rpc('lab_resource_list', {p_shelf: shelf, p_airline: null}), now)
    ));
    return results.flatMap(publicTitles)
      .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || a.id.localeCompare(b.id))
      .slice(0, LIST_SIZE).map(row => post(row, row.published_at));
  }
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function homeLink(className, href) {
  const link = element('a', className);
  link.href = href;
  link.dataset.homeAction = 'home_shortcut';
  return link;
}

function appendDetail(node, kind, record) {
  if (kind === 'study') {
    const label = record.seats == null ? '모집 중'
      : record.seats === 0 ? '정원 마감' : record.seats + '자리 남음';
    node.append(element('span', 'home-feed-seats', label));
  } else if (typeof record.date === 'string' && Number.isFinite(Date.parse(record.date))) {
    const time = element('time', '', DATE.format(new Date(record.date)).replace(/\s|\.$/g, ''));
    time.dateTime = record.date;
    node.append(time);
  }
}

function appendNewBadge(node, record) {
  const elapsed = Date.now() - Date.parse(record.date);
  if (elapsed >= 0 && elapsed < MATERIAL_NEW_MS) {
    node.append(element('span', 'home-feed-new', 'NEW'));
  }
}

function feedRow(kind, record, showBoard) {
  const board = BOARDS[kind];
  const material = kind === 'material';
  const row = element('li', 'home-feed-item home-feed-' + kind);
  const link = homeLink('home-feed-story', record ? board.detail(encodeURIComponent(record.id)) : board.archive);
  const copy = element('span', 'home-feed-copy');
  const title = record?.title ?? board.label + ' 목록 보기';
  copy.append(element('strong', '', title));
  if (record && material) link.setAttribute('aria-label', title + ' (회원 열람)');

  if (showBoard && record) {
    if (kind === 'study') {
      copy.append(' ');
      appendDetail(copy, kind, record);
    }
    if (material) {
      copy.append(' ');
      appendNewBadge(copy, record);
    }
  }
  link.append(copy);
  row.append(link);

  if (showBoard) {
    const archive = homeLink('home-feed-category', board.archive);
    archive.append(element('span', 'home-feed-label', board.label));
    if (material) archive.append(element('span', 'home-feed-access', '회원 열람'));
    row.append(archive);
  } else {
    const meta = element('span', 'home-tab-detail' + (material ? ' home-tab-material-meta' : ''));
    if (material) appendNewBadge(meta, record);
    appendDetail(meta, kind, record);
    row.append(meta);
  }

  return row;
}

function stateRow(text, retry) {
  const row = element('li', 'home-feed-state');
  const status = element('span', 'home-feed-state-text', text);
  status.setAttribute('role', 'status');
  row.append(status);
  if (retry) {
    const button = element('button', 'home-feed-retry', '다시 불러오기');
    button.type = 'button';
    button.addEventListener('click', retry);
    row.append(button);
  }
  return row;
}

function bindTabs(feed, panels) {
  const rail = feed.querySelector('[role="tablist"]');
  const tabs = Array.from(rail.querySelectorAll('[role="tab"]'));
  const orderedPanels = tabs.map(tab => panels.find(panel => panel.id === tab.getAttribute('aria-controls')));

  function activate(index, focus) {
    tabs.forEach((tab, i) => {
      const selected = i === index;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      orderedPanels[i].toggleAttribute('inert', !selected);
    });
    if (focus) tabs[index].focus();
  }

  rail.addEventListener('click', event => {
    const index = tabs.indexOf(event.target.closest('[role="tab"]'));
    if (index >= 0) activate(index, false);
  });

  rail.addEventListener('keydown', event => {
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    const destinations = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    };
    const next = destinations[event.key];
    if (typeof next !== 'number') return;
    event.preventDefault();
    activate(next, true);
  });
}

async function readBoard(kind, client) {
  let timer;
  try {
    return await Promise.race([
      READ_BOARD[kind](client),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('목록 조회 시간이 초과되었습니다.')), 12000);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function initialize(feed) {
  const client = window.MONC?.sb;
  const kinds = Object.keys(BOARDS);
  const panels = Array.from(feed.querySelectorAll('[role="tabpanel"][data-home-category]'));
  const byKind = new Map(panels.map(panel => [panel.dataset.homeCategory, {
    panel,
    list: panel.querySelector('[data-home-entries]')
  }]));
  if (!['all', ...kinds].every(kind => byKind.get(kind)?.list)) return;
  bindTabs(feed, panels);

  const overview = byKind.get('all');
  const preview = new Map(kinds.map(kind => [kind, feedRow(kind, null, true)]));
  overview.list.replaceChildren(...preview.values());

  function syncOverview() {
    const states = kinds.map(kind => byKind.get(kind).panel.dataset.homeStatus);
    let status = 'ready';
    if (states.includes('loading')) status = 'loading';
    else if (states.every(state => state === 'error')) status = 'error';
    else if (states.includes('error')) status = 'partial';
    overview.panel.dataset.homeStatus = status;
    overview.list.setAttribute('aria-busy', String(status === 'loading'));
    feed.dataset.homeCommunityState = status;
  }

  function setBoard(kind, status, children) {
    const {panel, list} = byKind.get(kind);
    panel.dataset.homeStatus = status;
    list.setAttribute('aria-busy', String(status === 'loading'));
    list.replaceChildren(...children);
    syncOverview();
  }

  async function load(kind) {
    setBoard(kind, 'loading', [stateRow('최신 글을 불러오는 중입니다.')]);
    try {
      const records = await readBoard(kind, client);
      if (records.length) {
        // 상단의 새 소식과 하단 게시판이 같은 공개 글을 사용한다.
        const highlight = document.querySelector('[data-feed-link="' + kind + '"]');
        if (highlight) {
          highlight.href = BOARDS[kind].detail(encodeURIComponent(records[0].id));
          highlight.querySelector('strong').textContent = records[0].title;
        }
        const previous = preview.get(kind);
        const focused = document.activeElement;
        const activeLink = previous.contains(focused) ? focused.className : '';
        const next = feedRow(kind, records[0], true);
        previous.replaceWith(next);
        preview.set(kind, next);
        if (activeLink === 'home-feed-story' || activeLink === 'home-feed-category') {
          next.querySelector('.' + activeLink)?.focus({preventScroll: true});
        }
        setBoard(kind, 'ready', records.map(record => feedRow(kind, record, false)));
      } else {
        setBoard(kind, 'empty', [stateRow(BOARDS[kind].empty)]);
      }
    } catch {
      setBoard(kind, 'error', [stateRow('글 목록을 불러오지 못했습니다.', () => {
        const {panel} = byKind.get(kind);
        feed.querySelector('#' + panel.getAttribute('aria-labelledby'))?.focus({preventScroll: true});
        load(kind);
      })]);
    }
  }

  kinds.forEach(kind => load(kind));
}

const feed = document.querySelector('#homeCommunity[data-home-community]');
if (feed) initialize(feed);
