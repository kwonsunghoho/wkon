import { compressStudyVideo, prepareMissionVideo } from './wonder-video-file.js?v=20261222-full';
import { BlobSource, Input, MP4, QTFF, WEBM } from './vendor/wonder-video-codecs.mjs?v=1.66.5';

const limit = 50 * 1024 * 1024;

async function inspectTracks(file) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM] });
  try {
    if (!await input.canRead()) return null;
    const [video, audio] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
    return video ? { audio: Boolean(audio) } : null;
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

export async function compressVideo(file, onProgress, signal) {
  signal?.throwIfAborted();
  if (!file?.size) throw Error('비어 있는 파일은 올릴 수 없어요. 다른 영상을 선택해 주세요.');
  let last = -1;
  const report = fraction => {
    const percent = Math.min(99, Math.floor(fraction * 100));
    if (percent > last) {
      last = percent;
      onProgress?.(percent);
    }
  };
  report(0);
  const source = await inspectTracks(file);
  if (!source) throw Error('재생할 수 있는 MP4, MOV, WebM 동영상 파일을 선택해 주세요.');
  // 미션은 음성을 필수로 검사하지만, 직전 지원 영상은 무음 원본도 허용한다.
  const result = source.audio
    ? await prepareMissionVideo(file, report, signal)
    : await compressStudyVideo(file, limit, report, signal);
  signal?.throwIfAborted();
  if (!result.size || result.size > limit) throw Error('영상을 50MB 이내로 압축하지 못했어요. 길이를 줄여 다시 시도해 주세요.');
  // HEVC를 지원하지 않는 기기에서는 재생 녹화가 소리만 담은 파일을 만들 수 있다.
  const output = await inspectTracks(result);
  signal?.throwIfAborted();
  if (!output || (source.audio && !output.audio)) {
    throw Error('이 기기에서 영상이나 소리를 변환하지 못했어요. 촬영한 기기에서 올리거나 H.264 MP4로 저장해 다시 시도해 주세요.');
  }
  // 원본 파일명에는 지원자 이름 등 개인 정보가 들어갈 수 있다.
  const name = result.type === 'video/webm' ? 'previous.webm' : 'previous.mp4';
  onProgress?.(100);
  return new File([result], name, { type: result.type });
}
