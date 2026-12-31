// 저장소와 설정 저장을 대체해 공개 포스터 두 경로를 외부 호출 없이 검사한다.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const engine = require(process.argv[2] || 'playwright')[process.env.TEST_ENGINE || 'chromium'];

async function test() {
  const uploads = [];
  let saved;
  window.MONC = {sb:{
    storage:{from:bucket => ({
      async upload(key, blob, options) {
        const image = new Image();
        image.src = URL.createObjectURL(blob);
        await image.decode();
        URL.revokeObjectURL(image.src);
        uploads.push({bucket,key,options,size:blob.size,type:blob.type,width:image.width,height:image.height});
        return {};
      },
      getPublicUrl:key => ({data:{publicUrl:'https://monc.test/' + key}})
    })},
    async rpc(name, args) {
      if (name !== 'wonder_api' || args.p_action !== 'settings') throw Error('예상하지 않은 저장 요청');
      saved = args.p.policy.poster;
      return {data:{}};
    }
  }};
  const {uploadPoster} = await import('/home-banners-data.js');
  const {settings} = await import('/wonder-settings.js');
  const {preparePoster} = await import('/poster-image.js');
  const canvas = document.createElement('canvas');
  canvas.width = 2800;
  canvas.height = 1400;
  const ctx = canvas.getContext('2d');
  for (let x = 0; x < canvas.width; x++) {
    ctx.fillStyle = 'hsl(' + x / 5 + ',60%,45%)';
    ctx.fillRect(x, 0, 1, canvas.height);
  }
  const photo = async type => new File([await new Promise(resolve => canvas.toBlob(resolve,type,.97))], 'test', {type});
  const file = await photo('image/jpeg');
  const banner = await uploadPoster(file);
  settings(document.getElementById('host'), {program:{id:'test',slug:'demo',name:'테스트',phase:'draft',
    revision:1,policy:{methods:[],report_deadlines:[]}},courses:[],allcare_available:false}, async () => {});
  const selection = new DataTransfer();
  selection.items.add(file);
  document.getElementById('posterFile').files = selection.files;
  await document.getElementById('config').onsubmit(new Event('submit'));
  if (!saved) throw Error(document.getElementById('notice').textContent || '포스터 저장 실패');
  let rejected = 0;
  for (const bytes of ['', 'invalid', new Uint8Array([255,216,255]), new Uint8Array(8*1024*1024+1)]) {
    try { await uploadPoster(new File([bytes],'bad.jpg',{type:'image/jpeg'})); }
    catch { rejected++; }
  }
  const original = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function(cb, type, quality) {
    original.call(this, cb, type === 'image/webp' ? 'image/png' : type, quality);
  };
  const fallback = await preparePoster(file);
  ctx.clearRect(0,0,200,200);
  const transparent = await preparePoster(await photo('image/png'));
  const image = new Image();
  image.src = URL.createObjectURL(transparent.blob);
  await image.decode();
  ctx.drawImage(image,0,0);
  URL.revokeObjectURL(image.src);
  return {uploads, saved, banner, rejected, before:file.size, fallback:fallback.ext,
    transparent:transparent.ext, alpha:ctx.getImageData(20,20,1,1).data[3]};
}

(async () => {
  const browser = await engine.launch({executablePath:process.argv[3] || undefined});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.protocol === 'blob:') return route.continue();
      if (url.origin !== 'https://monc.test' || route.request().method() !== 'GET') return route.abort();
      if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:'<div id="notice"></div><main id="host"></main>'});
      if (!/^\/[a-z-]+\.js$/.test(url.pathname)) return route.abort();
      return route.fulfill({path:path.join(__dirname,'..',url.pathname)});
    });
    await page.goto('https://monc.test/');
    const data = await page.evaluate(test);
    assert.equal(data.uploads.length,2);
    assert.equal(data.rejected,4);
    assert.equal(data.banner,'https://monc.test/' + data.uploads[0].key);
    assert.equal(data.saved,'https://monc.test/' + data.uploads[1].key);
    assert.match(data.uploads[0].key,/^home-banners\//);
    assert.match(data.uploads[1].key,/^wonder\/test\//);
    for (const photo of data.uploads) {
      assert.equal(photo.bucket,'lecture-images');
      assert.equal(photo.type,photo.options.contentType);
      assert(photo.key.endsWith(photo.type === 'image/webp' ? '.webp' : '.jpg'));
      assert(photo.size < data.before && photo.size <= 350*1024);
      assert.equal(photo.width,1920);
      assert.equal(photo.height,960);
    }
    assert.equal(data.fallback,'jpg');
    assert.equal(data.transparent,'png');
    assert.equal(data.alpha,0);
    console.log('메인 배너·모집 포스터·잘못된 파일·투명도 통과',data.before,'→',data.uploads[0].size);
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;});
