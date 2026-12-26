// 동일 출처에서 영상을 변환하도록 배포할 브라우저 모듈의 입력이다.
// deno bundle --platform browser --minify -o vendor/wonder-video-codecs.mjs scripts/wonder-video-codecs.ts
export {
  BlobSource, BufferTarget, StreamTarget, Conversion, Input, MP4, QTFF, WEBM,
  Mp4OutputFormat, Output, Quality, canEncodeAudio,
} from 'npm:mediabunny@1.66.5';
export { registerAacEncoder } from 'npm:@mediabunny/aac-encoder@1.66.5';
