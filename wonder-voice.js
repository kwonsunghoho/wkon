// 관리자 미리보기만 사용한다. 영상 주소는 재생을 누를 때마다 새로 받는다.
const cohort = {challenge:'voice',round:13};
const courseId='expression-advanced';

// 일반 챌린지와 같은 구간 요청을 사용한다. 등록이 막혀도 기존 재생은 유지한다.
async function prepareRanges(){
  try{
    const sw=navigator.serviceWorker;
    if(!sw || sw.controller || !location.pathname.endsWith('/academy.html'))return;
    await new Promise(resolve=>{
      const finish=()=>{
        clearTimeout(timer);
        sw.removeEventListener('controllerchange',finish);
        resolve();
      };
      const timer=setTimeout(finish,2000);
      sw.addEventListener('controllerchange',finish);
      sw.register('challenge-mission-sw.js',{scope:'academy.html'}).catch(finish);
    });
  }catch{ /* 비공개 모드 등에서 구간 요청을 지원하지 않을 수 있다. */ }
}

function advancedDays(data){
  // 원더몬크 심화 과제와 같은 구간이다. 9일차와 10일차는 하나의 모의촬영 챕터를 공유한다.
  if(!data?.ok || data.course?.id!==courseId)throw Error('missing course');
  const days=[];
  for(const lesson of data.lessons){
    const part=lesson.position;
    if(lesson.published!==true || lesson.course_id!==courseId || ![1,2].includes(part) || !lesson.id || !Array.isArray(lesson.chapters))continue;
    const chapters=lesson.chapters;
    for(let day=part===1?1:6;day<=part*5;day++){
      const index=chapters.findIndex(c=>c.title?.startsWith(day+'일차') ||
        (day>=9 && /^9[^0-9]+10일차/.test(c.title)));
      if(index<0)continue;
      const c=chapters[index];
      days.push({day,week:part,title:c.title,lessonId:lesson.id,provider:'storage',
        start_seconds:c.seconds,end_seconds:chapters[index+1]?.seconds??lesson.duration_seconds});
    }
  }
  return days;
}

async function readDays(kind){
  if(kind==='advanced'){
    const {data,error}=await MONC.sb.functions.invoke('online-course',{body:{action:'admin-load',courseId}});
    if(error)throw error;
    return advancedDays(data);
  }
  // 영합각은 공통 자료 열흘치가 모두 준비되기 전까지 첫 주만 연다.
  const expression=kind==='expression';
  const {data,error}=expression
    ?await MONC.sb.rpc('challenge_curriculum',{p_action:'admin-curriculum',p_data:{challenge:'expression'}})
    :await MONC.sb.rpc('challenge_room',{p_action:'admin-list',p_data:cohort});
  if(error)throw error;
  const missions=expression?data.days:data.missions;
  const lastDay=expression&&data.ready!==true?5:10;
  return missions.filter(m=>Number.isInteger(m.day_no)&&m.day_no>=1&&m.day_no<=lastDay).map(m=>{
    const week=m.day_no<=5?1:2, source=data.week_videos.find(v=>v.week_no===week);
    return {day:m.day_no,week,title:m.title,body:m.body,provider:source?.provider,
      video_id:source?.provider==='youtube'?new URL(source.video_url).searchParams.get('v'):null,
      start_seconds:m.chapter_start_seconds,end_seconds:m.chapter_end_seconds};
  });
}

async function previewURL(kind,item,weekly,retry){
  const requested=Date.now();
  const body=kind==='advanced'?{action:'admin-preview',courseId,lessonId:item.lessonId,kind:'video'}:
    kind==='expression'?{action:'curriculum-preview',challenge:'expression',week_no:item.week}:
    {action:'admin-preview',...cohort,week_no:item.week};
  const {data,error}=await MONC.sb.functions.invoke(kind==='advanced'?'online-course':'challenge-week-video',{body});
  if(error||!data?.ok||!data.url)throw Error('video unavailable');
  // 일차를 바꿀 때도 권한을 매번 확인한다. 같은 원본에 한해 유효한 주소를 유지해
  // 서버가 매번 큰 파일 전체를 다시 준비하지 않도록 한다. 재연결은 새 주소를 쓴다.
  const source=new URL(data.url), previous=weekly.get(item.week);
  const file=source.origin+source.pathname;
  if(!retry && previous?.file===file && requested>=previous.requested && previous.reuseUntil>Date.now())return previous.url;
  // 심화 관리자 주소는 90초만 유효해 처음 30초 동안에만 같은 편의 일차 이동에 쓴다.
  const reuseUntil=kind==='advanced'?requested+30000:Date.parse(data.urlExpiresAt)-120000;
  weekly.set(item.week,{file,url:data.url,requested,reuseUntil});
  return data.url;
}

