import { h, when } from './wonder-common.js?v=20261204-video-storage';
const stages={file:'파일 선택',prepare:'업로드 준비',upload:'파일 전송',finish:'파일 확인',draft:'임시 저장',submit:'최종 제출'};
const reasons={offline:'인터넷 연결 끊김',network:'통신 중단',timeout:'응답 시간 초과',session:'로그인 만료',permission:'권한 또는 제출 기간 확인',format:'파일 형식 불일치',size:'파일 용량 초과',empty:'내용 또는 파일 없음',conflict:'다른 창에서 변경됨',invalid:'입력 조건 확인',server:'서버 응답 오류',rate:'요청 횟수 초과',unknown:'원인 미확인',interrupted:'화면 이탈로 결과 미확인',storage:'파일 저장소 오류',sdk:'업로드 도구 로딩 실패',incomplete:'업로드 미완료','55P03':'서버 잠금 대기 초과','40P01':'서버 동시 처리 충돌','53100':'서버 저장 공간 부족','53200':'서버 메모리 부족','58030':'서버 입출력 오류',XX000:'서버 내부 오류'};
const labels={ios:'iPhone·iPad',android:'Android',mac:'Mac',windows:'Windows',safari:'Safari',chrome:'Chrome',edge:'Edge',firefox:'Firefox',inapp:'앱 내 브라우저',other:'기타'};
const clock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const stamp=t=>clock.format(new Date(t));
const stage=r=>stages[r.stage]+(r.pct!=null?' '+r.pct+'%':'');
const reason=r=>reasons[r.reason]||reasons.unknown;
const device=r=>r.device?r.device.split('-').map(k=>labels[k]).join(' · '):'기기 미확인';
function groupIssues(rows) {
  const map=new Map();
  for(const r of rows) {
    const key=r.app+'/'+r.target;
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(r);
  }
  return [...map.values()].map(history=>{
    const r=history[0];
    const late=r.submitted&&r.due&&Date.parse(r.submitted)>Date.parse(r.due);
    const status=r.excused?'예외 인정':!r.submitted?'미제출':late?'지각 제출':'제출 완료';
    return {r,history,status,review:!r.excused&&(!r.submitted||late)};
  }).sort((a,b)=>Number(b.review)-Number(a.review));
}
function card({r,history,status,review}) {
  const kind={weekly:'주간',daily:'데일리',challenge:'연동 챌린지'}[r.source];
  const hint=r.excused?'환급 기준에 반영됐습니다.':r.submitted
    ?review?'마감 후 제출됐습니다. 수강 기록에서 확인해 주세요.':'마감 내 제출 기록이 있습니다.'
    :r.source==='weekly'?'학생에게 주간 미션 제출을 안내해 주세요.':'학생에게 최종 제출 여부를 확인해 주세요.';
  return `<article class="wi-card">
    <header><strong>${h(r.student)}</strong><span>${h(r.group)}</span><b class="${review?'pending':'ok'}">${status}</b></header>
    <h3>${kind==='주간'?'':kind+' · '}${h(r.title)}</h3>
    <div class="wi-cause"><strong>${reason(r)}</strong><span>${stage(r)} · ${r.verified?'서버 확인':'기기 보고'}</span>
    <span>${stamp(r.client_at||r.received)} · ${device(r)}</span></div>
    <p>마감 ${r.due?h(when(r.due)):'미정'}${r.submitted?'<br>제출 '+h(when(r.submitted)):''}</p>
    <p>${hint}</p>
    <details><summary>오류 기록 ${history.length}건</summary><ol>${history.map(i=>`<li><strong>${stage(i)} · ${reason(i)}</strong><br>${i.verified?'서버 확인':'기기 보고'} · ${device(i)}${i.client_at?'<br>기기 시도 '+stamp(i.client_at):''}<br>서버 접수 ${stamp(i.received)}</li>`).join('')}</ol></details>
    <a href="wonder-training.html?app=${encodeURIComponent(r.app)}${r.source==='weekly'?'&amp;issueWeek='+encodeURIComponent(r.target):'&amp;issueTask='+encodeURIComponent(r.target)}">수강 기록 열기 <span aria-hidden="true">→</span></a>
  </article>`;
}
export async function issuePanel(host,program) {
  const panel=document.createElement('section');
  panel.className='wm-panel wi';
  panel.innerHTML='<div class="wi-top"><h2>제출 오류 현황</h2><button type="button">새로고침</button></div>'+
    '<p>최근 90일 · 학생별로 같은 과제의 오류를 묶어 표시합니다.</p><div data-issues aria-live="polite"></div>';
  host.replaceChildren(panel);
  const button=panel.querySelector('button'), body=panel.querySelector('[data-issues]');
  let filter='all',query='';
  async function load() {
    button.disabled=true;
    body.textContent='제출 기록을 대조하고 있습니다.';
    try {
      const {data,error}=await MONC.sb.rpc('wonder_submission',{act:'list',p:{program}});
      if(error||!Array.isArray(data))throw error;
      if(!panel.isConnected)return;
      const items=groupIssues(data);
      const count=items.filter(item=>item.review).length;
      body.innerHTML='<div class="wi-tabs">'+[['all','전체',items.length],['review','확인 필요',count],['done','인정 완료',items.length-count]].map(([k,l,n])=>
        '<button type="button" data-filter="'+k+'">'+l+' <b>'+n+'</b></button>').join('')+
        '</div><input type="search" aria-label="학생 이름, 반, 과제 검색" placeholder="학생 이름, 반, 과제 검색"><div class="wi-list"></div>';
      const input=body.querySelector('input'), list=body.querySelector('.wi-list');
      const tabs=[...body.querySelectorAll('button')];
      function render() {
        const rows=items.filter(({r,review})=>(filter==='all'||(filter==='review')===review)&&
          [r.student,r.group,r.title].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
        tabs.forEach(t=>t.setAttribute('aria-pressed',String(t.dataset.filter===filter)));
        list.innerHTML=rows.length?rows.map(card).join(''):'<p>'+(items.length?'조건에 맞는 오류가 없습니다.':'최근 90일간 접수된 제출 오류가 없습니다.')+'</p>';
      }
      tabs.forEach(t=>t.onclick=()=>{filter=t.dataset.filter;render();});
      input.value=query;
      input.oninput=()=>{query=input.value;render();};
      render();
    } catch {
      body.textContent='오류 기록을 불러오지 못했습니다. 연결과 담당 권한을 확인한 뒤 새로고침해 주세요.';
    } finally { button.disabled=false; }
  }
  button.onclick=load;
  await load();
}
