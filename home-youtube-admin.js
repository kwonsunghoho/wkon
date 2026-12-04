import { limit, readVideos, saveVideos, titleFor, videoId, watchUrl, posterUrl } from './home-youtube-data.js';

export async function initVideoEditor(host) {
  if (!host || host.dataset.ready) return;
  host.dataset.ready = 'true';
  host.classList.add('video-editor');
  host.innerHTML = `
    <p class="ve-help">유튜브 링크를 붙여넣고 홈에 보여줄 순서대로 정렬하세요. 최대 4편까지 표시합니다.</p>
    <fieldset class="ve-fieldset" disabled><legend class="ve-sr">홈 유튜브 영상 편집</legend>
      <ol class="ve-list"></ol><button type="button" class="ve-add">＋ 영상 추가</button>
      <div class="ve-savebar"><button type="button" class="ve-save">홈에 저장</button></div>
    </fieldset>
    <p class="ve-status" role="status" aria-live="polite"></p>
    <button type="button" class="ve-reload" hidden>저장본 다시 불러오기</button>`;
  const fields = host.querySelector('fieldset'), list = host.querySelector('ol'), add = host.querySelector('.ve-add');
  const save = host.querySelector('.ve-save'), reload = host.querySelector('.ve-reload'), status = host.querySelector('.ve-status');
  let rows = [], version, baseline = '', expanded = null, counter = 0, saving = false;

  function rowFor(video) {
    return {key: String(++counter), url: video ? watchUrl(video.id) : '', title: video?.title || '',
      id: video?.id || '', hint: '', pending: null, controller: null};
  }
  function message(text, error = false) {
    status.textContent = text; status.classList.toggle('ve-error', error);
  }
  function changes() {
    return JSON.stringify(rows.map(r => [r.url.trim(), r.title.trim()]));
  }
  function syncButtons() {
    add.disabled = rows.length >= limit; save.disabled = saving || changes() === baseline;
  }
  function action(name, label, aria) {
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.action = name; button.textContent = label; button.setAttribute('aria-label', aria);
    return button;
  }
  function header(item, row, i) {
    const toggle = item.querySelector('.ve-toggle');
    toggle.setAttribute('aria-label', (i + 1) + '번째 영상 편집, ' + (row.title.trim() || '제목 입력 전'));
    item.querySelector('.ve-name').textContent = row.title.trim() || '새 영상';
    item.querySelector('.ve-hint').textContent = row.hint;
  }
  function render() {
    const items = rows.map((row,i) => {
      const li = document.createElement('li'); li.dataset.row = row.key;
      li.innerHTML = `<div class="ve-row-top"><button type="button" class="ve-toggle" data-action="edit">
        <span class="ve-position"></span><span class="ve-thumb"></span><span class="ve-name"></span>
        <span class="ve-caret" aria-hidden="true"></span></button></div>
        <div class="ve-form"><label>유튜브 링크<input type="url" inputmode="url" name="video-url" placeholder="https://youtu.be/…" autocomplete="off" spellcheck="false"></label>
        <label>홈에 표시할 제목<input name="video-title" type="text" maxlength="120"></label>
        <p class="ve-hint" aria-live="polite"></p><div class="ve-actions"></div></div>`;
      const form=li.querySelector('.ve-form'), toggle=li.querySelector('.ve-toggle');
      form.id = 've-row-' + row.key;
      form.hidden = expanded !== row.key;
      toggle.setAttribute('aria-expanded', String(!form.hidden)); toggle.setAttribute('aria-controls', form.id);
      li.querySelector('.ve-position').textContent = String(i+1);
      li.querySelector('.ve-caret').textContent = form.hidden ? '⌄' : '⌃';
      if (row.id) {
        const im = document.createElement('img'); im.src = posterUrl(row.id); im.alt = '';
        im.addEventListener('error',()=>{im.hidden = true;},{once:true});
        li.querySelector('.ve-thumb').append(im);
      }
      li.querySelector('[name="video-url"]').value = row.url;
      li.querySelector('[name="video-title"]').value = row.title;
      const up = action('up','↑ 위로',(i+1)+'번째 영상 위로');
      const down = action('down','↓ 아래로',(i+1)+'번째 영상 아래로');
      up.disabled = !i; down.disabled = i === rows.length-1;
      li.querySelector('.ve-actions').append(up,down,action('remove','목록에서 빼기',(i+1)+'번째 영상 목록에서 빼기'));
      header(li,row,i);
      return li;
    });
    list.replaceChildren(...items);
    syncButtons();
  }
  function activeItem(row) { return list.querySelector('[data-row="'+row.key+'"]'); }
  function paintMetadata(row) {
    const item = activeItem(row);
    if (!item) return;
    item.querySelector('[name="video-title"]').value = row.title;
    const thumb = item.querySelector('.ve-thumb');
    if (row.id && thumb.dataset.id !== row.id) {
      const image = document.createElement('img'); image.src=posterUrl(row.id); image.alt='';
      image.addEventListener('error',()=>{image.hidden=true;},{once:true});
      thumb.replaceChildren(image);thumb.dataset.id=row.id;
    } else if (!row.id) { thumb.replaceChildren(); delete thumb.dataset.id; }
    header(item,row,rows.indexOf(row)); syncButtons();
  }
  function updateUrl(row, value) {
    row.url = value;
    const id = videoId(value);
    if (id === row.id) { syncButtons(); return; }
    row.controller?.abort(); row.pending = null;
    row.id = id; row.title=''; row.hint='';
    if (!id) { paintMetadata(row); return; }
    row.hint='영상 제목을 불러오는 중입니다.'; paintMetadata(row);
    const controller=new AbortController(); row.controller=controller;
    const timeout=setTimeout(()=>controller.abort(),5500);
    row.pending=titleFor(id,controller.signal).then(title=>{
      if (row.controller!==controller || row.id!==id) return;
      if (!row.title.trim()) row.title=title;
      row.hint='';
    },()=>{
      if (row.controller===controller && row.id===id) row.hint='유튜브 제목을 가져올 수 없습니다. 표시할 제목을 직접 입력해 주세요.';
    }).finally(()=>{
      clearTimeout(timeout);
      if (row.controller!==controller) return;
      row.pending=null; row.controller=null; paintMetadata(row);
    });
  }
  list.addEventListener('input', event => {
    const item=event.target.closest('[data-row]'); if (!item) return;
    const row=rows.find(r=>r.key===item.dataset.row); if (!row) return;
    if (event.target.name==='video-url') updateUrl(row,event.target.value);
    else if (event.target.name==='video-title') {
      row.title=event.target.value; header(item,row,rows.indexOf(row)); syncButtons();
    }
    if (!reload.hidden) return;
    message('');
  });
  list.addEventListener('click', event => {
    const button=event.target.closest('button[data-action]'); if (!button) return;
    const key=button.closest('[data-row]').dataset.row;
    const index=rows.findIndex(r=>r.key===key), row=rows[index], op=button.dataset.action;
    if (!row) return;
    let focusRow=row;
    if(op==='edit') expanded=expanded===key?null:key;
    if(op==='up'||op==='down'){
      const other=index+(op==='up'?-1:1);
      if(other<0||other>=rows.length)return;
      [rows[index],rows[other]]=[rows[other],row]; expanded=key;
      message((other+1)+'번째로 옮겼습니다. 홈에 저장하면 반영됩니다.');
    }
    if(op==='remove'){
      row.controller?.abort(); rows.splice(index,1); expanded=null;
      focusRow=rows[Math.min(index,rows.length-1)];
      message(rows.length?'목록에서 뺐습니다. 홈에 저장하면 반영됩니다.':'빈 목록을 저장하면 홈의 유튜브 영역을 숨깁니다.');
    }
    render();
    if(focusRow) activeItem(focusRow).querySelector('.ve-toggle').focus();
    else add.focus();
  });
  add.addEventListener('click', () => {
    if(rows.length>=limit)return;
    const row=rowFor(); rows.push(row); expanded=row.key; message(''); render();
    activeItem(row).querySelector('[name="video-url"]').focus();
  });
  async function load() {
    fields.disabled=true;reload.hidden=true;message('영상 목록을 불러오는 중입니다.');
    try {
      const data=await readVideos();
      rows.forEach(row=>row.controller?.abort()); rows=data.videos.map(rowFor);
      version=data.version;expanded=null;baseline=changes();render();
      fields.disabled=false;message(rows.length?'':'영상이 없습니다. 영상을 추가해 주세요.');
    } catch {
      message('저장된 목록을 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.',true);
      reload.hidden=false;
    }
  }
  reload.addEventListener('click',load);
  function fieldError(row,name,text) {
    expanded=row.key;render();fields.disabled=false;
    const input=activeItem(row).querySelector('[name="'+name+'"]');
    input.setAttribute('aria-invalid','true');input.focus();message(text,true);
  }
  save.addEventListener('click', async () => {
    if(saving||version===undefined)return;
    saving=true;fields.disabled=true;message('저장 중입니다.');
    try {
      await Promise.all(rows.map(row=>row.pending));
      const ids=new Set();
      for(const row of rows){
        if(!row.id) {fieldError(row,'video-url','재생할 유튜브 영상 링크를 입력해 주세요.');return;}
        if(ids.has(row.id)) {fieldError(row,'video-url','이미 목록에 있는 영상입니다. 다른 영상을 선택해 주세요.');return;}
        if(!row.title.trim()){fieldError(row,'video-title','홈에 표시할 영상 제목을 입력해 주세요.');return;}
        ids.add(row.id);
      }
      const data=await saveVideos(rows.map(row=>({id:row.id,title:row.title})),version);
      version=data.version;rows=data.videos.map(rowFor);expanded=null;baseline=changes();render();
      reload.hidden=true;message(rows.length?'홈에 저장했습니다.':'저장했습니다. 홈에서 유튜브 영역을 숨겼습니다.');
      window.dispatchEvent(new Event('monc:home-videos-changed'));
    } catch(err) {
      if(err?.code==='home_video_conflict'){reload.hidden=false;reload.textContent='내 편집을 취소하고 저장본 열기';}
      message(err?.message || '저장하지 못했습니다. 다시 시도해 주세요.',true);
    } finally {
      saving=false;fields.disabled=false;syncButtons();
    }
  });
  await load();
}