export function practiceLesson(host, taskId, kind) {
  const name={voice:'보신각',expression:'영합각',advanced:'영합각 심화'}[kind];
  if(!name)throw Error('unknown lesson');
  const ranges=kind==='advanced'?null:prepareRanges();
  const weekly=new Map();
  const key='wonder-'+kind+'-day:'+taskId;
  let day=1, dead=false, chapter, recording=false;
  try { day=Number(sessionStorage.getItem(key))||1; } catch {}
  host.innerHTML='<div class="wv-head"><h2>연습할 일차</h2><select disabled><option>DAY 선택</option></select></div>'+
    '<div class="wv-content"></div><p class="wv-notice" role="status"></p>';
  const select=host.querySelector('select'), body=host.querySelector('.wv-content'), note=host.querySelector('.wv-notice');
  select.setAttribute('aria-label',name+' 영상 일차');
  if(kind==='advanced')host.querySelector('h2').textContent='영합각 심화 영상';
  function fullLabel(item){
    const button=body.querySelector('[data-chapter-full]');
    if(kind==='advanced' && button && button.dataset.mode!=='full'){
      button.textContent=(item.week===1?'상편':'하편')+' 전체 보기';
    }
  }
  function show(){
    if(dead || !chapter)return;
    ChallengeChapter.close();
    select.disabled=recording;
    const item=chapter.find(m=>m.day===day);
    body.replaceChildren();
    if(!item){note.textContent='선택한 일차의 영상이 아직 없어요.';return;}
    const title=document.createElement('h3');
    title.textContent=item.title;
    body.append(title);
    body.insertAdjacentHTML('beforeend',ChallengeChapter.render(item,day));
    if(!body.querySelector('.chapter-player')){
      note.textContent='이 일차의 영상 구간을 확인할 수 없어요.';
      return;
    }
    fullLabel(item);
    if(item.body){
      const more=document.createElement('details'), heading=document.createElement('summary'), text=document.createElement('p');
      heading.textContent=kind==='voice'?'미션과 대본 보기':'미션 보기';
      text.textContent=item.body;
      more.append(heading,text);body.append(more);
    }
    body.querySelector('.chapter-player').inert=recording;
    note.textContent=recording?'녹음 중에는 영상이 멈춰요.':'';
  }
  select.onchange=()=>{
    day=Number(select.value);
    try{sessionStorage.setItem(key,String(day));}catch{}
    show();
  };
  body.onclick=async e=>{
    const btn=e.target.closest('[data-chapter-play],[data-chapter-full]');
    if(!btn||recording||dead)return;
    const current=chapter.find(m=>m.day===day);
    host.closest('#acEditor')?.querySelectorAll('audio,video').forEach(el=>{
      if(!host.contains(el))el.pause();
    });
    const full=btn.hasAttribute('data-chapter-full')?btn.dataset.mode!=='full':btn.dataset.chapterPlay==='full';
    let retry=btn.dataset.resume!==undefined;
    await ChallengeChapter.play(btn.closest('.chapter-player'),current,{
      full,resume:btn.dataset.resume?Number(btn.dataset.resume):undefined,
      loadURL:async()=>{
        const [url]=await Promise.all([previewURL(kind,current,weekly,retry),ranges]);
        retry=true;
        return url;
      }
    });
    if(!dead && current.day===day)fullLabel(current);
  };
  let refreshing=false,timer;
  function stopRefresh(){
    clearInterval(timer);
    window.removeEventListener('focus',refreshDays);
  }
  async function refreshDays(){
    if(dead||refreshing||document.hidden||!host.isConnected)return;
    refreshing=true;
    try{
      const updated=await readDays(kind);
      if(dead||updated.length!==10)return;
      // 작성 중인 글과 재생 중인 영상은 유지하고 선택 목록만 확장한다.
      chapter=updated.sort((a,b)=>a.day-b.day);
      choices();
      stopRefresh();
    }catch{ /* 기존 일차를 유지하고 다음 확인 때 다시 시도한다. */ }
    finally{refreshing=false;}
  }
  function choices(){
    select.replaceChildren(...chapter.map(m=>new Option('DAY '+m.day,String(m.day))));
    select.value=String(day);
  }
  async function load(){
    note.textContent='영상을 불러오고 있어요.';
    try{
      const [,result]=await Promise.all([
        import('./challenge-chapter.js?v=20261226-end'),
        readDays(kind)
      ]);
      if(dead)return;
      if(!result.length)throw Error('missing lessons');
      chapter=result.sort((a,b)=>a.day-b.day);
      if(!chapter.some(m=>m.day===day))day=chapter[0].day;
      choices();
      show();
      if(kind==='expression'&&chapter.length<10){
        window.addEventListener('focus',refreshDays);
        timer=setInterval(refreshDays,60000);
      }
    }catch{
      if(dead)return;
      note.textContent='영상을 불러오지 못했어요. ';
      const retry=document.createElement('button');
      retry.type='button';retry.textContent='다시 시도';retry.onclick=load;
      note.append(retry);
    }
  }
  load();
  return {
    recording(value){recording=value;show();},
    stop(){if(body.querySelector('video,iframe,button[data-chapter-play]:disabled'))show();},
    dispose(){dead=true;weekly.clear();stopRefresh();select.onchange=body.onclick=null;window.ChallengeChapter?.close();}
  };
}
