// 원더몬크 1기에 배정된 보신각 13기 원본을 관리자 권한으로만 미리 본다.
const cohort = {challenge:'voice',round:13};
export function practiceVoice(host, taskId) {
  const key='wonder-voice-day:'+taskId;
  let day=1, dead=false, chapter, recording=false;
  try { day=Number(sessionStorage.getItem(key))||1; } catch {}
  host.innerHTML='<div class="wv-head"><h2>연습할 일차</h2><select aria-label="보신각 영상 일차" disabled><option>DAY 선택</option></select></div>'+
    '<div class="wv-content"></div><p class="wv-notice" role="status"></p>';
  const select=host.querySelector('select'), body=host.querySelector('.wv-content'), note=host.querySelector('.wv-notice');
  function show(){
    window.ChallengeChapter?.close();
    if(dead || !chapter)return;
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
    if(item.body){
      const more=document.createElement('details'), heading=document.createElement('summary'), text=document.createElement('p');
      heading.textContent='미션과 대본 보기';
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
    host.closest('#acEditor').querySelector('audio')?.pause();
    const full=btn.hasAttribute('data-chapter-full')?btn.dataset.mode!=='full':btn.dataset.chapterPlay==='full';
    await ChallengeChapter.play(btn.closest('.chapter-player'),current,{
      full,resume:btn.dataset.resume?Number(btn.dataset.resume):undefined,
      async loadURL(){
        const {data,error}=await MONC.sb.functions.invoke('challenge-week-video',{
          body:{action:'admin-preview',...cohort,week_no:current.week}
        });
        if(error||!data?.ok||!data.url)throw Error('video unavailable');
        return data.url;
      }
    });
  };
  async function load(){
    note.textContent='영상을 불러오고 있어요.';
    try{
      const [,result]=await Promise.all([
        import('./challenge-chapter.js?v=20261128-preview54'),
        MONC.sb.rpc('challenge_room',{p_action:'admin-list',p_data:cohort})
      ]);
      if(dead)return;
      if(result.error)throw result.error;
      const {missions,week_videos:videos}=result.data;
      chapter=missions.filter(m=>Number.isInteger(m.day_no)&&m.day_no>=1&&m.day_no<=10).map(m=>{
        const week=m.day_no<=5?1:2, source=videos.find(v=>v.week_no===week);
        return {day:m.day_no,week,title:m.title,body:m.body,provider:source?.provider,
          video_id:source?.provider==='youtube'?new URL(source.video_url).searchParams.get('v'):null,
          start_seconds:m.chapter_start_seconds,end_seconds:m.chapter_end_seconds};
      }).sort((a,b)=>a.day-b.day);
      if(!chapter.length)throw Error('missing lessons');
      if(!chapter.some(m=>m.day===day))day=chapter[0].day;
      select.replaceChildren(...chapter.map(m=>new Option('DAY '+m.day,String(m.day))));
      select.value=String(day);
      show();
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
    dispose(){dead=true;window.ChallengeChapter?.close();}
  };
}
