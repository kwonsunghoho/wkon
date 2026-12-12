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

export function compressStudyVideo(file, limit, report, signal) {
  const stem = file.name.replace(/\.[^.]+$/, '').slice(0, 248) || '스터디 영상';
  return prepareVideo(file, limit, report, { study: true, name: stem + '.mp4', signal });
}

// 영상에 쓸 수 있는 초당 비트 수에 맞춰 해상도와 프레임 수를 함께 줄인다.
const studyProfiles = [
  { minRate: 700000, shortSide: 720, fps: 30 },
  { minRate: 400000, shortSide: 480, fps: 24 },
  { minRate: 220000, shortSide: 360, fps: 20 },
  { minRate: 110000, shortSide: 240, fps: 15 },
  { minRate:  50000, shortSide: 180, fps: 10 },
  { minRate:      0, shortSide: 120, fps: 6 },
];

function resize(width, height, shortSide) {
  if (Math.min(width, height) <= shortSide) return {};
  return width > height ? { height: shortSide } : { width: shortSide };
}

async function encodeMp4(input, track, audio, options, report, signal) {
  signal?.throwIfAborted();
  const sound = options.audio;
  // 브라우저가 기본 AAC는 지원해도 낮은 비트율이나 모노 설정은 지원하지 않을 수 있다.
  if (sound.quality && !audioEncoderRegistered && !await canEncodeAudio('aac', {
    numberOfChannels: sound.numberOfChannels ?? await audio.getNumberOfChannels(),
    sampleRate: sound.sampleRate ?? await audio.getSampleRate(),
    quality: sound.quality,
  })) {
    registerAacEncoder();
    audioEncoderRegistered = true;
  }
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const conversion = await Conversion.init({
    input, output, tracks: 'primary', tags: {}, showWarnings: false, ...options,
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
  if (!target.buffer?.byteLength) throw Error('영상을 변환하지 못했습니다. 재생할 수 있는 동영상 파일을 선택해 주세요.');
  return target.buffer;
}

async function encodeStudyVideo(input, track, audio, { width, height, encodeAudio, duration, limit, report, signal }) {
  const { averagePacketRate } = await track.computePacketStats(60);
  const copiedAudioRate = audio && !encodeAudio ? (await audio.computePacketStats(60)).averageBitrate : 0;
  // MP4 헤더와 인코더 오차를 위해 1/8을 남기고, 재시도 때도 원본의 전체 길이와 음성을 유지한다.
  const budget = Math.floor(limit * 7 / duration - copiedAudioRate);
  const minimum = 24000 + (encodeAudio ? 16000 : 0);
  let rate = Math.max(minimum, Math.min(budget, 2200000 + (encodeAudio ? 96000 : 0)));
  let attempt = 1;
  while (true) {
    signal?.throwIfAborted();
    const audioRate = encodeAudio ? Math.min(96000, Math.max(16000, Math.floor(rate / 4))) : 0;
    const videoRate = rate - audioRate;
    const profile = studyProfiles.find((level, index) => index >= attempt - 1 && videoRate >= level.minRate)
      || studyProfiles.at(-1);
    const video = {
      codec: 'avc', forceTranscode: true, quality: new Quality({ bitrate: videoRate }),
      ...resize(width, height, profile.shortSide),
    };
    if (averagePacketRate > profile.fps) video.frameRate = profile.fps;
    const sound = { codec: 'aac' };
    if (encodeAudio) {
      sound.quality = new Quality({ bitrate: audioRate });
      if (audioRate < 64000) {
        sound.numberOfChannels = 1;
        sound.sampleRate = audioRate < 32000 ? 16000 : 24000;
      }
    }
    const progress = share => report(share, attempt);
    progress(0);
    const buffer = await encodeMp4(input, track, audio, { video, audio: sound }, progress, signal);
    if (buffer.byteLength <= limit) return buffer;
    if (rate === minimum) throw Error('최저 화질로 압축해도 첨부 용량을 넘습니다. 영상 길이를 줄이거나 다른 첨부를 제거해 주세요.');

    // 실제 초과량을 반영하고, 같은 설정을 반복하지 않도록 매번 목표 비트율을 낮춘다.
    const factor = Math.min(.6, .85 * limit / buffer.byteLength);
    rate = Math.max(minimum, Math.floor(rate * factor));
    attempt++;
  }
}

async function prepareVideo(file, limit, report, { maxSeconds, study = false, name, signal }) {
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
    const encodeAudio = audio && (audioCodec !== 'aac' || (study && await audio.canDecode()));
    let buffer;
    if (study) {
      buffer = await encodeStudyVideo(input, track, audio, { width, height, encodeAudio, duration, limit, report, signal });
    } else {
      const bitrate = Math.min(1700000, Math.max(160000, Math.floor(limit * 7 / Math.max(20, duration)) - 96000));
      const transcodeVideo = videoCodec !== 'avc' || Math.min(width, height) > 720 || file.size > limit * .85;
      buffer = await encodeMp4(input, track, audio, {
        video: transcodeVideo ? { ...resize(width, height, 720), codec: 'avc', quality: new Quality({ bitrate }) } : { codec: 'avc' },
        audio: encodeAudio ? { codec: 'aac', quality: new Quality({ bitrate: 96000 }) } : { codec: 'aac' },
      }, report);
      if (buffer.byteLength > limit) throw Error('압축한 영상이 업로드 용량 제한을 넘었습니다. 해상도를 낮춰 저장한 뒤 다시 시도해 주세요.');
    }
    return new File([buffer], name, { type: 'video/mp4' });
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Error && /^[가-힣]/.test(error.message)) throw error;
    throw Error('영상을 변환할 수 없습니다. Safari 또는 Chrome에서 다시 시도하거나 H.264 MP4로 저장해 주세요.');
  } finally {
    input.dispose();
  }
}
