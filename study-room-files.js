'use strict';
window.StudyRoomFiles = (() => {
  const limit = 40 * 1024 * 1024;
  const cache = new WeakMap();
  const isVideo = file => file.type.startsWith('video/') ||
    ((!file.type || file.type === 'application/octet-stream') && /\.(mp4|mov|m4v|webm)$/i.test(file.name));

  async function prepare(files, available, status, cancel, session) {
    session.throwIfAborted();
    if (files.some(file => !file.size)) throw {userMessage:'빈 파일은 첨부할 수 없습니다.'};
    if (files.reduce((sum, file) => sum + file.size, 0) <= available) return files;
    const videos = files.filter(isVideo).sort((a,b) => a.size - b.size);
    let remaining = available - files.filter(file => !isVideo(file)).reduce((sum,file) => sum + file.size, 0);
    if (!videos.length || remaining <= 0) throw {userMessage:'첨부 합계가 40MB를 넘습니다. 다른 파일을 줄이거나 제거해 주세요.'};

    const controller = new AbortController();
    const abort = () => controller.abort();
    cancel.hidden = false;
    cancel.addEventListener('click', abort);
    session.addEventListener('abort', abort, {once:true});
    const prepared = new Map();
    try {
      status.textContent = '영상 압축을 준비하고 있습니다.';
      const {compressStudyVideo} = await import('./wonder-video-file.js?v=20261212-fit');
      for (const [index, video] of videos.entries()) {
        controller.signal.throwIfAborted();
        const budget = Math.floor(remaining / (videos.length - index));
        let file = video;
        if (file.size > budget) {
          const cached = cache.get(video);
          if (cached && cached.size <= budget) file = cached;
          else {
            const report = (share, attempt = 1) => {
              const label = videos.length > 1 ? `영상 ${index + 1}/${videos.length}` : '영상';
              const phase = attempt > 1 ? `${attempt}차 압축 중` : '압축 중';
              const value = `${label} ${phase} · ${Math.round(share * 100)}%`;
              if (status.textContent !== value) status.textContent = value;
            };
            report(0);
            file = await compressStudyVideo(video, budget, report, controller.signal);
            cache.set(video, file);
          }
        }
        prepared.set(video, file);
        remaining -= file.size;
      }
      controller.signal.throwIfAborted();
      const ready = files.map(file => prepared.get(file) || file);
      if (ready.reduce((sum, file) => sum + file.size, 0) > available) {
        throw Error('첨부 용량을 넘었습니다. 영상 길이를 줄이거나 다른 첨부를 제거해 주세요.');
      }
      return ready;
    } catch (failure) {
      if (controller.signal.aborted) throw {userMessage:'압축을 취소했습니다. 선택한 파일로 다시 시도할 수 있습니다.'};
      throw {userMessage:/^[가-힣]/.test(failure.message) ? failure.message : '영상 압축 도구를 열지 못했습니다. 다시 시도해 주세요.'};
    } finally {
      cancel.hidden = true;
      cancel.removeEventListener('click', abort);
      session.removeEventListener('abort', abort);
    }
  }

  return {limit, isVideo, prepare};
})();
