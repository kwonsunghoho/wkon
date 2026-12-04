// 브라우저 내 변환이므로 원본 파일은 저장소로 전송하지 않는다.
import {
  BlobSource, BufferTarget, Conversion, Input, MP4, QTFF, WEBM,
  Mp4OutputFormat, Output, Quality, canEncodeAudio, registerAacEncoder,
} from './vendor/wonder-video-codecs.mjs?v=1.66.5';

const formats = [MP4, QTFF, WEBM];
const storageLimit = 50 * 1024 * 1024;
let audioEncoderRegistered = false;

export async function prepareInterviewFile(file, maxSeconds, maxMB, report) {
  const input = new Input({ source: new BlobSource(file), formats });
  const limit = Math.min(storageLimit, maxMB * 1024 * 1024);
  try {
    if (!await input.canRead()) throw Error('MP4, MOV, WebM 동영상 파일을 선택해 주세요.');
    const [track, audio, duration] = await Promise.all([
      input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.computeDuration(),
    ]);
    if (!track || !audio || !Number.isFinite(duration) || duration <= 0) {
      throw Error('영상과 음성이 모두 들어 있는 동영상을 선택해 주세요.');
    }
    if (duration > maxSeconds + .5) throw Error('영상 길이 제한을 확인해 주세요.');
    const [width, height, videoCodec, audioCodec] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.getCodec(), audio.getCodec(),
    ]);
    const bitrate = Math.min(1700000, Math.max(160000, Math.floor(limit * 7 / Math.max(20, duration)) - 96000));
    const transcodeVideo = videoCodec !== 'avc' || Math.min(width, height) > 720 || file.size > limit * .85;
    if (audioCodec !== 'aac' && !audioEncoderRegistered && !await canEncodeAudio('aac')) {
      registerAacEncoder();
      audioEncoderRegistered = true;
    }
    const size = width > height ? { height: 720 } : { width: 720 };
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const conversion = await Conversion.init({
      input, output, tracks: 'primary', tags: {}, showWarnings: false,
      video: transcodeVideo ? {
        ...(Math.min(width, height) > 720 ? size : {}), codec: 'avc', quality: new Quality({ bitrate }),
      } : { codec: 'avc' },
      audio: audioCodec === 'aac' ? { codec: 'aac' } : { codec: 'aac', quality: new Quality({ bitrate: 96000 }) },
    });
    if (!conversion.isValid || !conversion.utilizedTracks.includes(track) || !conversion.utilizedTracks.includes(audio)) {
      throw Error('이 브라우저에서 영상과 음성을 변환할 수 없습니다. Safari 또는 Chrome에서 다시 시도하거나 H.264 MP4로 저장해 주세요.');
    }
    conversion.onProgress = report;
    await conversion.execute();
    if (!target.buffer?.byteLength || target.buffer.byteLength > limit) {
      throw Error('압축한 영상이 업로드 용량 제한을 넘었습니다. 해상도를 낮춰 저장한 뒤 다시 시도해 주세요.');
    }
    return new File([target.buffer], 'interview.mp4', { type: 'video/mp4' });
  } catch (error) {
    if (error instanceof Error && /^[가-힣]/.test(error.message)) throw error;
    throw Error('영상을 변환할 수 없습니다. Safari 또는 Chrome에서 다시 시도하거나 H.264 MP4로 저장해 주세요.');
  } finally {
    input.dispose();
  }
}
