// 로컬 파일과 가상 회원·신청서만 사용한다.
const {chromium}=require('playwright'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
async function run(){
 const b=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
 try{
  for(const width of [375,768,1280]){
   const page=await b.newPage({viewport:{width,height:900},deviceScaleFactor:2});
   page.setDefaultTimeout(3100);
   const errors=[];
   page.on('pageerror',err=>errors.push(err.message));
   await page.route('**/*',r=>{
     const u=new URL(r.request().url()), file=u.pathname.slice(1);
     if(u.origin!=='http://localhost'||!/^[a-z0-9.-]+\.(html|css|js)$/.test(file)||!fs.existsSync(file))return r.abort();
     if(file==='admin.html')return r.fulfill({contentType:'text/html',body:fs.readFileSync(file,'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')});
     if(file.endsWith('.js')&&!file.startsWith('community'))return r.fulfill({body:'',contentType:'text/javascript'});
     return r.fulfill({path:path.resolve(file)});
   });
   await page.addInitScript(()=>{
    const id='00000000-0000-4000-8000-000000000111',created_at=new Date().toISOString();
    const nickname='하늘여행', pass_badges=['최종면접','임원면접','영상면접','토론면접'];
    const picked=sessionStorage.getItem('featured');
    if(picked)pass_badges.unshift(...pass_badges.splice(pass_badges.indexOf(picked),1));
    const user={id,nickname,created_at,pass_badges,mine:true,skills:[],samples:[],certificates:pass_badges.map(pass_stage=>({pass_stage,airline:'항공사',year:2026}))};
    const comment={...user,status:'published',body:'질문 감사합니다.',parent_id:null};
    const post={...user,title:'영상면접 준비 방법 공유합니다',topic:'free',body:'카메라 위치부터 확인했어요.',comments:[comment]};
    const proof={id,nickname,stage:'최종면접 합격',status:'pending',asset_id:id,asset_state:'ready',created_at,airline:'항공사',recruit_year:2026};
    window.MONC={getSession:async()=>({user:{id}}),requireConsent:async()=>true,requireAdmin:async()=>true,getMyProfile:async()=>({role:'user'}),
     sb:{functions:{invoke:async()=>({data:{ok:true,id,url:'https://example.invalid/test.png',mime:'image/png'}})},rpc:async(fn,{p_action:a,p_data:d})=>{
      if(a==='proof-decide')window.decision=d;
      if(a==='proof-submit')window.application=d;
      if(a==='featured-pass'){
       sessionStorage.setItem('featured',d.stage);
       pass_badges.unshift(...pass_badges.splice(pass_badges.indexOf(d.stage),1));
       return {data:{ok:true,item:user}};
      }
      if(a==='proof-profile')window.created=d;
      if(a==='activity')return {data:{ok:true,proofs:[],applications:[],posts:[],comments:[],studies:[],bookmarks:[]}};
      if(a==='profile'&&location.search.includes('first=1')&&!window.created)return {data:{ok:true,item:null}};
      if(a==='proof-profile')return {data:{ok:true,item:user}};
      if(a==='profiles')return {data:{ok:true,items:[user]}};
      if(a==='badge-holders'||a==='badge-history'){
        window.filter=d;
        return {data:{ok:true,items:[{...proof,airline:'대한항공',profile_id:id,pass_stage:'최종면접',revision:1,action:'badge-grant',verified_at:created_at,occurred:created_at,note:'합격 자료 확인'}]}};
      }
      if(a?.startsWith('badge-'))window[a]=d;
      return {data:{ok:true,items:a==='badge-pending'?[proof]:a==='posts'?[{...post,comments:1}]:[],item:a==='thread'?post:a==='profile'?user:null}};
     }}};
   });
   async function check(n){
    await page.waitForSelector('.cm-pass');
    assert.equal(await page.locator('.cm-pass').count(),n);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth||[...document.querySelectorAll('.cm-pass')].some(b=>b.getBoundingClientRect().right>innerWidth||b.offsetHeight>27)),false);
   }
   try{
    for(const [view,n] of [['board',1],['thread',2],['profile',4]]){
     await page.goto('http://localhost/community.html?view='+view+(view==='thread'?'&id=00000000-0000-4000-8000-000000000111':''));
     await check(n);
     const labels=await page.locator('.cm-pass').allTextContents();
     if(view==='profile'){
     assert.deepEqual(labels.slice(0,4),['최종합격','임원면접 합격','영상면접 합격','토론&실무면접 합격']);
     assert.equal(await page.evaluate(()=>new Set([...document.querySelectorAll('.cm-pass')].map(b=>getComputedStyle(b).color)).size),4);
     }else{
      assert.deepEqual(labels,Array(n).fill('최종합격'));
      const more=page.locator('.cm-pass-more');
      assert.deepEqual(await more.allTextContents(),Array(n).fill('+3'));
      for(const b of await more.all()){
        await b.click();
        assert.equal(await page.locator('.cm-all-passes .cm-pass').count(),4);
        await page.locator('#community-dialog [data-close]').click();
      }
     }
     if(process.env.PASS_SHOTS)await page.screenshot({path:path.join(process.env.PASS_SHOTS,view+width+'.png')});
     if(view==='profile'&&process.env.PASS_SHOTS)await page.locator('.cm-profile-head').screenshot({path:path.join(process.env.PASS_SHOTS,'profile-head'+width+'.png')});
     if(view==='thread'&&process.env.PASS_SHOTS)await page.locator('.cm-thread-author').screenshot({path:path.join(process.env.PASS_SHOTS,'badge'+width+'.png')});
     await page.locator('.cm-pass').first().click();
     await page.getByRole('heading',{name:'최종합격 인증',exact:true}).waitFor();
     await page.locator('.cm-pass-help button').click();
    }
    await page.goto('http://localhost/community.html?view=activity');
    await page.locator('[data-action=featured-pass]').click();
    await page.locator('[value="임원면접"]').check();
    if(process.env.PASS_SHOTS)await page.screenshot({path:path.join(process.env.PASS_SHOTS,'picker'+width+'.png')});
    await page.locator('[data-form=featured-pass] button[type=submit]').click();
    await page.locator('.cm-activity-identity .cm-pass[data-pass=임원면접]').waitFor();
    await page.goto('http://localhost/community.html?view=thread&id=00000000-0000-4000-8000-000000000111');
    await check(2);
    if(process.env.PASS_SHOTS)await page.locator('.cm-thread-author').screenshot({path:path.join(process.env.PASS_SHOTS,'featured-author'+width+'.png')});
    assert.deepEqual(await page.locator('.cm-pass').allTextContents(),['임원면접 합격','임원면접 합격']);
    await page.goto('http://localhost/community.html?view=profile');
    await check(4);
    assert.deepEqual(await page.locator('.cm-pass').allTextContents(),['최종합격','임원면접 합격','영상면접 합격','토론&실무면접 합격']);
    await page.locator('[data-action="proof-create"]').click();
    assert.deepEqual(await page.locator('.cm-proof-types span').allTextContents(),['★ 최종합격','임원면접','영상면접','토론&실무면접','기타 진출']);
    assert.equal(await page.evaluate(()=>MoncPass.selected('토론&실무면접 합격')),'토론면접');
    assert.equal(await page.evaluate(()=>MoncPass.selected('토론면접 합격')),'토론면접');
    await page.locator('[name=proofType][value=other]').check();
    assert(await page.locator('#f-stage').isVisible());
    await page.locator('[name=proofType][value="최종면접 합격"]').check();
    assert(!await page.locator('#f-stage').isVisible());
    await page.goto('http://localhost/community.html?view=board&apply=pass&first=1');
    await page.locator('#f-nickname').fill('가상회원');
    await page.locator('[name=proofType][value="최종면접 합격"]').check();
    await page.locator('#f-airline').fill('대한항공');
    await page.locator('#f-file').setInputFiles({name:'proof.pdf',mimeType:'application/pdf',buffer:Buffer.from('test')});
    await page.locator('[name=file_confirm]').check();
    const shot=async name=>{if(process.env.PASS_SHOTS)await page.screenshot({path:path.join(process.env.PASS_SHOTS,name+width+'.png')})};
    await shot('신청');
    await page.locator('[data-form=proof] button[type=submit]').click();
    await page.waitForFunction(()=>window.application?.stage==='최종면접 합격');
    assert.equal(await page.evaluate(()=>window.created.nickname),'가상회원');
    await page.waitForSelector('.cm-activity-profile');
    await page.goto('http://localhost/admin.html');
    for(const file of ['community-badges.js','community-admin.js'])await page.addScriptTag({url:'/'+file});
    await page.evaluate(()=>{document.body.replaceChildren(document.getElementById('panel-community'),document.getElementById('caDialog'),document.getElementById('caToast'));document.getElementById('panel-community').style.cssText='display:block;padding:18px';document.getElementById('communityAdminApp').hidden=false;return MONCCommunityAdmin.mount('proofs')});
    await page.locator('[data-ca=detail]').first().click();
    assert.equal(await page.locator('#caDialog [name=pass_stage]').inputValue(),'최종면접');
    assert.equal(await page.evaluate(()=>MoncPass.selected('임원면접')),'');
    await page.locator('#caDialog [name=pass_stage]').selectOption('최종면접');
    assert(await page.locator('#caApprove').isDisabled());
    await page.locator('[data-ca=original]').click();
    for(const box of await page.locator('.ca-checks input').all())await box.check();
    await page.locator('#caDialog [name=note]').fill('테스트 원본 확인');
    await page.locator('#caApprove').click();
    assert.equal(await page.evaluate(()=>window.decision.pass_stage),'최종면접');
    const action=a=>page.locator('[data-ca="'+a+'"]').first().click();
    const tab=t=>page.locator('[data-ca="badge-tab"][data-id="'+t+'"]').click();
    const form=page.locator('[data-ca-form=badge-save]');
    const submit=async a=>{
     await form.locator('[name=note]').fill('가상 회원 심사 기록');
     if(a!=='badge-revoke')await form.locator('[type=checkbox]').check();
     await form.locator('button').click();
     await page.waitForFunction(key=>window[key]?.profile_id,a);
     await page.waitForSelector('.cb-panel');
    };
    await action('badge-start');
    await page.locator('[data-ca-form=badge-find] input').fill('하늘');
    await page.locator('[data-ca-form=badge-find] button').click();
    await action('badge-pick');
    await form.locator('[name=airline]').fill('대한항공');
    await form.locator('[name=pass_stage]').selectOption('최종면접');
    await submit('badge-grant');
    await page.locator('.cb-filters [name=airline]').fill('대한항공');
    await page.locator('.cb-filters [name=pass_stage]').selectOption('최종면접');
    await page.locator('.cb-filters button').click();
    await page.waitForFunction(()=>window.filter.airline==='대한항공'&&window.filter.pass_stage==='최종면접');
    await page.locator('#caToast').evaluate(n=>n.hidden=true);await shot('관리');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(await page.locator('.cb-row strong').first().innerText(),'최종합격');
    await action('badge-edit');
    await form.locator('[name=pass_stage]').selectOption('토론면접');
    await submit('badge-edit');
    assert.equal(await page.evaluate(()=>window['badge-edit'].pass_stage),'토론면접');
    await action('badge-revoke');
    await submit('badge-revoke');
    assert.equal(await page.evaluate(()=>window['badge-revoke'].revision),1);
    await tab('history');
    await page.waitForSelector('.cb-panel .op-tag');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log(width,'게시글 목록·상세, 댓글, 프로필, 안내, 신청, 첫 신청, 심사, 직접 부여·변경·회수·이력 통과');
   }catch(e){console.log(errors,page.url(),(await page.locator('body').innerText()).slice(-400));throw e}
   await page.close();
  }
 }finally{await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
