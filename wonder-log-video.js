const bucket = 'wonder-log-videos';
const $ = id => document.getElementById(id);
const size = bytes => (bytes / 1048576).toFixed(1) + ' MB';
const date = at => new Date(at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
const signalKey = 'pre.video.file';

export function videoPanel(canUpload) {
  return '<div id="logVideo">' +
    '<strong>직전 지원 영상</strong>' +
    '<p>올린 파일은 본인과 원더로그 담당 선생님만 볼 수 있어요.</p>' +
    '<div id="logVideoInfo" hidden></div>' +
    '<video id="play" hidden playsinline controls preload="none" controlslist="nodownload" aria-label="직전 지원 영상"></video>' +
    '<div class="videoActions"><button type="button" id="logVideoPlay" hidden>영상 재생</button>' +
    (canUpload ?
      '<input id="logVideoFile" type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm" hidden>' +
      '<button type="button" id="logVideoPick" disabled>영상 파일 올리기</button>' +
      '<button type="button" id="logVideoImport" hidden>지원 영상 불러오기</button>' +
      '<button type="button" id="logVideoLesson" data-action="media" hidden>수업 영상 선택</button>' : '') +
    '<button type="button" id="logVideoRetry" hidden>다시 확인</button></div>' +
    '<p id="logVideoStatus" role="status"></p>' +
    (canUpload ? '<p class="videoHint">MP4 · MOV · WebM 파일을 자동 압축해요. 영상이 없으면 건너뛰어도 돼요.</p>' : '') +
    '</div>';
}

// 공동 문서에는 변경 알림용 ID만 남긴다. 첨부 정보와 실제 파일은 매번 별도로 권한을 확인한다.
export function connectVideo(n, info) {
  const app = n.app, player = $('play'), picker = $('logVideoFile'), status = $('logVideoStatus');
  const signal = n.listeners.signal;
  let active, original, legacy, observed, busy = false, request = 0, objectURL;
  const storage = () => MONC.sb.storage.from(bucket);

  function message(text, failed = false) {
    status.textContent = text;
    status.classList.toggle('failed', failed);
  }
  function clear() {
    player.onerror = null;
    player.hidden = true;
    if (player.hasAttribute('src')) {
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = null;
  }
  signal.addEventListener('abort', clear, { once: true });
  const controls = () => {
    for (const b of $('logVideo').querySelectorAll('button')) b.disabled = busy;
  };
  function render(data) {
    if (active?.id !== data.video?.id) clear();
    active = data.video;
    original = data.original;
    legacy = !active && info.videos?.find(v => v.id === n.value('videoRef'));
    const meta = $('logVideoInfo');
    meta.hidden = $('logVideoPlay').hidden = !active && !legacy;
    meta.textContent = active ? date(active.at) + ' 등록 · ' + size(active.bytes)
      : legacy ? legacy.title + ' · ' + date(legacy.at) : '';
    if (picker) {
      $('logVideoPick').textContent = active || legacy ? '다른 영상 올리기' : '영상 파일 올리기';
      $('logVideoImport').hidden = !original;
      $('logVideoLesson').hidden = !info.videos?.length;
    }
    $('logVideoRetry').hidden = true;
    controls();
  }
  async function call(act, args = {}) {
    const { data, error } = await MONC.sb.rpc('wonder_log_video', { act, p: { app, ...args } });
    if (error || !data) throw Error('video');
    return data;
  }
  async function sync(force = false) {
    const id = n.value(signalKey);
    if (n.closed || busy || (!force && id === observed)) return;
    observed = id;
    const seq = ++request;
    try {
      const data = await call('get');
      if (n.closed || seq !== request) return;
      render(data);
      message(!active && !legacy && n.value('videoRef') ? '기존 영상의 보관 기간이나 권한을 확인해 주세요.' : '');
    } catch {
      if (n.closed || seq !== request) return;
      clear();
      message('영상 정보를 불러오지 못했어요. 연결을 확인해 주세요.', true);
      $('logVideoRetry').hidden = false;
    }
  }
  $('logVideoRetry').onclick = () => sync(true);

  async function source(id, recruitment) {
    const { data, error } = await MONC.sb.functions.invoke(recruitment ? 'wonder-video' : 'academy-media', {
      body: recruitment ? { action: 'play', id } : { action: 'read', params: { id } },
    });
    if (error || !data?.url || (recruitment && data.kind !== 'file')) throw Error('source');
    const response = await fetch(data.url, { cache: 'no-store', signal });
    if (!response.ok) throw Error('file');
    const blob = await response.blob();
    return new File([blob], 'previous.mp4', { type: blob.type });
  }
  async function upload(input) {
    if (!picker || !input || busy || n.closed) return;
    if ((active || legacy) && !confirm('새 영상이 저장되면 원더로그에서 기존 영상을 볼 수 없어요. 영상을 교체할까요?')) return;
    ++request;
    busy = true;
    controls();
    let phase = 'source';
    try {
      message('영상을 준비하고 있어요.');
      const file = input instanceof File ? input : await source(input.id, input === original);
      const { compressVideo } = await import('./wonder-log-compress.js?v=1230p3');
      phase = 'compress';
      const output = await compressVideo(file, p => message('영상 압축 중 · ' + p + '%'), signal);
      phase = 'upload';
      const meta = { bytes: output.size, mime: output.type };
      message('압축 완료 · ' + size(file.size) + ' → ' + size(output.size) + ' · 업로드 중');
      const ticket = await call('prepare', meta);
      signal.throwIfAborted();
      const result = await storage().upload(ticket.path, output, {
        contentType: output.type, cacheControl: '0', upsert: false,
      });
      if (result.error) throw result.error;
      phase = 'commit';
      const data = await call('commit', { id: ticket.id });
      if (n.closed) return;
      render(data);
      observed = data.video.id;
      n.set(signalKey, observed);
      message('압축한 영상을 저장했어요.');
      // 교체된 파일은 이미 읽을 수 없다. 정리 실패 시 다음 교체에서 다시 요청한다.
      if (data.cleanup?.length) storage().remove(data.cleanup).catch(() => {});
    } catch (err) {
      if (n.closed) return;
      const failure = phase === 'compress' && /[가-힣]/.test(err.message) ? err.message :
        phase === 'source' ? '영상을 불러오지 못했어요. 원본 파일을 직접 올려 주세요.' :
        phase === 'commit' ? '저장 결과를 확인하지 못했어요. 다시 확인을 눌러 주세요.' :
        '업로드하지 못했어요. 연결을 확인하고 다시 시도해 주세요.';
      message(failure, true);
      if (phase === 'commit') $('logVideoRetry').hidden = false;
    } finally {
      busy = false;
      if (!n.closed) { controls(); sync(); }
    }
  }
  if (picker) {
    $('logVideoPick').onclick = () => picker.click();
    picker.onchange = () => {
      const file = picker.files[0];
      picker.value = '';
      upload(file);
    };
    $('logVideoImport').onclick = () => upload(original);
  }
  $('logVideoPlay').onclick = async () => {
    if (busy || n.closed || !(active || legacy)) return;
    const seq = ++request;
    busy = true;
    controls();
    clear();
    message('영상을 불러오고 있어요.');
    try {
      const blob = active ? (await storage().download(active.path)).data : await source(legacy.id, false);
      if (n.closed || seq !== request || observed !== n.value(signalKey)) return;
      if (!blob?.size || (active && blob.size !== active.bytes)) throw Error('file');
      objectURL = URL.createObjectURL(blob);
      player.onerror = () => message('이 브라우저에서 영상을 재생할 수 없어요.', true);
      player.src = objectURL;
      player.hidden = false;
      message('');
      await player.play();
    } catch (err) {
      if (n.closed) return;
      if (err.name === 'NotAllowedError') message('영상 안의 재생 버튼을 눌러 주세요.');
      else {
        message('영상을 열지 못했어요. 연결과 열람 권한을 다시 확인해 주세요.', true);
        $('logVideoRetry').hidden = false;
      }
    } finally {
      busy = false;
      if (!n.closed) { controls(); sync(); }
    }
  };
  sync(true);
  return { sync, useLesson: id => upload(info.videos?.find(v => v.id === id)) };
}
