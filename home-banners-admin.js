import { isPosterUrl, readBanners, saveBanners, uploadPoster, validateBanners } from './home-banners-data.js?v=261231-img';

const modeNotes = {
  tabs: '프로그램 이름을 눌러 원하는 배너로 이동합니다.',
  peek: '다음 포스터가 살짝 보이고 손으로 넘길 수 있습니다.',
  auto: '6초마다 다음 배너로 넘어갑니다. 방문자가 멈출 수 있습니다.',
  list: '첫 배너를 크게 보여주고 나머지는 목록에 표시합니다.'
};

const icon = name => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function preview(box, src) {
  box.replaceChildren();
  if (!src) {
    box.textContent = '포스터 선택';
    return;
  }
  const img = new Image();
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.onerror = () => { if (box.contains(img)) box.textContent = '이미지 확인'; };
  img.src = src;
  box.append(img);
}

export async function initBannerEditor(host, guardSubmit) {
  if (host.dataset.ready) return;
  host.innerHTML = `
    <form id="hbForm" novalidate>
      <fieldset disabled hidden>
        <legend class="hb-sr">홈에 표시할 배너 편집</legend>
        <div class="hb-head">
          <h3>배너 순서 <span class="hb-count"></span></h3>
          <button type="button" class="hb-add"><span aria-hidden="true">＋</span> 배너 추가</button>
        </div>
        <p class="hb-note">모집이 끝나도 직접 내릴 때까지 홈에 표시됩니다.</p>
        <ol class="hb-list"></ol>
        <p class="hb-empty" hidden>배너가 없습니다. ‘배너 추가’로 포스터를 등록하세요.</p>
        <div class="hb-mode">
          <label>표시 방식
            <select name="mode">
              <option value="tabs">이름 탭</option>
              <option value="peek">옆으로 넘기기</option>
              <option value="auto">자동 전환</option>
              <option value="list">대표와 목록</option>
            </select>
          </label>
          <p class="hb-note"></p>
        </div>
      </fieldset>
      <div class="hb-foot">
        <div>
          <p class="hb-status" role="status" aria-live="polite"></p>
          <button type="button" class="hb-reload" hidden>다시 불러오기</button>
        </div>
        <button class="hb-save" type="submit" hidden>홈에 저장</button>
      </div>
    </form>`;
  const find = s => host.querySelector(s);
  const fields = find('fieldset'), list = find('ol'), mode = find('select');
  const save = find('.hb-save'), add = find('.hb-add'), reload = find('.hb-reload'), status = find('.hb-status');
  let rows = [], version, expanded = null, baseline;
  const snapshot = () => JSON.stringify([mode.value, rows.map(row => [row.item, row.local])]);
  const rowElement = row => list.children[rows.indexOf(row)];
  function note(message, error = false) {
    status.textContent = message;
    status.classList.toggle('hb-error', error);
  }
  function changed() {
    save.disabled = version === undefined || snapshot() === baseline;
    if (reload.hidden) note(save.disabled ? '' : version === null ? '처음 저장한 뒤에는 새 배너를 직접 추가해 주세요.' : '저장하면 홈에 반영됩니다.');
  }
  function updateMode() {
    const visible = rows.filter(row => row.item.visible).length;
    find('.hb-count').textContent = rows.length;
    find('.hb-mode p').textContent = visible === 0 ? '표시할 배너가 없으면 홈에서 배너 영역이 사라집니다.'
      : visible === 1 ? '한 장만 표시할 때는 넘김 버튼이 생기지 않습니다.' : modeNotes[mode.value];
  }
  function releaseFile(row) {
    if (row.local) URL.revokeObjectURL(row.local);
    row.file = null;
    row.local = '';
  }
  function paintPoster(li, row) {
    const src = row.local || (isPosterUrl(row.item.poster) ? row.item.poster.trim() : '');
    li.querySelectorAll('.hb-picture').forEach(box => preview(box, src));
  }
  function editPane(li, row) {
    const item = row.item;
    const pane = li.querySelector('.hb-edit');
    pane.innerHTML = `
      <div class="hb-upload">
        <div class="hb-picture"></div>
        <div class="hb-picker">
          <span class="hb-label">포스터</span>
          <p class="hb-note">가로 1.7:1 권장 · JPG, PNG, WebP · 최대 8MB</p>
          <p class="hb-note">공개할 자료만 등록하세요. 홈에서 내려도 이미지와 링크는 공개됩니다.</p>
          <label class="hb-choose">파일 선택<input type="file" name="file" accept="image/jpeg,image/png,image/webp"></label>
          <span class="hb-filename"></span>
        </div>
      </div>
      <label class="hb-text">배너 제목<input name="title" maxlength="40" autocomplete="off" placeholder="프로그램 이름"></label>
      <label class="hb-text">연결 링크<input name="href" type="text" inputmode="url" placeholder="https:// 또는 사이트 안의 주소" spellcheck="false" autocomplete="off"></label>
      <label class="hb-text">설명 (선택)<input name="description" maxlength="80" autocomplete="off"></label>
      <label class="hb-text">버튼 문구 (선택)<input name="label" maxlength="18" autocomplete="off"></label>
      <div class="hb-tools">
        <button type="button" data-act="remove">${icon('trash')}배너 삭제</button>
        <button type="button" data-act="fold">접기</button>
      </div>`;
    for (const key of ['title', 'description', 'href', 'label']) pane.querySelector('[name=' + key + ']').value = item[key];
    pane.querySelector('[name=description]').placeholder = item.program ? '비우면 모집 상태에 맞게 표시' : '한 줄 소개';
    pane.querySelector('[name=label]').placeholder = item.program ? '비우면 자동 표시' : '자세히 보기';
    pane.querySelector('.hb-filename').textContent = row.file?.name || '';
  }
  function render() {
    const items = rows.map((row, i) => {
      const item = row.item, editing = row === expanded;
      const li = document.createElement('li');
      li.innerHTML = `
        <div class="hb-row">
          <div class="hb-summary">
            <span class="hb-index">${i + 1}</span><div class="hb-picture"></div>
            <div class="hb-meta"><strong></strong><span class="hb-state"></span></div>
          </div>
          <div class="hb-controls">
            <button type="button" data-act="up">${icon('chev')}위로</button>
            <button type="button" data-act="down">${icon('chev')}아래로</button>
            <button type="button" data-act="show">${item.visible ? '홈에서 내리기' : '홈에 올리기'}</button>
            <button type="button" data-act="edit" aria-controls="hbEdit${i}" aria-expanded="${editing}">${icon('pen')}${editing ? '접기' : '편집'}</button>
          </div>
        </div>
        <div id="hbEdit${i}" class="hb-edit" hidden></div>`;
      li.querySelector('strong').textContent = item.title.trim() || '새 배너';
      li.querySelector('.hb-state').textContent = item.visible ? '홈에 표시' : '숨김';
      li.classList.toggle('hb-off', !item.visible);
      li.querySelector('[data-act=up]').disabled = i === 0;
      li.querySelector('[data-act=down]').disabled = i === rows.length - 1;
      for (const button of li.querySelectorAll('button')) {
        button.setAttribute('aria-label', (i + 1) + '번째 배너 ' + button.textContent);
      }
      if (editing) {
        editPane(li, row);
        li.querySelector('.hb-edit').hidden = false;
      }
      paintPoster(li, row);
      return li;
    });
    list.replaceChildren(...items);
    find('.hb-empty').hidden = rows.length > 0;
    updateMode();
    changed();
  }
  function showError(row, field, message) {
    expanded = row;
    render();
    const li = rowElement(row);
    const fieldName = field === 'poster' ? 'file' : field;
    const target = Array.from(li.querySelectorAll('input')).find(input => input.name === fieldName);
    (target || li.querySelector('[data-act=edit]')).focus();
    if (target) target.setAttribute('aria-invalid','true');
    note(message, true);
  }
  mode.onchange = () => { updateMode(); changed(); };
  add.onclick = () => {
    const item = {id:crypto.randomUUID(), title:'', description:'', href:'', label:'', poster:'', visible:true, program:''};
    expanded = {item, local:''};
    rows.push(expanded);
    render();
    rowElement(expanded).querySelector('[name=title]').focus({preventScroll:true});
    rowElement(expanded).querySelector('.hb-edit').scrollIntoView({block:'start'});
  };
  list.oninput = event => {
    const input = event.target;
    if (input.type === 'file') return;
    const row = expanded;
    row.item[input.name] = input.value;
    input.removeAttribute('aria-invalid');
    if (input.name === 'title') rowElement(row).querySelector('strong').textContent = input.value.trim() || '새 배너';
    changed();
  };
  list.onchange = event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || !file.size || file.size > 8 * 1024 * 1024) {
      showError(expanded, 'poster', '8MB 이하의 JPG, PNG, WebP 이미지를 선택해 주세요.');
      return;
    }
    releaseFile(expanded);
    expanded.file = file;
    expanded.local = URL.createObjectURL(file);
    const li = rowElement(expanded);
    li.querySelector('.hb-filename').textContent = file.name;
    event.target.removeAttribute('aria-invalid');
    paintPoster(li, expanded);
    changed();
  };
  list.onclick = event => {
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    const i = Array.from(list.children).indexOf(button.closest('li'));
    const row = rows[i], action = button.dataset.act;
    let next = row;
    if (action === 'edit' || action === 'fold') expanded = expanded === row ? null : row;
    if (action === 'show') row.item.visible = !row.item.visible;
    if (action === 'up' || action === 'down') {
      const other = i + (action === 'up' ? -1 : 1);
      if (!rows[other]) return;
      [rows[other], rows[i]] = [row, rows[other]];
    }
    if (action === 'remove') {
      if (!confirm('‘' + (row.item.title || '새 배너') + '’ 배너를 목록에서 삭제할까요? 홈에 저장하면 반영됩니다.')) return;
      releaseFile(row);
      rows.splice(i, 1);
      expanded = null;
      next = rows[i] || rows[i - 1];
    }
    render();
    if (!next) add.focus();
    else {
      const li = rowElement(next);
      const target = li.querySelector('[data-act=' + action + ']:enabled') || li.querySelector('[data-act=edit]');
      target.focus({preventScroll:true});
      if (action === 'edit' && expanded) li.querySelector('.hb-edit').scrollIntoView({block:'start'});
      else li.scrollIntoView({block:'nearest'});
    }
  };
  function reset(saved) {
    rows.forEach(releaseFile);
    rows = saved.items.map(item => ({item, local:''}));
    mode.value = saved.mode;
    version = saved.version;
    expanded = null;
    baseline = version === null ? null : snapshot();
    reload.hidden = true;
    fields.hidden = save.hidden = false;
    render();
  }
  async function load() {
    fields.disabled = true;
    save.disabled = true;
    reload.hidden = true;
    note('저장된 배너를 불러오는 중입니다.');
    try {
      reset(await readBanners());
    } catch {
      note('배너를 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.', true);
      reload.hidden = false;
    } finally {
      fields.disabled = false;
      save.disabled = version === undefined || snapshot() === baseline;
    }
  }
  reload.onclick = load;
  guardSubmit('hbForm', async () => {
    if (version === undefined || baseline === snapshot() || fields.disabled) return;
    fields.disabled = true;
    reload.hidden = true;
    note('변경 사항을 확인하고 있습니다.');
    let uploadRow;
    try {
      // 파일을 올리기 전에 다른 필드의 오류부터 안내한다. 검사용 경로는 저장 전에 실제 포스터로 바꾼다.
      const data = validateBanners({
        mode:mode.value,
        items:rows.map(({item,file}) => file ? {...item,poster:'images/home-handwriting.webp'} : item)
      });
      for (const [i,row] of rows.entries()) {
        if (!row.file) continue;
        uploadRow = row;
        note((i + 1) + '번째 포스터를 올리고 있습니다.');
        row.item.poster = data.items[i].poster = await uploadPoster(row.file);
        releaseFile(row);
        paintPoster(rowElement(row), row);
        uploadRow = null;
      }
      note('홈에 저장하고 있습니다.');
      reset(await saveBanners(data, version));
      note(rows.some(row => row.item.visible) ? '홈에 저장했습니다.' : '홈에서 모든 배너를 내렸습니다.');
    } catch (error) {
      fields.disabled = false;
      const message = error.message || '저장하지 못했습니다. 다시 시도해 주세요.';
      if (uploadRow || rows[error.index]) showError(uploadRow || rows[error.index], uploadRow ? 'poster' : error.field, message);
      else note(message, true);
      if (error.code === 'home_banner_conflict') {
        reload.textContent = '내 편집을 취소하고 저장본 열기';
        reload.hidden = false;
      }
    } finally {
      fields.disabled = false;
      // 공통 제출 잠금이 풀린 다음 변경 여부를 다시 반영한다.
      setTimeout(() => { save.disabled = baseline === snapshot(); }, 0);
    }
  });
  host.dataset.ready = 'true';
  await load();
}
