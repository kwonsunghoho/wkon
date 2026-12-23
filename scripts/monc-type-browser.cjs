// 운영 호출 없이 각 화면의 스타일과 실제 내려받은 글꼴을 확인한다.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.ACADEMY_RUNTIME_MODULES+'/playwright-core');
const base='https://monc.example.invalid';
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:375,height:812},locale:'ko-KR'});
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const fonts=new Set();
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),file=decodeURIComponent(url.pathname.slice(1));
      if(url.origin!==base||file.includes('..')||!file||!fs.existsSync(file)||route.request().method()!=='GET')return route.abort();
      if(file.endsWith('.html'))return route.fulfill({contentType:'text/html',body:fs.readFileSync(file,'utf8')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<meta[^>]*http-equiv=["']refresh["'][^>]*>/gi,'')});
      if(file.endsWith('.woff2'))fonts.add(file);
      if(!/\.(css|woff2|svg|webp|png|jpg)$/.test(file))return route.abort();
      return route.fulfill({path:path.resolve(file)});
    });
    const pages=fs.readdirSync('.').filter(f=>f.endsWith('.html')&&!/^lab-(airline|calendar|question|report|video)\.html$/.test(f));
    for(const file of pages){
      await page.goto(base+'/'+file);
      const missed=await page.evaluate(async()=>{
        const probe=document.createElement('div');
        probe.innerHTML='<button>프리텐다드</button><input><textarea></textarea><select><option>수업</option></select><span id="moncTypeSample">몬크 MONC 123</span>';
        probe.style.cssText='position:fixed;left:0;top:0;pointer-events:none;opacity:.01';
        document.body.append(probe);
        await document.fonts.load('500 16px "MONC Home"','몬크 MONC 123');
        await document.fonts.ready;
        return [...document.querySelectorAll('body, body *')].filter(e=>!getComputedStyle(e).fontFamily.includes('MONC Home')).map(e=>e.tagName).slice(0,5);
      });
      assert.deepEqual(missed,[],file+' 글꼴 불일치 '+missed);
      const {root}=await cdp.send('DOM.getDocument');
      const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#moncTypeSample'});
      const actual=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
      assert(actual.fonts.length&&actual.fonts.every(f=>f.isCustomFont&&/MONC Home|Pretendard/.test(f.familyName)),file+JSON.stringify(actual));
      await page.locator('#moncTypeSample').evaluate(e=>e.parentNode.remove());
      if(process.env.INTRO_OUT && /^(index|challenges)\.html$/.test(file))await page.screenshot({path:path.join(process.env.INTRO_OUT,file.replace('.html','-375.png'))});
    }
    console.log(pages.length,'개 화면 글꼴 확인, 요청한 글꼴',fonts.size,'개');
    assert.deepEqual([...fonts].filter(f=>!f.startsWith('fonts/classroom/home-')),[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
