/* 날짜는 한국 시간의 달력 날짜로 다루며 브라우저 시간대에 따라 바뀌지 않는다. */
(function(root){
 'use strict';
 const pad=n=>String(n).padStart(2,'0');
 const parseYmd=s=>new Date(s+'T12:00:00');
 const ymd=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
 const shift=(s,n)=>{const d=parseYmd(s);d.setDate(d.getDate()+n);return ymd(d);};
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date());
 const categories=['상담','수업','행사','외부일정','기타'];
 function scheduleCategory(s){return ['정규반','단기반','원데이','보충','1:1수업'].includes(s)?'수업':categories.includes(s)?s:'기타';}
 function dates(start,end,mode,weekdays=[]){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||ymd(parseYmd(start))!==start)throw Error('날짜를 확인해 주세요.');
  if(mode==='single')return [start];
  if(!end||end<start||ymd(parseYmd(end))!==end)throw Error('종료일을 확인해 주세요.');
  const out=[];let scanned=0;
  for(let d=start;d<=end;d=shift(d,1)){
   if(++scanned>730)throw Error('기간은 2년 이내로 골라 주세요.');
   if(mode==='range'||weekdays.includes(parseYmd(d).getDay()))out.push(d);
  }
  if(!out.length||out.length>400)throw Error('등록 날짜는 1~400개로 골라 주세요.');
  return out;
 }
 // 우주항공청 2026·2027년 월력요항 기준. 대체공휴일은 학원 휴무에 포함하지 않는다.
 const fixed={'01-01':'신정','03-01':'삼일절','05-01':'노동절','05-05':'어린이날','06-06':'현충일','07-17':'제헌절','08-15':'광복절','10-03':'개천절','10-09':'한글날','12-25':'성탄절'};
 const holidays={'2026-05-24':'부처님오신날','2026-06-03':'지방선거','2027-05-13':'부처님오신날'};
 for(const [start,title] of [['2026-02-16','설 연휴'],['2026-09-24','추석 연휴'],['2027-02-06','설 연휴'],['2027-09-14','추석 연휴']])
  for(let n=0;n<3;n++)holidays[shift(start,n)]=title;
 function restDay(d){return holidays[d]||fixed[d.slice(5)]||([0,1].includes(parseYmd(d).getDay())?'정기 휴무':'');}
 root.MONC_OPS_UTIL={restDay,pad,parseYmd,ymd,shift,today,categories,scheduleCategory,dates};
})(globalThis);
