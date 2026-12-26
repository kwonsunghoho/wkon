// 브라우저와 합성 영상으로만 압축을 검사한다. 운영 요청은 전부 차단한다.
const {chromium}=require(process.argv[2]||'playwright-core'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'lesson-test-'));
const origin='http://127.0.0.1:5512';
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
 try {
 const page=await browser.newPage({viewport:{width:375,height:812}});
 const dialogs=[];
 page.on('dialog',d=>{dialogs.push(d.message());d.dismiss()});
 page.on('pageerror',e=>console.error(e.message));
 await page.route('**/*',r=>{
  const u=new URL(r.request().url()),f=u.pathname.slice(1);
  if(u.origin!==origin)return r.abort();
  if(f==='admin')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<div id="onlineCourseAdminApp"></div><script src="/scripts/online-course-admin-fixture.js"></script><script src="/lesson-video.js?buffer"></script><script src="/online-course-admin.js"></script>'});
  if(['scripts/online-course-admin-fixture.js','online-course-admin.js'].includes(f)||u.search==='?buffer')return r.fulfill({contentType:'text/javascript; charset=utf-8',path:path.resolve(f)});
  if(!f)return r.fulfill({contentType:'text/html',body:'<script src="/lesson-video.js"></script><input type=file>'});
  if(f==='lesson-video.js')return r.fulfill({contentType:'text/javascript; charset=utf-8',body:fs.readFileSync(f,'utf8').replace('expected > 32 * MiB','expected > 1')});
  if(f==='vendor/wonder-video-codecs.mjs')return r.fulfill({contentType:'text/javascript',path:path.resolve(f)});
  return r.abort();
 });
 await page.goto(origin);
 for(const [codec,ext] of [['libx264','mp4'],['libvpx-vp9','webm'],['libx265','mp4']]){
  const f=path.join(tmp,codec+'.'+ext);
  execFileSync('ffmpeg',['-hide_banner','-v','error','-f','lavfi','-i','testsrc2=size=1440x810:rate=24','-f','lavfi','-i','sine=frequency=432:sample_rate=48000','-t','3','-threads','3','-c:v',codec,...(ext==='webm'?['-deadline','realtime','-cpu-used','6','-c:a','libopus']:['-preset','ultrafast','-c:a','aac']),...(codec==='libx265'?['-tag:v','hvc1','-x265-params','log-level=error:pools=2']:[]),f],{windowsHide:true});
  await page.locator('input').setInputFiles(f);
  const result=await page.evaluate(async()=>{
   const f=document.querySelector('input').files[0],ctrl=new AbortController();
   try {
    const x=await MONCLessonVideo.prepare(f,ctrl.signal,()=>{});
    if(!x)return 'skipped';
    try{
     const v=document.createElement('video');v.muted=true;v.src=URL.createObjectURL(x.file);
     await v.play();v.pause();v.currentTime=2;
     await new Promise((resolve,reject)=>{v.onseeked=resolve;v.onerror=reject;});
     const audio=await new AudioContext().decodeAudioData(await x.file.arrayBuffer());
     if(!audio.getChannelData(0).some(sample=>Math.abs(sample)>.01)) throw Error('무음');
     const d=[v.videoWidth,v.videoHeight,v.duration,x.file.size,f.size];
     URL.revokeObjectURL(v.src);return d;
    }finally{await x.dispose()}
   }catch(e){return e.name+': '+e.message}
  });
  console.log(codec,result);
  if(codec==='libx265'&&typeof result==='string'&&dialogs.length)continue;
  assert.deepEqual(result.slice(0,2),[1280,720]);assert(Math.abs(result[2]-3)<.2);assert(result[3]<result[4]);
 }
 const long=path.join(tmp,'long.mp4');
 execFileSync('ffmpeg',['-hide_banner','-v','error','-f','lavfi','-i','color=s=320x180:r=5','-t','205','-c:v','libx264','-preset','ultrafast',long],{windowsHide:true});
 await page.locator('input').setInputFiles(long);
 const remux=await page.evaluate(async()=>{
  const c=new AbortController(),f=document.querySelector('input').files[0];
  const prepared=await MONCLessonVideo.prepare(f,c.signal,()=>{});
  try{
   const ready=await MONCLessonVideo.prepare(prepared.file,c.signal,()=>{});
   const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('monc-lesson-tmp');
   const names=[];for await(const name of dir.keys())names.push(name);
   return [ready===null,names.length,prepared.file.size>0];
  }finally{await prepared.dispose()}
 });
 assert.deepEqual(remux,[true,1,true]);
 assert.equal(await page.evaluate(async()=>{
  const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('monc-lesson-tmp');
  for await(const name of dir.keys())return name;
  return 'empty';
 }),'empty');
 const aborted=await page.evaluate(async()=>{
  const c=new AbortController();c.abort();
  try{await MONCLessonVideo.prepare(document.querySelector('input').files[0],c.signal,()=>{})}catch(e){return e.name}
 });
 assert.equal(aborted,'AbortError');
 await page.goto(origin+'/admin');
 await page.evaluate(async()=>{
  await MONCOnlineCourseAdmin.mount();
  const Mock=tus.Upload;
  window.uploads=[];
  tus.Upload=class extends Mock{
   start(){
    uploads.push([this.options.metadata.objectName,this.file.size,this.options.headers['x-signature']]);
    if(window.failWeb&&this.options.headers['x-signature']==='web-local')return this.options.onError();
    super.start();
   }
  };
 });
 await page.locator('#oca-video').setInputFiles(path.join(tmp,'libx264.mp4'));
 const submit=()=>page.locator('#oca-lesson-form').evaluate(form=>form.requestSubmit());
 await submit();
 const wait=()=>page.waitForFunction(()=>uploads.length>=2&&document.querySelector('#oca-upload-progress')?.hidden,null,{timeout:12000});
 await wait();
 const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('monc_course_admin_fixture_v1')).lessons[0]);
 const initial=await state(),sent=await page.evaluate(()=>uploads);
 assert.equal(initial.video_path,sent[0][0]);
 assert.equal(sent[1][0],initial.video_path.replace('.mp4','.web-720p.mp4'));
 assert(sent[0][1]>sent[1][1]);assert.equal(sent[1][2],'web-local');
 await page.evaluate(()=>{window.failWeb=true;uploads.length=0});
 await page.locator('#oca-video').setInputFiles(path.join(tmp,'libvpx-vp9.webm'));
 await submit();await wait();assert.deepEqual(await state(),initial);
 console.log('PASS 온라인 강의 실제 변환, 원본 및 재생본 전송, 교체 실패 시 기존 강의 유지');
 }finally{await browser.close();for(const n of fs.readdirSync(tmp))fs.unlinkSync(path.join(tmp,n));fs.rmdirSync(tmp)}
})().catch(e=>{console.error(e);process.exitCode=1});
