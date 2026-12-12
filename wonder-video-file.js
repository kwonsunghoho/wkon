// 브라우저 내 변환이므로 원본 파일은 저장소로 전송하지 않는다.
import {
  BlobSource, BufferTarget, Conversion, Input, MP4, QTFF, WEBM,
  Mp4OutputFormat, Output, Quality, canEncodeAudio, registerAacEncoder,
} from './vendor/wonder-video-codecs.mjs?v=1.66.5';

const formats = [MP4, QTFF, WEBM];
const storageLimit = 50 * 1024 * 1024;
let audioEncoderRegistered = false;

export function prepareInterviewFile(file, maxSeconds, maxMB, report) {
  return prepareVideo(file, Math.min(storageLimit, maxMB * 1024 * 1024), report, {
    maxSeconds, name: 'interview.mp4',
  });
}

export async function compressStudyVideo(file, limit, report, signal) {
  const stem = file.name.replace(/\.[^.]+$/, '').slice(0, 248) || '스터디 영상';
  const options = { study: true, name: stem + '.mp4', signal };
  try { return await prepareVideo(file, limit, report, options); }
  catch (failure) {
    if (!failure.encodedBytes) throw failure;
    const budgetBytes = Math.floor(limit * Math.min(.65, .8 * limit / failure.encodedBytes));
    return prepareVideo(file, limit, share => report(share, true), { ...options, budgetBytes });
  }
}

async function prepareVideo(file, limit, report, { maxSeconds, study = false, budgetBytes = limit, name, signal }) {
  const input = new Input({ source: new BlobSource(file), formats });
  try {
    signal?.throwIfAborted();
    if (!await input.canRead()) throw Error('MP4, MOV, WebM 동영상 파일을 선택해 주세요.');
    const [track, audio, duration] = await Promise.all([
      input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.computeDuration(),
    ]);
    if (!track || (!study && !audio) || !Number.isFinite(duration) || duration <= 0) {
      throw Error(study ? '재생할 수 있는 동영상 파일을 선택해 주세요.' : '영상과 음성이 모두 들어 있는 동영상을 선택해 주세요.');
    }
    if (maxSeconds != null && duration > maxSeconds + .5) throw Error('영상 길이 제한을 확인해 주세요.');
    const [width, height, videoCodec, audioCodec] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.getCodec(), audio?.getCodec(),
    ]);
    const budget = Math.floor(budgetBytes * 7 / Math.max(1, duration));
    const audioRate = audio ? Math.min(96000, Math.floor(budget / 4)) : 0;
    if (study && budget - audioRate < 80000) throw Error('남은 첨부 용량에 맞추기 어렵습니다. 영상 길이를 줄이거나 다른 첨부를 제거해 주세요.');
    const bitrate = study ? Math.min(2200000, budget - audioRate)
      : Math.min(1700000, Math.max(160000, Math.floor(limit * 7 / Math.max(20, duration)) - 96000));
    const transcodeVideo = videoCodec !== 'avc' || Math.min(width, height) > 720 || file.size > limit * .85;
    const encodeAudio = audio && (audioCodec !== 'aac' || (study && await audio.canDecode()));
    if (encodeAudio && !audioEncoderRegistered && !await canEncodeAudio('aac')) {
      registerAacEncoder();
      audioEncoderRegistered = true;
    }
    let shortSide = study && bitrate < 500000 ? 360 : 720;
    if (budgetBytes < limit) shortSide = bitrate < 500000 ? 240 : 480;
    const size = width > height ? { height: shortSide } : { width: shortSide };
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conversion = await Conversion.init({
      input, output, tracks: 'primary', tags: {}, showWarnings: false,
      video: transcodeVideo ? {
        ...(Math.min(width, height) > shortSide ? size : {}), codec: 'avc', quality: new Quality({ bitrate }),
        forceTranscode: study,
      } : { codec: 'avc' },
      audio: encodeAudio ? { codec: 'aac', quality: new Quality({ bitrate: study ? audioRate : 96000 }) } : { codec: 'aac' },
    });
    if (!conversion.isValid || !conversion.utilizedTracks.includes(track) || (audio && !conversion.utilizedTracks.includes(audio))) {
      throw Error('이 브라우저에서 영상과 음성을 변환할 수 없습니다. Safari 또는 Chrome에서 다시 시도하거나 H.264 MP4로 저장해 주세요.');
    }
    conversion.onProgress = report;
    signal?.throwIfAborted();
    const cancel = () => { conversion.cancel().catch(() => {}); };
    signal?.addEventListener('abort', cancel, { once: true });
    try { await conversion.execute(); }
    finally { signal?.removeEventListener('abort', cancel); }
    signal?.throwIfAborted();
    if (!target.buffer?.byteLength || target.buffer.byteLength > limit) {
      throw Object.assign(Error('압축한 영상이 업로드 용량 제한을 넘었습니다. 해상도를 낮춰 저장한 뒤 다시 시도해 주세요.'), {encodedBytes:target.buffer?.byteLength});
    }
    return new File([target.buffer], name, { type: 'video/mp4' });
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Error && /^[가-힣]/.test(error.message)) throw error;
    throw Error('영상을 변환할 수 없습니다. Safari 또는 Chrome에서 다시 시도하거나 H.264 MP4로 저장해 주세요.');
  } finally {
    input.dispose();
  }
}
