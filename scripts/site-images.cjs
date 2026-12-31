// 공개용 이미지 변환과 배포 전 변경 파일 검사. 원본은 저장소 밖에서 관리한다.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const maxBytes = 350 * 1024;
const maxEdge = 2560;
// 일반 설치본을 먼저 찾고, Codex 작업 환경에서는 번들에 포함된 모듈도 사용한다.
function sharp(input) {
  const bundled = path.join(require('node:os').homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'node');
  const modulePath = require.resolve('sharp', {paths:[__dirname, bundled]});
  return require(modulePath)(input, {failOn:'error'});
}

function git(args) {
  return execFileSync('git', args, {cwd:root, maxBuffer:64 * 1024 * 1024});
}

async function validate(buffer, file) {
  if (buffer.length > maxBytes) throw Error('350KiB 초과. 표시 크기에 맞춰 축소하거나 압축해 주세요.');
  const image = sharp(buffer);
  const meta = await image.metadata();
  const ext = path.extname(file).toLowerCase().slice(1);
  const format = {jpg:'jpeg', avif:'heif'}[ext] || ext;
  if (format !== meta.format) throw Error('확장자와 실제 형식이 다릅니다.');
  if (meta.exif || meta.xmp || meta.iptc) throw Error('공개용 파일에서 촬영 정보와 메타데이터를 제거해 주세요.');
  if (Math.max(meta.width, meta.height) > maxEdge) throw Error('긴 변 2560px 초과. 공개용 크기로 줄여 주세요.');
  await image.stats();
  console.log(file, meta.width + '×' + meta.height, buffer.length + 'B');
}

async function check(base, tip) {
  const entries = git(['diff','--no-renames','--name-only','-z','--diff-filter=AM',base,tip,'--'])
    .toString().split('\0').filter(f => /\.(?:jpe?g|png|webp|avif|gif|bmp|heic|tiff?)$/i.test(f));
  for (const file of entries) {
    try {
      if (/\.(?:bmp|heic|tiff?)$/i.test(file)) throw Error('웹용 이미지로 변환해 주세요.');
      await validate(git(['show', tip + ':' + file]), file);
    } catch (error) {
      console.error(file, error.message);
      process.exitCode = 1;
    }
  }
  console.log('검사한 변경 이미지', entries.length);
}

async function prepare(input, output, width = '1600', quality = '82') {
  if (!input || !output || !/\.webp$/i.test(output) || !Number.isInteger(+width) || +width < 1 ||
      +width > maxEdge || !Number.isInteger(+quality) || +quality < 1 || +quality > 100) {
    throw Error('prepare 원본경로 출력경로.webp [최대너비] [품질]');
  }
  const source = fs.readFileSync(input);
  const image = sharp(source);
  if ((await image.metadata()).pages > 1) throw Error('움직이는 이미지는 별도로 최적화해 주세요.');
  const bytes = await image.autoOrient().resize({width:+width,height:maxEdge,fit:'inside',withoutEnlargement:true})
    .webp({quality:+quality, effort:5, smartSubsample:true}).toBuffer();
  await validate(bytes, output);
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.writeFileSync(output, bytes, {flag:'wx'});
  console.log('원본', source.length + 'B', '→', bytes.length + 'B');
}

async function main([mode, ...args]) {
  if (mode === 'prepare') return prepare(...args);
  if (mode === 'check') return check(args[0] || 'origin/main', args[1] || 'HEAD');
  throw Error('node scripts/site-images.cjs prepare 또는 check 명령을 사용해 주세요.');
}
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = {prepare, validate};
