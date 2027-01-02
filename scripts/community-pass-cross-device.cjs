// 가상 회원과 메모리 DB로 모바일·PC 간 대표 배지 저장/표시를 교차 검증한다.
// --published는 운영 정적 파일만 GET으로 읽는다. 회원·글·배지 관련 요청은 모두 메모리 DB에서 처리한다.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const live=process.argv.includes('--published');
const site=live?'https://monc.ai.kr':'http://localhost';
async function run(){
 const {database}=await import('./community-operator-tests.mjs');
 const {db,ids,member,call,b,op}=await database();
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  for(const name of [
   '20261121100000_community_interview_experiences','20261121134000_community_experience_midyear',
   '20261124153000_community_experience_metrics','20261124160000_community_separate_experiences',
   '20261125093054_community_admin_post_author_names','20261205091803_community_experience_preparation_excerpt',
   '20270102074712_community_interview_pass_badges','20270102080247_community_badge_management',
   '20270102082023_community_final_pass','20270102100219_community_featured_pass',
   '20270102102943_community_pass_priority'
  ])await db.exec(fs.readFileSync('supabase/migrations/'+name+'.sql','utf8').replaceAll('\r',''));
  await member('b','profile-save',{nickname:'하늘여행'});
  const post=(await member('b','post-save',{topic:'free',category:'free',title:'영상면접 준비 방법 공유합니다',body:'녹화한 영상을 보면서 시선부터 확인했어요.'})).id;
  await member('b','comment-save',{post_id:post,body:'궁금한 점은 댓글로 남겨 주세요.'});
  const priority=['최종면접','임원면접','영상면접','토론면접'];
  for(const pass_stage of [...priority].reverse()){
   await op('badge-grant',{profile_id:b.id,airline:'가상항공',pass_stage,year:2027,note:'테스트 승인'});
   assert.deepEqual((await member('b','profile',{})).item.pass_badges,priority.slice(priority.indexOf(pass_stage)));
  }
  let queue=Promise.resolve();
  const issues=[],verified=new Set();
  async function openDevice(width){
   const p=await browser.newPage({viewport:{width,height:860},deviceScaleFactor:2});
   p.setDefaultTimeout(6500);
   p.on('pageerror',e=>issues.push(e.message));
   await p.route('**/*',async r=>{
    const url=new URL(r.request().url()), file=url.pathname.slice(1);
    if(url.origin!==site||r.request().method()!=='GET'||!/^(community\.html|[a-z0-9-]+\.(js|css))$/.test(file)||!fs.existsSync(file))return r.abort();
    if(file.endsWith('.js')&&!file.startsWith('community'))return r.fulfill({body:'',contentType:'text/javascript'});
    if(!live)return r.fulfill({path:path.resolve(file)});
    const response=await r.fetch({maxRedirects:0});
    const text=await response.text();
    if(!response.ok()||text.replaceAll('\r','')!==fs.readFileSync(file,'utf8').replaceAll('\r','')){
      issues.push(file+' 배포본 불일치');return r.abort();
    }
    verified.add(file);
    return r.fulfill({response});
   });
   await p.exposeFunction('fixtureCall',(fn,args)=>{
    const job=queue.then(async()=>{
     if(fn==='community_experience_read')return {data:(await db.query("select public.community_experience_read($1::jsonb) as result",[JSON.stringify(args.p_data||{})])).rows[0].result};
     if(fn==='community_guides')return {data:await call('b',fn,null,args)};
     assert(['community_member','community_read'].includes(fn),fn);
     return {data:await call('b',fn,args.p_action,args.p_data)};
    });
    queue=job.catch(e=>issues.push(e.message));return job;
   });
   await p.addInitScript(id=>{window.MONC={getSession:async()=>({user:{id}}),getMyProfile:async()=>({role:'user'}),requireConsent:async()=>true,sb:{rpc:(fn,args)=>window.fixtureCall(fn,args)}}},ids.b);
   return p;
  }
  const mobile=await openDevice(375),desktop=await openDevice(1280);
  async function goto(p,view){
   await p.goto(site+'/community.html?view='+view+(view==='thread'?'&id='+post:''),{waitUntil:'domcontentloaded'});
   await p.locator('.cm-pass').first().waitFor();
  }
  async function shot(p,label){
   if(process.env.PASS_SHOTS)await p.screenshot({path:path.join(process.env.PASS_SHOTS,label+p.viewportSize().width+'.png')});
  }
  async function choose(p,stage){
   await goto(p,'activity');
   await p.locator('[data-action=featured-pass]').click();
   await p.locator('[name=stage][value="'+stage+'"]').check();
   await shot(p,'choose');
   await p.locator('[data-form=featured-pass] button[type=submit]').click();
   await p.locator('.cm-activity-identity .cm-pass[data-pass="'+stage+'"]').waitFor();
   assert.equal((await member('b','profile',{})).item.pass_badges[0],stage);
   console.log(p.viewportSize().width,stage,'저장 확인');
  }
  async function verify(p,stage){
   for(const [view,n] of [['board',1],['thread',2],['profile',4]]){
    await goto(p,view);
    const list=p.locator('.cm-pass');
    assert.equal(await list.count(),n);
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(view==='profile'){
      assert.deepEqual(await list.allTextContents(),['최종합격','임원면접 합격','영상면접 합격','토론&실무면접 합격']);
      assert(!await p.locator('.cm-pass-more').count());continue;
    }
    assert.deepEqual(await list.allTextContents(),Array(n).fill(stage==='최종면접'?'최종합격':stage==='토론면접'?'토론&실무면접 합격':stage+' 합격'));
    assert.deepEqual(await p.locator('.cm-pass-more').allTextContents(),Array(n).fill('+3'));
    if(view==='thread'){
     await shot(p,stage);
     for(const button of await p.locator('.cm-pass-more').all()){
      await button.click();await p.locator('.cm-all-passes').waitFor();
      assert.equal(await p.locator('.cm-all-passes .cm-pass').count(),4);
      await p.locator('#community-dialog [data-close]').click();
     }
    }
   }
   console.log(p.viewportSize().width,stage,'기존 게시글 목록·본문·댓글·추가 배지·프로필 확인');
  }
  try{
   await verify(mobile,'최종면접');await verify(desktop,'최종면접');
   await choose(mobile,'임원면접');await verify(mobile,'임원면접');await verify(desktop,'임원면접');
   await choose(desktop,'토론면접');await verify(desktop,'토론면접');await verify(mobile,'토론면접');
   assert.deepEqual(issues,[]);
   if(live)console.log('운영 정적 파일 대조',verified.size);
  }catch(e){console.log(issues);throw e}
 }finally{await browser.close();await db.close()}
}
run().catch(e=>{console.error(e.message,e.stack?.slice(0,480));process.exitCode=1});
