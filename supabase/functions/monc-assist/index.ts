import webpush from 'npm:web-push@3.6.7';

const FN_VERSION = '2026-12-18.2';
const base = Deno.env.get('SUPABASE_URL');
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, {status, headers: cors});

async function worker(action: string, data: Record<string, unknown>) {
  if (!base || !service) throw Error('configuration');
  const response = await fetch(base + '/rest/v1/rpc/challenge_push_worker', {
    method: 'POST',
    headers: {apikey: service, Authorization: 'Bearer ' + service, 'Content-Type': 'application/json'},
    body: JSON.stringify({p_action: action, p_data: data}),
  });
  if (!response.ok) throw Error('worker:' + response.status);
  return await response.json();
}

type Vapid = {publicKey: string; privateKey: string};
let keysPending: Promise<Vapid> | undefined;
function keys(): Promise<Vapid> {
  // 처음 한 번만 DB에 생성된다. 동시에 실행돼도 DB가 정한 같은 키 쌍을 쓴다.
  keysPending ??= worker('vapid', webpush.generateVAPIDKeys()).catch(error => {
    keysPending = undefined;
    throw error;
  });
  return keysPending!;
}

function isPushEndpoint(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return false;
    return ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com',
      'web.push.apple.com', 'push.apple.com', 'wns.windows.com', 'notify.windows.com'].some(
        host => url.hostname === host || (host !== 'fcm.googleapis.com' && url.hostname.endsWith('.' + host))
      );
  } catch { return false; }
}

type Delivery = {lease:string; kind:string; endpoint:string;
  keys:{p256dh:string; auth:string}};
async function deliver(item: Delivery, vapid: Vapid) {
  if (!isPushEndpoint(item.endpoint)) return 'failed';
  let request;
  try {
    request = webpush.generateRequestDetails({endpoint:item.endpoint, keys:item.keys}, JSON.stringify({
      kind:item.kind,
    }), {TTL:300, urgency:'normal',
      vapidDetails:{subject:'https://monc.ai.kr', ...vapid}});
  } catch { return 'failed'; }
  try {
    const response = await fetch(request.endpoint, {
      method:'POST', headers:request.headers, body:new Uint8Array(request.body),
      redirect:'error', signal:AbortSignal.timeout(6500),
    });
    await response.body?.cancel();
    if (response.ok) return 'sent';
    if (response.status === 404 || response.status === 410) return 'gone';
    if ([408, 429].includes(response.status) || response.status >= 500 || response.status === 403) return 'retry';
    return 'failed';
  } catch { return 'retry'; }
}


