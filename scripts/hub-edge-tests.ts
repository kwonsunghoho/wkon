// 실제 발송과 모델 호출 없이 외부 응답과 한국 날짜 경계를 검사한다.
Deno.env.set('SUPABASE_URL','https://example.invalid');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY','test');

Deno.env.set('MONC_INSTAGRAM_TOKEN','test');
const {handler,checkPosts,summarize}=await import('../supabase/functions/monc-assist/index.ts');
const eq=(a:unknown,b:unknown)=>{if(a!==b)throw Error(String(a)+' != '+String(b))};
Deno.test('채널, 요일 및 본문 확인',async()=>{
 globalThis.fetch=async url=>{
  if(String(url).includes('instagram'))return Response.json({data:[{username:'monc.point',caption:'면접 훈련',timestamp:'2027-06-01T15:00:00Z',permalink:'https://www.instagram.com/p/abc/'}]});
  return new Response(String(url).includes('feeds')?'<entry><yt:videoId>01234567890</yt:videoId><title>면접 훈련</title><published>2027-06-01T15:00:00Z</published></entry>':'channel_id=UC1234567890123456789012');
 };
 const job={id:'1',cycle_day:'2027-06-02',keyword:'면접',channel:'youtube'};
 const rows=await checkPosts([job,{...job,channel:'instagram'},{...job,cycle_day:'2027-06-01'}]);
 eq(rows[0].state,'verified');eq(rows[1].state,'verified');eq(rows[2].state,'waiting');
});
Deno.test('인증 검사, 초안, 월간 요약과 알림 주소 차단',async()=>{
 let finish;
 globalThis.fetch=async(url,o)=>{
  eq(String(url).startsWith('https://example.invalid/'),true);
  if(String(url).endsWith('/user'))return Response.json({id:'teacher'});
  const d=JSON.parse(String(o?.body));
  if(d.p_action==='vapid')return Response.json(d.p_data);
  if(d.action==='draft')return Response.json({task:'기초',text:'010-1234-5678'});
  if(d.action==='claim')return Response.json({push:[{lease:'a',kind:'work',endpoint:'https://example.invalid'}],content:[],reports:[{data:{reviews:[],activity:{answers:1}}}]});
  finish=d.p;return Response.json({});
 };
 const ask=(body:unknown,auth=true)=>handler(new Request('https://example.invalid',{method:'POST',body:JSON.stringify(body),headers:auth?{authorization:'Bearer test'}:{}}));
 eq((await ask({action:'draft'},false)).status,401);
 const output=(await (await ask({action:'draft'})).json()).text;
 eq(output.includes('010-1234-5678'),false);eq(output.includes('다음 연습'),true);
 eq((await ask({ticket:'a'})).status,200);
 eq((finish as any).push[0].status,'failed');eq((finish as any).reports[0].summary.includes('답변 1건'),true);
 eq(summarize({reviews:[{subject:'스피치',text:'강점 · 명료합니다.\n보완점 · 첫 문장을 줄여요.'}],activity:{}}).includes('명료합니다'),true);
});
