// 기기별 인코더의 출력 크기를 재현해 첨부 한도와 재압축 종료 조건을 검증한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Conversion, Input } from '../vendor/wonder-video-codecs.mjs?v=1.66.5';
import { compressStudyVideo, prepareInterviewFile, prepareMissionVideo } from '../wonder-video-file.js';

const file = new File(['영상'], '면접.mov', { type: 'video/quicktime' });
const limit = 40 * 1024 * 1024;

globalThis.window = {};
await import('../study-room-files.js');
const { StudyRoomFiles } = window;
delete globalThis.window;

function upload(files, send) {
  return StudyRoomFiles.upload(files, limit, {}, new EventTarget(), new AbortController().signal, send);
}

function fixture(t, sizes, { duration = 90, audio = true } = {}) {
  const track = {
    getDisplayWidth: () => 1080, getDisplayHeight: () => 1920, getCodec: () => 'avc',
    computePacketStats: () => ({ averagePacketRate: 60 }),
  };
  const sound = audio ? {
    getCodec: () => 'aac', canDecode: () => true, getNumberOfChannels: () => 2, getSampleRate: () => 48000,
  } : null;
  t.mock.method(Input.prototype, 'canRead', () => true);
  t.mock.method(Input.prototype, 'getPrimaryVideoTrack', () => track);
  t.mock.method(Input.prototype, 'getPrimaryAudioTrack', () => sound);
  t.mock.method(Input.prototype, 'computeDuration', () => duration);
  const rounds = [];
  t.mock.method(Conversion, 'init', options => ({
    isValid: true, utilizedTracks: [track, sound].filter(Boolean), async cancel() {},
    async execute() {
      rounds.push(options);
      if (rounds.length > 15) throw Error('재압축이 끝나지 않습니다.');
      const size = sizes[rounds.length - 1] ?? limit + 1;
      options.output.target.buffer = size > limit ? { byteLength: size } : new ArrayBuffer(size);
      this.onProgress(1, duration);
    },
  }));
  return rounds;
}

test('연속 초과 후 원본에서 다시 압축하고 한도에 맞는 즉시 반환한다', async t => {
  const rounds = fixture(t, [limit + 5000, limit + 1000, limit + 10, limit]);
  const attempts = [];
  const result = await compressStudyVideo(file, limit, (share, n) => { if (share === 1) attempts.push(n); });
  assert.deepEqual(attempts, [1, 2, 3, 4]);
  assert.equal(result.size, limit);
  assert.equal(result.type, 'video/mp4');
  assert.equal(result.name, '면접.mp4');
  assert.ok(rounds.every(r => r.input === rounds[0].input && r.audio.codec === 'aac'));
  assert.deepEqual(rounds.map(r => r.video.width), [720, 480, 360, 240]);
});

test('긴 영상도 압축을 시도하고 다른 첨부를 뺀 남은 용량에 맞춘다', async t => {
  const rounds = fixture(t, [32000000, 20000000], {duration: 3600});
  const result = await compressStudyVideo(file, 31000000, () => {});
  assert.equal(result.size, 20000000);
  assert.equal(rounds.length, 2);
  assert.equal(rounds[0].audio.numberOfChannels, 1);
});

test('최저 화질에서도 초과하면 파일을 반환하지 않고 멈춘다', async t => {
  const rounds = fixture(t, [], {duration: 10800});
  await assert.rejects(compressStudyVideo(file, limit, () => {}), /최저 화질/);
  assert.equal(rounds.length, 1);
});

test('취소하면 다음 압축을 시작하지 않는다', async t => {
  const rounds = fixture(t, [limit + 1]);
  const controller = new AbortController();
  await assert.rejects(compressStudyVideo(file, limit, share => {
    if (share === 1) controller.abort();
  }, controller.signal), {name:'AbortError'});
  assert.equal(rounds.length, 1);
});

test('무음 영상은 스터디에서만 허용한다', async t => {
  fixture(t, [1000], {audio:false});
  assert.equal((await compressStudyVideo(file, limit, () => {})).size, 1000);
  await assert.rejects(prepareInterviewFile(file, 120, 50, () => {}), /영상과 음성/);
  await assert.rejects(prepareMissionVideo(file, () => {}), /영상과 음성/);
});

test('전신 답변은 1분 뒤도 유지하고 50MB를 넘기면 재압축한다', async t => {
  const rounds=fixture(t,[52428801,12000000],{duration:145});
  const source=new File(['개인 영상'],'답변.mov',{type:'video/quicktime'});
  Object.defineProperty(source,'size',{value:103000000});
  const result=await prepareMissionVideo(source,()=>{});
  assert.equal(result.name,'answer.mp4');
  assert.equal(result.size,12000000);
  assert.equal(rounds.length,2);
  assert.equal(rounds[0].video.width,720);
  assert.ok(rounds.every(o=>o.audio.codec==='aac' && o.video.codec==='avc' && !o.trim));
});

test('원더몬크 영상 심사의 기존 길이 제한을 유지한다', async t => {
  const rounds = fixture(t, [], {duration: 130});
  await assert.rejects(prepareInterviewFile(file, 120, 50, () => {}), /영상 길이 제한/);
  assert.equal(rounds.length, 0);
});

test('용량 거절 시 형식 표시가 빠진 영상도 압축하고 문서는 그대로 다시 올린다', async t => {
  const rounds = fixture(t, [1000]);
  const clip = new File([new Uint8Array(4000)], '연습.MOV', {type:'application/octet-stream'});
  const pdf = new File(['자료'], '안내.pdf', {type:'application/pdf'});
  let sent = 0;
  await upload([pdf,clip], async ([doc,video]) => {
    assert.equal(doc, pdf);
    if (++sent === 1) {
      assert.equal(video, clip);
      throw {code:'size'};
    }
    assert.equal(video.size, 1000);
    assert.equal(video.type, 'video/mp4');
  });
  assert.equal(sent, 2);
  assert.equal(rounds.length, 1);
});

test('용량 초과는 한 번만 재시도하고 통신 오류나 녹음 파일은 자동 재전송하지 않는다', async t => {
  fixture(t, [1000]);
  const clip = new File([new Uint8Array(4000)], '영상.mp4', {type:'video/mp4'});
  const recording = new File(['녹음'], '녹음.webm', {type:'audio/webm'});
  for (const [item,code,expected] of [[clip,'size',2],[clip,'network',1],[recording,'size',1]]) {
    let sent = 0;
    await assert.rejects(upload([item], async () => {sent++;throw {code};}),
      failure => expected === 2 ? /다시 압축/.test(failure.userMessage) : failure.code === code);
    assert.equal(sent, expected);
  }
});