async function rpc(action:string,p:unknown){
 const res=await fetch(base+'/rest/v1/rpc/monc_hub_worker',{method:'POST',
 headers:{apikey:service!,Authorization:'Bearer '+service,'Content-Type':'application/json'},
 body:JSON.stringify({action,p})});
 if(!res.ok)throw Error('denied');
 return res.json();
}
// 몬크 내부 문장 분석. 외부 모델, 학생 식별자, 저장된 첨부를 사용하지 않는다.
function clean(s:string){
 return String(s||'').replace(/[\w.+-]+@[\w.-]+/g,'[이메일]').replace(/https?:\/\/\S+/g,'[링크]')
 .replace(/\d(?:[\d\s()-]{6,})\d/g,'[번호]').replace(/(?:이름은?|성명은?|저는)\s*[가-힣]{2,4}(?=입니다|[ .]|$)/g,'[이름]');
}
function vec(s:string){
 const chars=s.toLowerCase().replace(/[^가-힣a-z0-9]/g,'');
 const v=new Map<string,number>();
 for(let i=1;i<chars.length;i++){const k=chars.slice(i-1,i+1);v.set(k,(v.get(k)||0)+1);}
 return v;
}
function similarity(a:Map<string,number>,b:Map<string,number>){
 let dot=0,x=0,y=0;
 for(const [k,n] of a){dot+=n*(b.get(k)||0);x+=n*n;}
 for(const v of b.values())y+=v*v;
 return dot/Math.max(1,Math.sqrt(x*y));
}
// TextRank로 반복되는 피드백을 대표하는 문장을 찾는다.
function central(lines:string[]){
 const v=lines.map(vec),graph=v.map((a,i)=>v.map((b,j)=>i===j?0:similarity(a,b)));
 const mass=graph.map(row=>row.reduce((a,b)=>a+b,0)||1);
 let score=v.map(()=>1);
 for(let n=0;n<12;n++)score=v.map((_,i)=>.15+.85*graph[i].reduce((a,w,j)=>a+w*score[j]/mass[j],0));
 return lines[score.indexOf(Math.max(...score))]||'';
}
const examples=[
 ['지원동기 기업분석 항공사 선택한 이유 우리 회사 입사 후 목표','항공사에서 주목한 서비스 한 가지와 본인의 경험이 어떻게 연결되는지 한 문장으로 설명해 보세요.'],
 ['협업 소통 팀원 동료 갈등 의견 조율 조직 팀워크','동료와 의견이 달랐던 지점과 조율할 때 직접 건넨 말을 짝지어 보세요.'],
 ['승객 고객 응대 불만 서비스 경청 배려 요청','상대가 원한 것이 무엇인지, 어떻게 확인했는지 순서대로 말해 보세요.'],
 ['비상 안전 위기 원칙 대처 위험 상황','먼저 확인한 위험과 그 판단에 따라 취한 행동을 구분해 말해 보세요.'],
 ['성격 장점 강점 단점 약점 보완 개선','특징을 보여 주는 장면과 이후 달라진 행동을 한 가지씩 연결해 보세요.']
];
export function coach(input:{text:string;task:string;kind:string}){
 const text=clean(input.text).trim(),sentences=text.split(/[.!?。\n]+/).map(s=>s.trim()).filter(Boolean).slice(0,40);
 const quote=central(sentences),subject=vec(input.task+' '+text.slice(0,500));
 const ranked=examples.map(([topic,tip])=>({tip,n:similarity(vec(topic),subject)})).sort((a,b)=>b.n-a.n);
 const point=ranked[0].n>.04?ranked[0].tip:'가장 중요한 행동 한 가지와 그 결과를 첫 두 문장에 담아 보세요.';
 const issue=sentences.some(s=>s.length>85)?'긴 문장이 있어요. 상황 설명 뒤에 한 번 끊고 행동을 따로 말해 보세요.':
 sentences.length<2?'핵심 표현 뒤에 구체적인 상황과 행동을 한 문장 더해 주세요.':/배웠|느꼈|결과|이후|덕분/.test(text)?'결과를 설명할 때 본인의 기여가 드러나는지 확인해 보세요.':'행동 뒤에 어떤 변화가 있었는지 짚어 주세요.';
 const lead=quote?'“'+quote.slice(0,52)+(quote.length>52?'…':'')+'”':'지금 쓴 표현';
 return '강점 · '+lead+'을 중심으로 답변의 핵심을 잡아 볼 수 있어요.\n보완점 · '+issue+'\n다음 연습 · '+point;
}
export function summarize(input:{reviews:{text:string;subject:string}[],activity:Record<string,number>}){
 const lines=input.reviews.flatMap(x=>x.text.split(/\n|(?<=[.!?])\s+/)).map(clean).map(s=>s.trim()).filter(Boolean);
 const a=input.activity,subjects=new Set(input.reviews.map(x=>x.subject));
 const facts=['제출','스터디','답변','경험 소재','첨삭','피드백'].map((label,i)=>{const n=a[['submissions','study','answers','stories','edits','feedback'][i]];return n?label+' '+n+'건':'';}).filter(Boolean);
 const items=[facts.length?'이번 달에는 '+facts.join(', ')+'을 기록했어요.':'이번 달의 활동 기록을 확인해 보세요.'];
 const seen=new Set<string>();
 for(const [label,re] of [['강점',/^(강점|잘한 점)/],['보완점',/^(보완점|개선점)/],['다음 연습',/^(다음|연습)/]] as const){
  const pick=central(lines.filter(x=>re.test(x)).slice(0,64));if(pick){items.push(pick.slice(0,230));seen.add(label);}
 }
 if(!seen.size&&lines.length)items.push((subjects.size>1?'과제별 피드백에서 뽑은 핵심 문장':'다시 볼 피드백')+' · '+central(lines.slice(0,64)).slice(0,260));
 return items.join('\n');
}
type Post={url:string; text:string;day:string};
function day(time:string){
 return new Date(Date.parse(time)+32400000).toISOString().slice(0,10);
}
async function fetchText(url:string){
 const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error('source');
 return res.text();
}
export async function posts(channel:string):Promise<Post[]>{
 if(channel==='youtube'){
  // 공식 @monc_lab 페이지에서 대조한 채널 식별자만 조회한다.
  const id='UCtoSY9HL-EbxilAA_aKNbjA';
  const key=Deno.env.get('MONC_YOUTUBE_KEY');
  if(key){
   const response=await fetch('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=30&playlistId=UU'+id.slice(2),
    {headers:{'X-Goog-Api-Key':key},signal:AbortSignal.timeout(9000),redirect:'error'});
   if(response.ok){
    const list=await response.json();
    return list.items.filter((x:any)=>x.snippet.videoOwnerChannelId===id&&x.contentDetails.videoPublishedAt&&/^[a-zA-Z0-9_-]{11}$/.test(x.contentDetails.videoId))
     .map((x:any)=>({url:'https://www.youtube.com/watch?v='+x.contentDetails.videoId,day:day(x.contentDetails.videoPublishedAt),text:x.snippet.title}));
   }
  }
  const xml=await fetchText('https://www.youtube.com/feeds/videos.xml?channel_id='+id);
  return xml.split('<entry>').slice(1).flatMap(s=>{
   const v=s.match(/<yt:videoId>([\w-]{11})</)?.[1],date=s.match(/<published>([^<]+)</)?.[1];
   return v&&date?[{url:'https://www.youtube.com/watch?v='+v,day:day(date),text:s.match(/<title>([^<]+)</)?.[1]||''}]:[];
  });
 }
 const token=Deno.env.get('MONC_INSTAGRAM_TOKEN');
 if(!token)throw Error('account');
 const res=await fetch('https://graph.instagram.com/me/media?fields=username,caption,permalink,timestamp&limit=50',
 {headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error('account');
 const list=await res.json();
 return list.data.filter((a:Record<string,string>)=>a.username==='monc.point'&&/^https:\/\/www\.instagram\.com\/(?:reel|p)\/[\w-]+\/?$/.test(a.permalink))
 .map((a:Record<string,string>)=>({url:a.permalink,text:a.caption||'',day:day(a.timestamp)}));
}
type Task={id:string;channel:string;keyword:string;cycle_day:string};
export async function checkPosts(tasks:Task[]){
 const sources=new Map<string,Promise<Post[]>>();
 return Promise.all(tasks.map(async x=>{
  try{
   if(!sources.has(x.channel))sources.set(x.channel,posts(x.channel));
   const matches=(await sources.get(x.channel)!).filter(a=>a.day===x.cycle_day&&a.text.toLowerCase().includes(x.keyword.toLowerCase()));
   return {id:x.id,state:matches.length===1?'verified':matches.length?'multiple':'waiting',url:matches.length===1?matches[0].url:null};
  }catch{return {id:x.id,state:x.channel==='instagram'?'account':'unavailable'};}
 }));
}
type Report={id:string;month:number;data:{reviews:{text:string;title:string}[];activity:Record<string,number>;tasks:unknown}};
export async function handler(req:Request){
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return json({},405);
 try{
  const p=await req.json();
  if(p.ticket){
   const batch=await rpc('claim',{ticket:p.ticket});
   const [push,reports,content]=await Promise.all([
    Promise.all(batch.push.map(async (x:Delivery)=>({lease:x.lease,status:await deliver(x,await keys()).catch(()=>'retry')}))),
    Promise.all(batch.reports.map(async (r:Report)=>{
     const {activity,reviews}=r.data;
     const evidence=reviews.slice(0,24).map(x=>({subject:clean(x.title).slice(0,80),text:clean(x.text).slice(0,700)}));
     const summary=summarize({activity,reviews:evidence});
     return {id:r.id,month:r.month,summary};
    })),checkPosts(batch.content)
   ]);
   await rpc('finish',{push,reports,content});return json({ok:true});
  }
  if(p.action==='ready')return json({version:FN_VERSION,analysis:'local',youtube:!!Deno.env.get('MONC_YOUTUBE_KEY'),instagram:!!Deno.env.get('MONC_INSTAGRAM_TOKEN')});
  const authorization=req.headers.get('authorization');
  if(!authorization)return json({},401);
  const auth=await fetch(base+'/auth/v1/user',{headers:{Authorization:authorization,apikey:Deno.env.get('SUPABASE_ANON_KEY')!}});
  if(!auth.ok)return json({},401);
  const {id}=await auth.json();
  if(p.action==='publicKey')return json({key:(await keys()).publicKey});
  if(p.action==='draft'){
   const input=await rpc('draft',{version:p.version,teacher:id});
   return json({text:coach(input)});
  }
  return json({},400);
 }catch(e){return json({error:'처리할 수 없습니다.'},e instanceof Error&&e.message==='denied'?403:503);}
}
if(import.meta.main)Deno.serve(handler);
