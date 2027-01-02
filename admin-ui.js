/* 운영 홈과 관리자 내비게이션. 모든 탭 이동은 편집 이탈 확인을 거친다. */
(() => {
'use strict';
const icons={
plane:'M10 8 3 12v2l7-2v5l-2 2v2l4-1 4 1v-2l-2-2v-5l7 2v-2l-7-4V4a2 2 0 0 0-4 0z',
folder:'M3 6q0-2 2-2h5l2 3h8q1 0 1 2v10q0 1-1 1H4q-1 0-1-1z M3 10h18',
screen:'M3 4h18v13H3z M12 17v4M8 21h8M10 8l4 2.5-4 2.5z',
layout:'M3 4h18v16H3z M3 9h18M9 9v11',
approve:'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20q0-6 7-6l2 .3M15 17l2 2 5-6',


home:'M3 10 12 3l9 7v10H15v-6H9v6H3z',
inbox:'M3 14 6 4h12l3 10v6H3z M3 14h5l1 3h6l1-3h5',
file:'M6 4h12a2 2 0 0 1 2 2v15H4V6a2 2 0 0 1 2-2 M9 2h6v4H9zM8 11h8M8 15h5',
users:'M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-1a6 5 0 0 1 6-5h4a6 5 0 0 1 6 5v1 M18 5q5 3 0 6M20 15q3 2 2 5',
chat:'M3 6q0-2 2-2h14q2 0 2 2v10q0 2-2 2h-9l-6 4v-4q-1 0-1-2z M7 9h10M7 13h6',
book:'M3 4h4q5 0 5 3 0-3 5-3h4v15h-4q-4 0-5 2-1-2-5-2H3zM12 7v14',
grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
cal:'M3 6q0-1 1-1h16q1 0 1 1v15H3z M3 10h18M8 3v4M16 3v4',
more:'M3 6h18M3 12h18M3 18h18M7 4v4M17 10v4M9 16v4',
search:'M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 1 0 15 0M16 16l5 5',x:'M5 5l14 14M5 19 19 5',next:'M9 5l7 7-7 7',
wallet:'M4 6l13-3v4M5 7h16v13H5q-2 0-2-2V8q0-2 2-2M21 12h-6v4h6',
bell:'M5 11a7 7 0 0 1 14 0v3l2 4H3l2-4zM10 21h4M12 2v2',
video:'M3 5h13v14H3zM16 10l5-3v10l-5-3z',
upload:'M3 16v5h18v-5M12 16V3M6 9l6-6 6 6',

};
const el=s=>document.querySelector(s),icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[k]+'"/></svg>';


const desk = document.currentScript.dataset.adminSection;
const groups = [
 ['운영 홈','home',[['today','운영 홈']]],
 ['원더몬크','plane',[['wonder','원더몬크']]],
 ['커뮤니티','chat',[['community','커뮤니티 관리']]],
 ['자료실','folder',[['labfiles','연구실 자료'],['reccal','채용·전형 관리']]],
 ['신청·결제','inbox',[['apps','신청자 현황','결제 환불 입금 확인'],['creditpay','크레딧 충전']]],
 ['회원 관리','users',[['members','회원 목록'],['credits','회원별 크레딧','지급 회수 잔액 원장']]],
 ['챌린지 · 강의','screen',[['rounds','챌린지'],['waitlist','오픈 알림','챌린지 모집 알림 신청자 대기 명단'],['onlinecourses','온라인 강의'],['lectures','특강']]],
 ['홈 편집','layout',[['homebanners','메인 배너 관리'],['homevideos','홈 유튜브'],['reviews','수강 후기 관리']]],
 ['학원 일정','cal',[['ops','학원 일정']]],
 ['설정','more',[['creditsettings','크레딧 설정','무료 제공량 단가 상품']]],
 ['학습 도구','book',[['questions','소재 문제','소재 발굴 공통 문항'],['terms','첨삭 표현 사전','감점 사전']]]
];
const lessons = [
 ['wonder-desk.html?tab=class-list','반별 명단','수강생·담당 선생님·반 설정'],
 ['wonder-desk.html?tab=class-training','출석 체크','반별 수업과 출석'],
 ['wonder-desk.html?tab=students','교육·환급','학생별 진행 상황']
];
const wonderSections = [
 ['lessons','수업·학생 관리','book',lessons],
 ['mission','미션','cal',[
  ['wonder-desk.html?tab=week-plan','미션 관리','주차별 편성·반 복사·마감 수정'],
  ['wonder-desk.html?tab=missions','미션 현황','제출과 피드백 확인'],
  ['wonder-training.html?practice=1','미션 테스트','학생처럼 과제 제출·관리자끼리 피드백'],
  ['wonder-desk.html?tab=issues','제출 오류 현황','데일리 과제와 주간 미션 오류·제출 확인']
 ]],
 ['material','소재','folder',[
  ['sojae.html?category=wonder&view=questions','소재 문제 관리','원더몬크 전용 문항'],
  ['sojae.html?category=wonder&view=staff','소재 피드백','학생별 소재 확인']
 ]],
 ['recruit','지난 모집','folder',[
  ['wonder-desk.html?tab=roster','지원서·심사','접수, 영상면접, 대면면접과 선발 결과'],
  ['wonder-desk.html?tab=registration','등록·반 배정','최초 배정과 수강료 확인'],
  ['wonder-desk.html?tab=settings','모집 설정','기수별 공고와 접수 일정']
 ]]
];
const ops = [['operations.html','수업·업무 열기','오늘 · 상담 관리 · 직원 업무 · 반 관리 · 매출 관리'],['talent-admin.html','인재 채용','채용 지원서 확인']];
const extra = [['members/enrolled','재학생 통합 관리','재학생 관리','반 미배정 수강 종료 8주 수료'],['members/students','재학생 승인','재학생 관리'],['community/studies','스터디·활동','커뮤니티','지원자 참여자 관리'],['community/proofs','합격 인증 관리','커뮤니티 · 회원·인증'],['community/profiles','몬크 실력검증','커뮤니티 · 회원·인증'],['reviews/pending','후기 승인 대기','홈 편집'],['community/history','처리 이력','커뮤니티'],
 ['labfiles/form','자료 등록','자료실'],['labfiles/log','열람 기록','자료실'],['rounds/upload','영상 업로드','챌린지']];
const arr='<span class="arr">'+icon('next')+'</span>';
const brand='<a class="brand" href="index.html" aria-label="몬크 홈으로"><img src="images/MONC_Logo_Full_Package/assets/web/monc-logo-transparent-640.webp" alt="MONC" width="88" height="29"><span>관리자</span></a>';
const go=(to,body,cls='')=>{
 const [tab,focus]=to.split('/');
 const attrs=tab.includes('.html')?'href="'+to+'"':'href="'+(desk?'admin.html':'')+'?tab='+tab+(focus?'&amp;focus='+(focus==='upload'?'challenge-upload':focus):'')+'" data-route="'+to+'"';
 return '<a class="'+cls+'" '+attrs+'>'+body+'</a>';
};
const head=(name,right='')=>'<div class="head"><h1>'+name+'</h1>'+right+'</div>';
const sub=name=>'<div class="subhead"><h2>'+name+'</h2></div>';
const nav=(a,b,short=false)=>groups.slice(a,b).map(([name,key,items])=>go(items[0][0],icon(key)+(short&&key==='home'?'홈':name))).join('');
// 관리자 작업 순서. 목록과 설명은 관리자 페이지에서만 사용하는 고정 문구다.
const manuals=[
 ["스터디 지원자 승인","커뮤니티 › 콘텐츠 › 스터디·활동","community/studies","스터디 목록 열기",["모집글 제목이나 모집자 닉네임으로 찾아 ‘관리’를 누르세요.","‘지원자·참여자 관리’에서 지원자의 프로필과 모집 조건을 대조하세요.","참여를 승인한 뒤 참여자 명단에 들어갔는지 확인하세요."],"모집글을 숨기면 대기 중인 지원이 종료됩니다. 다시 공개해도 복구되지 않습니다."],
 ["합격 인증 관리","커뮤니티 › 회원·인증 › 합격 인증 관리","community/proofs","인증 대기 목록 열기",["대기 항목에서 ‘서류 심사’를 누르고 ‘인증 원본 열기’를 선택하세요.","회원 이름, 항공사·연도·전형, 합격 또는 진출 사실을 원본과 대조하세요.","세 항목이 맞으면 모두 체크하고 처리 사유를 적어 승인하세요. 반려할 때는 회원이 보완할 점을 사유에 적으세요."],"합격 전형을 확인하고 승인하세요. 배지 보유자에서 전형과 항공사를 검색하고 직접 부여·변경·회수할 수 있습니다."],
 ["몬크 실력검증 등록","커뮤니티 › 회원·인증 › 몬크 실력검증","community/profiles","회원 검색 열기",["이름이나 닉네임으로 회원을 찾아 ‘관리’를 누르세요.","‘실력검증 등록·수정’에서 수업 평가 또는 레벨테스트를 고르고 평가일을 입력하세요.","평가한 레벨과 확인한 항목을 선택하고 근거를 적은 뒤 ‘평가 결과 저장’을 누르세요."],"수강만으로 자동 부여되지 않습니다. 이 화면에서 기존 인증과 커뮤니티 이용 제한 상태도 확인할 수 있습니다."],
 ["회원이 쓴 후기 승인","홈 편집 › 수강 후기 관리 › 승인 대기","reviews/pending","승인 대기 열기",["‘승인 대기’에서 회원이 올린 후기의 내용과 공개할 닉네임을 확인하세요.","공개해도 되는 후기만 ‘승인’을 누르세요. 승인한 글은 ‘회원 제출’에서 다시 찾을 수 있습니다.","홈에는 공개된 수업 후기 중 최신 5편까지 표시됩니다. 챌린지와 상담 후기는 각 후기 목록에서 확인하세요."],"사진에 실명이나 전화번호가 남아 있으면 공개하기 전에 가리세요."],
 ["하루 운영 실적 보기","운영 홈 › 운영 현황","today/day","1일 현황 열기",["‘1일’을 선택하면 한국 시간으로 오늘 0시부터 조회한 시각까지의 합계가 나옵니다.","화살표로 전날이나 다음 날을 보세요. 날짜를 누르면 최근 90일 중 하루를 고를 수 있습니다.","‘7일’과 ‘30일’은 오늘을 포함한 기간입니다. 원하는 지표를 누르면 일별 추이를 볼 수 있습니다."],"‘커뮤니티 관리’는 운영자가 처리한 건수입니다. 회원들이 쓴 글 수나 방문자 수와는 다릅니다."],
 ["신고 확인과 처리 이력","커뮤니티 › 운영 › 신고·이용 제한","community/reports","신고 목록 열기",["대기 중인 신고에서 ‘관리’를 눌러 사유와 대상 글을 확인하세요.","조치가 필요하면 ‘콘텐츠 숨김·신고 처리’를, 사유가 충분하지 않으면 ‘조치 없이 신고 종결’을 선택하세요.","처리 사유를 기록하고 ‘운영 › 처리 이력’에서 결과를 확인하세요."]],
 ["재학생 수업 권한 승인","재학생 관리 › 재학생 통합 관리 › 승인 대기","members/students","재학생 명단 열기",["재학생 명단 위쪽의 신청 대기 목록에서 수강생을 확인하세요.","실제 수강 기간에 맞춰 종료일을 정하고 승인하세요.","명단에 반영된 상태와 종료일을 확인하세요."],"합격 인증 관리과 별개인 수업 접근 권한입니다."],
 ["신청자와 입금 상태 확인","신청·결제 › 신청자 현황","apps","신청자 현황 열기",["상품 종류와 신청 기간을 선택하세요. 필요하면 이름이나 상품명으로 검색하세요.","계좌이체 확인이 필요한 경우 ‘미입금만 보기’를 선택하세요.","실제 입금 내역에서 금액과 입금자를 대조한 뒤 처리하세요."],"온라인 강의 결제 대기는 계좌이체 미입금 건수에 포함되지 않습니다."],
 ["오픈 알림 연락 대상 확인","챌린지 · 강의 › 오픈 알림","waitlist/waiting","연락 전 목록 열기",["챌린지를 고르고 ‘연락 완료 숨기기’를 켜세요.","기존 상담 기록을 먼저 확인해 중복 연락을 피하세요.","연락을 마친 회원만 완료로 표시하고 목록을 다시 확인하세요."],"‘연락 전’은 관리자 화면에 기록된 상태입니다."],
 ["크레딧 충전·지급·설정 구분","회원 관리 › 회원별 크레딧","credits","회원별 크레딧 열기",["구매 내역과 결제번호는 ‘신청·결제 › 크레딧 충전’에서 확인하세요.","개별 잔액이나 지급·회수 내역은 ‘회원 관리 › 회원별 크레딧’에서 이름이나 이메일로 찾으세요.","하루 무료분, 사용 단가, 충전 상품은 ‘설정 › 크레딧 설정’에서 변경합니다."],"상품 가격과 사용 단가는 여러 회원에게 영향을 줍니다. 개별 보상은 회원별 크레딧에서 처리하세요."],
 ["홈 모집 포스터 바꾸기","홈 편집 › 메인 배너 관리","homebanners","배너 관리 열기",["‘배너 추가’ 또는 기존 배너의 ‘편집’을 누르세요.","제목, 포스터, 연결 링크를 확인하고 위아래 버튼으로 순서를 맞추세요.","‘홈에 저장’을 누르고 공개 홈에서 제목과 이동 경로를 확인하세요."],"모집이 끝나도 표시됩니다. 내리려면 ‘홈에서 내리기’를 누른 후 저장하세요."],
 ["항공사 자료 등록","자료실 › 자료 등록","labfiles/form","자료 등록 열기",["서가와 항공사를 고르고 제목과 설명을 입력하세요.","파일과 열람 방식, 가격, 비밀번호 설정을 확인하세요.","‘자료 올리기’를 누른 뒤 등록 목록에서 제목과 열람 조건을 확인하세요."],"관리자는 유료 자료도 바로 열 수 있으므로 회원의 구매 여부는 결제 내역에서 확인하세요."],
 ["원더몬크 출석과 미션 확인","원더몬크 › 수업·학생 관리 / 미션","wonder","원더몬크 열기",["‘수업·학생 관리 › 출석 체크’에서 해당 기수와 반을 확인하세요.","과제 제출과 피드백은 ‘미션 › 미션 현황’에서 확인하세요.","일정이나 마감을 조정할 때만 ‘미션 관리’를 여세요."]],
 ["챌린지 영상 올리기","운영 홈 › 빠른 작업 › 영상 업로드","rounds/upload","영상 업로드 열기",["‘영상 업로드’에서 대상 챌린지와 기수를 먼저 확인하세요.","해당 주차와 원본 영상 파일을 선택해 업로드하세요.","완료 후 미리보기에서 선택한 주차의 영상이 맞는지 확인하세요."]],
 ["재학생 과제 피드백","수업·과제","academy-desk.html","수업·과제 열기",["학생과 수업을 선택한 뒤 최신 ‘제출’을 확인하세요.","‘피드백’에 구체적인 개선점과 다음 연습 방법을 적으세요.","저장한 뒤 같은 제출 건에 내용이 남아 있는지 확인하세요."]],
 ["직원 일정과 채용 지원서 찾기","수업·업무","ops","수업·업무 열기",["직원 일정과 업무를 확인할 때는 ‘수업·업무 열기’를 여세요.","채용 지원서를 확인할 때는 ‘인재 채용’을 여세요."]]
];
const guideButton='<button type="button" class="ops-guide-btn" aria-haspopup="dialog">'+icon('book')+'사용법</button>';
function openGuide(){
 popup.innerHTML='<div class="titlebtn"><h2 id="opsSearchTitle">관리자 사용법</h2><button class="close" aria-label="닫기">'+icon('x')+'</button></div>'+
  '<label class="finder">'+icon('search')+'<input type="search" aria-label="사용법 검색" placeholder="스터디, 인증, 후기 등" autocomplete="off"></label>'+
  '<div class="guide-list">'+manuals.map(([title,path,route,label,steps,note])=>
   '<details name="ops-tutorial"><summary><span><b>'+title+'</b><small>'+path+'</small></span>'+arr+'</summary>'+
   '<ol>'+steps.map(step=>'<li>'+step+'</li>').join('')+'</ol>'+(note?'<p>'+note+'</p>':'')+
   go(route,label+icon('next'),'guide-go')+'</details>').join('')+'<p hidden>일치하는 사용법이 없습니다.</p></div>';
 const list=popup.querySelector('.guide-list'), entries=[...list.querySelectorAll('details')];
 const normalize=t=>t.toLowerCase().replace(/[\s·›]/g,'');
 const input=popup.querySelector('input');
 input.oninput=()=>{
  const query=normalize(input.value);
  for(const item of entries){
   item.hidden=!normalize(item.textContent).includes(query);
   if(item.hidden)item.open=false;
  }
  list.lastElementChild.hidden=entries.some(item=>!item.hidden);
  list.scrollTop=0;
 };
 list.addEventListener('toggle',e=>{
  if(!e.target.open)return;
  for(const item of entries)if(item!==e.target)item.open=false;
  list.scrollTop+=e.target.getBoundingClientRect().top-list.getBoundingClientRect().top;
 },true);
 popup.querySelector('.close').onclick=()=>popup.close();
 popup.showModal();
}

const searchBtn='<button data-find aria-label="메뉴 찾기">'+icon('search')+'</button>';
let popup,staffLinks=[],schoolVisible=true,scheduleVisible=false;
const menuHTML='<aside>'+brand+'<button data-find class="searchbtn">'+icon('search')+'메뉴 찾기<kbd>/</kbd></button><nav aria-label="관리자 메뉴">'+nav(0,4)+'<div class="hr"></div>'+nav(4,8)+'<div class="hr"></div>'+nav(8,groups.length)+'</nav>'+guideButton+'<div class="end"><small id="snWho"></small><button id="logoutBtn">로그아웃</button></div></aside><header class="phone">'+brand+'<div class="phone-tools">'+guideButton+searchBtn+'</div></header><nav class="dock" aria-label="주요 업무">'+nav(0,4,true)+go('menu',icon('grid')+'전체')+'</nav>';
// 전용 업무 페이지에서 강사와 직원의 기존 권한은 그대로 둔다.
if(desk){
 mountDesk().catch(()=>{}); // 프로필 확인 실패 시에는 본래 업무 화면만 유지한다.
 return;
}
popup=el('#opsSearch');
el('#tabs').innerHTML=menuHTML;
const tiles=(name,a,b)=>sub(name)+'<div class="tiles">'+nav(a,b)+'</div>';
el('#all').innerHTML=head('전체 메뉴')+tiles('주요 업무',0,4)+tiles('회원·콘텐츠',4,8)+tiles('운영 관리',8,groups.length)+'<button id="opsLogout">로그아웃</button>';
const entryLinks=items=>items.map(([url,title,note])=>go(url,'<span><b>'+title+'</b><small>'+note+'</small></span>'+arr,'entry')).join('');
const hub=(name,items)=>head(name)+entryLinks(items);
const wonderRoot=el('#opsWonder');
const lastSection='monc_admin_wonder_section';
let expanded='lessons';
try{expanded=sessionStorage.getItem(lastSection)??expanded}catch{}
if(expanded==='recruit')expanded='lessons';
wonderRoot.innerHTML=head('원더몬크')+wonderSections.map(([id,title,key,items])=>
 '<details class="wonder-group" name="wonder-menu" data-group="'+id+'"'+(expanded===id?' open':'')+'>'+
 '<summary><span class="group-icon">'+icon(key)+'</span>'+title+'<span class="item-count">'+items.length+'</span>'+arr+'</summary>'+
 '<div class="group-list">'+entryLinks(items)+'</div></details>'
).join('');
wonderRoot.addEventListener('toggle',e=>{
 if(!e.target.matches('details.wonder-group'))return;
 const selected=wonderRoot.querySelector('details[open]')?.dataset.group||'';
 try{sessionStorage.setItem(lastSection,selected==='recruit'?'lessons':selected)}catch{}
},true);
function closeRecruitment(){
 const past=wonderRoot.querySelector('[data-group="recruit"]');
 if(past.open){
  past.open=false;
  wonderRoot.querySelector('[data-group="lessons"]').open=true;
 }
}
window.addEventListener('pageshow',closeRecruitment);
el('#opsWork').innerHTML=hub('수업·업무',ops);

// 탭 버튼은 초기화 전에 한 번만 생성한다. 보조 경로와 기존 주소도 같은 권한과 이동 규칙을 쓴다.
const tabButton=([id,label])=>'<button type="button" class="tabbtn'+(id==='today'?' active':'')+'" data-tab="'+id+'">'+label+'</button>';
el('#opsSections').innerHTML=groups.map(([name,,items])=>items[0][0].includes('.html')?'':'<div hidden data-section="'+items[0][0]+'"><h1>'+name+'</h1><nav class="tabs" aria-label="'+name+' 세부 메뉴">'+items.map(tabButton).join('')+'</nav></div>').join('')+
 '<div hidden>'+[['menu','전체'],['feedback','판정 피드백'],['approgram','일문일답']].map(tabButton).join('')+'</div>';
const quick=[['wonder-desk.html?tab=class-list','plane','원더몬크 명단'],['community/studies','chat','스터디 관리'],['labfiles/form','upload','자료 등록'],['rounds/upload','video','영상 업로드']];
el('#opsHome').innerHTML=head('운영 홈','<small><time>'+icon('cal')+'<span id="opsDate"></span></time></small>')+
 '<div class="pair"><section>'+sub('확인할 일<i hidden></i>')+'<div id="opsTasks" aria-live="polite">불러오는 중…</div></section><section>'+sub('빠른 작업')+
 '<div class="quick">'+quick.map(([id,k,name])=>go(id,'<i>'+icon(k)+'</i><b>'+name+'</b>')).join('')+'</div></section></div><section id="trend">운영 현황을 불러오는 중…</section><p id="opsStamp" class="foot"></p>';
function sync(){
 const current=el('#opsSections .active');
 const section=current.closest('[data-section]');
 const key=section?.dataset.section || current.dataset.tab;
 if(key!=='wonder')closeRecruitment();
 document.querySelectorAll('#opsSections [data-section]').forEach(s=>{
   s.hidden=s!==section || (s.querySelectorAll('button').length===1 && key!=='labfiles');
   s.querySelector('nav').hidden=s.querySelectorAll('button').length===1;
 });
 selectMenu(el('#tabs'),key);
 window.StaffNav?.current(key);
}
function selectMenu(root,key){
 root.querySelectorAll('nav a').forEach(a=>{
  const selected=a.closest('.dock')&&!groups.slice(0,4).some(g=>g[2][0][0]===key)?'menu':key;
  if((a.dataset.route||a.getAttribute('href'))===selected)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 });
}
function tasks(rows,failed){
 el('#opsDate').textContent=new Date().toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',weekday:'long'});
 el('#opsHome .subhead i').hidden=!rows.length;
 const list=el('#opsTasks');
 list.innerHTML=rows.map(([id,key,name,hint,n,u])=>go(id,'<i>'+icon(key)+'</i><span><b>'+name+'</b><small>'+hint+'</small></span><strong><em>'+n+'</em>'+u+'</strong>'+arr,'todo')).join('');
 if(failed.length){
  const p=document.createElement('p');
  p.textContent=failed.join(' · ')+' 조회에 실패했습니다.';
  list.append(p);
  const retry=document.createElement('button');
  retry.textContent='다시 불러오기';
  retry.onclick=()=>location.reload();
  list.append(retry);
 }else if(!rows.length)list.textContent='지금 확인할 일이 없습니다.';
}
const metrics=[['materials','자료 이용','건','일반 회원 열람·다운로드','labfiles/log','자료실'],['applications','원더몬크 지원','건','원더몬크 지원서 제출','wonder-desk.html?tab=roster','모집·선발'],['moderation','커뮤니티 관리','건','커뮤니티 운영 조치','community/history','처리 이력'],['signups','신규 가입','명','전체 신규 가입','members','회원 목록']];
let period=30,active=0,dates=[],series=[],loading=false,selectedDay='';
const points=i=>series.slice(-period).map(r=>Number(r[metrics[i][0]]));
const dayIndex=()=>selectedDay?series.findIndex(r=>r.day===selectedDay):series.length-1;
function dayControl(){
 const i=dayIndex(),day=series[i].day,last=series.at(-1).day;
 const caption=(day===last?'오늘 · ':'')+Number(day.slice(5,7))+'월 '+Number(day.slice(8))+'일';
 return '<div class="day-control">'+
  '<button data-step="-1" aria-label="이전 날짜" '+(i===0?'disabled':'')+'>'+icon('next')+'</button>'+
  '<label>'+icon('cal')+'<span aria-live="polite">'+caption+'</span><input type="date" aria-label="조회 날짜" value="'+day+'" min="'+series[0].day+'" max="'+last+'"></label>'+
  '<button data-step="1" aria-label="다음 날짜" '+(day===last?'disabled':'')+'>'+icon('next')+'</button></div>';
}
function selectDay(i,focusSelector){
 if(!series[i])return;
 selectedDay=i===series.length-1?'':series[i].day;
 trends();
 const target=el('#trend '+focusSelector);
 (target?.disabled?el('#trend input'):target)?.focus({preventScroll:true});
}
function openDay(){
 period=1;selectedDay='';
 if(series.length&&el('#trend .sumbox'))trends();
 el('#trend').scrollIntoView({block:'nearest'});
}

async function refresh(){
 if(loading)return;
 loading=true;
 try{
  const {data,error}=await MONC.sb.rpc('admin_activity_series');
  if(error||data?.length!==90||data.some(r=>!/^\d{4}-\d{2}-\d{2}$/.test(r.day)||metrics.some(([k])=>!Number.isSafeInteger(Number(r[k])))))throw Error();
  series=data;
  if(dayIndex()<0)selectedDay='';
  dates=data.map(r=>r.day.slice(5).replace('-','.'));
  trends();
  el('#opsStamp').textContent=new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'})+' 기준 · 한국 시간';
 }catch{
  el('#opsStamp').textContent='';
  el('#trend').innerHTML=sub('운영 현황')+'<p role="alert">집계를 불러오지 못했습니다.</p><button>다시 불러오기</button>';
  el('#trend button').onclick=refresh;
 }finally{loading=false}
}
function trends(){
 const panel=el('#trend');if(!panel||!series.length)return;
 const [,,,name,r,link]=metrics[active];
 const single=period===1;
 const daily=series[dayIndex()];
 const buttons=[1,7,30].map(n=>'<button data-period="'+n+'" class="'+(n===period?'on':'')+'" aria-pressed="'+(n===period)+'">'+n+'일</button>');
 const totals=metrics.map(([id,n,u],i)=>{
  const total=single?Number(daily[id]):points(i).reduce((a,b)=>a+b,0);
  return '<button data-metric="'+i+'" aria-pressed="'+(active===i)+'" class="num '+(active===i?'on':'')+'">'+n+'<strong>'+total+'<small>'+u+'</small></strong></button>';
 });
 panel.innerHTML='<div class="subhead"><h2>운영 현황</h2><div class="period" role="group" aria-label="집계 기간">'+buttons.join('')+'</div></div>'+
  '<div class="chartbox">'+(single?dayControl():'')+'<div class="sumbox">'+totals.join('')+'</div>'+
  '<div class="legend"><span><i></i>'+name+'</span>'+go(r,link+arr)+'</div>'+
  (single?'':'<div class="plot" tabindex="0" role="group" aria-label="'+name+' 일별 집계, 좌우 방향키로 날짜 이동"></div>')+'</div>';
 if(!single)draw();
}

function draw(){
 const box=el('#trend .plot');if(!box?.clientWidth)return;
 const w=box.clientWidth,h=box.clientHeight,l=27,r=w-16,t=9,b=h-27,days=dates.slice(-period),v=points(active),n=v.length,unit=metrics[active][2];
 let max=Math.max(1,...v),step=max<=6?Math.ceil(max/3):max<=12?4:max<=30?10:Math.ceil(max/15)*5;
 const x=i=>l+i*(r-l)/(n-1),y=value=>b-(b-t)*value/(step*3);
 let svg='<svg viewBox="0 0 '+w+' '+h+'" aria-hidden="true"><defs><linearGradient id="adminGradient" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#497ed6" stop-opacity=".2"/><stop offset="1" stop-color="#497ed6" stop-opacity=".01"/></linearGradient></defs>';
 for(let i=0;i<=3;i++)svg+='<path d="M'+l+' '+y(step*i)+'H'+r+'" stroke="#e5eaf1" stroke-width="1"/><text x="0" y="'+(y(i*step)+4)+'">'+step*i+'</text>';
 const count=w<400?4:7;
 for(let j=0;j<count;j++){let i=Math.round(j*(n-1)/(count-1));svg+='<text x="'+x(i)+'" y="'+(h-5)+'" text-anchor="middle">'+days[i]+'</text>'}
 let line='M'+v.map((value,i)=>x(i)+' '+y(value)).join('L');
 svg+='<path d="'+line+'L'+r+' '+b+'H'+l+'Z" fill="url(#adminGradient)"/><path d="'+line+'" stroke="#316ac1" stroke-width="2.3"/><circle cx="'+r+'" cy="'+y(v.at(-1))+'" r="4.2" fill="#316ac1" stroke="white" stroke-width="2"/><g id="picker" visibility="hidden"><path d="M0 '+t+'V'+b+'" stroke="#7494be" stroke-width="1" stroke-dasharray="4 4"/><circle r="4.5" fill="#1b4e98" stroke="#fff" stroke-width="2"/></g></svg><output aria-live="polite"></output>';
 box.innerHTML=svg;
 const note=box.querySelector('output'),pick=box.querySelector('g');let cursor=n-1;
 const focus=i=>{cursor=Math.max(0,Math.min(n-1,i));pick.setAttribute('visibility','visible');pick.setAttribute('transform','translate('+x(cursor)+',0)');pick.querySelector('circle').setAttribute('cy',y(v[cursor]));note.className='show';note.textContent=days[cursor]+' · '+v[cursor]+unit;note.style.left=Math.min(w-note.offsetWidth,Math.max(0,x(cursor)-note.offsetWidth/2))+'px'};
 box.onpointerdown=box.onpointermove=e=>focus(Math.round((e.clientX-box.getBoundingClientRect().left-l)*(n-1)/(r-l)));
 box.onpointerleave=box.onblur=()=>{pick.setAttribute('visibility','hidden');note.className=''};
 box.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();focus(cursor+(e.key==='ArrowRight'?1:-1))}};
}


// 오너는 반별 권한을 관리하고, 담당 선생님은 학생 명단에서 공동 편집을 시작한다.
function bindWonderLog(profile){
 if(profile?.role!=='admin')return;
 let seq=0;
 function display(teacher,owner=false){
  const links=lessons.filter(([path])=>!path.startsWith('wonder-log.html'));
  if(teacher)links.splice(1,0,['wonder-log.html','원더로그','담당 학생 기록 확인·공동 편집']);
  if(owner)links.push(['wonder-log.html?manage=1','원더로그 권한 설정','반별 선생님 권한 부여·회수']);
  if(links.length===lessons.length&&links.every(([path],i)=>path===lessons[i][0]))return;
  lessons.splice(0,lessons.length,...links);
  if(!desk){
   const box=wonderRoot.querySelector('[data-group="lessons"]');
   box.querySelector('.item-count').textContent=lessons.length;
   box.querySelector('.group-list').innerHTML=entryLinks(lessons);
  }
  if(popup?.open)search(popup.querySelector('input').value);
 }
 async function check(){
  const token=++seq;
  const owner=profile.is_owner===true;
  try{
   const {data,error}=await MONC.sb.rpc('wonder_log',{act:'teacher_home',p:{}});
   if(token===seq)display(!error&&data===true,owner);
  }catch{if(token===seq)display(false,owner)}
 }
 function refreshLog(){if(!document.hidden)check()}
 function stop(){
  ++seq;
  display(null);
  document.removeEventListener('visibilitychange',refreshLog);
  window.removeEventListener('pageshow',resume);
 }
 function resume(e){if(e.persisted)refreshLog()}
 MONC.sb.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(session&&session.user.id!==profile.id)){
   window.StaffNav?.clear();stop();
  }
 });
 document.addEventListener('visibilitychange',refreshLog);
 window.addEventListener('pageshow',resume);
 check();
}
function search(input){
 const norm=s=>s.toLowerCase().replace(/[\s·]/g,'');
 const entries=groups.flatMap(([name,,items])=>items.map(([r,label,keywords])=>[r,label,name,keywords||'']))
  .filter(([id])=>id!=='ops'||scheduleVisible);
 const results=[...staffLinks,...entries.filter(([id])=>schoolVisible||id!=="academy-desk.html"),...extra,...wonderSections.flatMap(([,section,,items])=>items.map(([r,label,words])=>[r,label,'원더몬크 · '+section,words])),...ops].filter(([,name,h,k])=>norm(name+h+(k||'')).includes(norm(input)));
 el('#opsSearch .results').innerHTML=results.map(([r,label,name])=>go(r,'<span>'+label+(name===label?'':'<br><small>'+name+'</small>')+'</span>'+arr)).join('')||'<p>검색한 메뉴가 없습니다.</p>';
}
function openSearch(){
 popup.innerHTML='<div class="titlebtn"><h2 id="opsSearchTitle">메뉴 찾기</h2><button class="close" aria-label="닫기">'+icon('x')+'</button></div><label class="finder">'+icon('search')+'<input type="search" aria-label="메뉴 검색" placeholder="크레딧, 배너, 오픈 알림 등"></label><div class="results"></div>';
 popup.querySelector('.close').onclick=()=>popup.close();
 popup.showModal();
 const input=popup.querySelector('input');
 input.oninput=()=>search(input.value);
 search('');input.focus();
}
async function mountDesk(){
 if(window.frameElement?.studentCard)return;
 const profile=await window.MONC.getMyProfile();
 if(profile?.role!=='admin')return;
 const {data:access,error}=await MONC.sb.rpc('operations_api',{p_action:'access',p:{}});
 if(desk==='ops'&&(error||!access?.management))return;
 if(window.self===window.top && location.pathname.endsWith('/academy-desk.html') && location.hash==='#students' && access?.management && !error){
  location.replace('admin.html?tab=members&focus=enrolled');return;
 }
 const css=document.createElement('link');
 css.rel='stylesheet';
 css.href='admin-ui.css?v=20261226-center';
 await new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=reject;document.head.append(css)});
 const root=document.createElement('div');
 root.className='ops';
 root.id='deskNav';
 root.innerHTML=menuHTML+'<dialog class="pop" id="opsSearch" aria-labelledby="opsSearchTitle"></dialog>';
 popup=root.querySelector('dialog');
 root.querySelector('#snWho').textContent=profile.name||profile.email||'관리자';
 root.querySelector('#logoutBtn').onclick=()=>MONC.signOut();
 selectMenu(root,desk);
 document.body.prepend(root);
 document.body.classList.add('admin-desk');
 bindSearch(root);
 bindWonderLog(profile);
 staffHome(profile,access);
 MONC.sb.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(session&&session.user.id!==profile.id)){
   popup.close();
   root.remove();
   document.body.classList.remove('admin-desk');
   css.remove();
  }
 });
}
// 홈페이지 관리자 여부와 별개로 서버가 허용한 학원 기능만 연결한다.

function staffHome(profile,d){
 if(!d||typeof d.plan_class!=='boolean')return;
 const pages={office:[],classes:[],programs:[],members:[],manage:[]};
 const add=(key,label,to,words='')=>{
  const [tab,focus]=to.split('/');
  const url='admin.html?tab='+tab+(focus?'&amp;focus='+(focus==='upload'?'challenge-upload':focus):'');
  pages[key].push([label,url,to,words]);
 };
 const bucket={today:'office',wonder:'programs',rounds:'programs',members:'members',apps:'office'};
 const names={members:'전체 회원',wonder:'원더몬크',apps:'신청 · 결제',rounds:'챌린지',questions:'소재 문제',creditsettings:'크레딧 설정'};
 for(const [label,,items] of groups){
  const id=items[0][0];
  if(id==='ops')continue;
  // 배너와 유튜브는 홈 편집 내부 탭으로 전환한다. 기존 개별 주소도 유지한다.
  if(id==='homebanners'){
   add('manage','홈 편집','homebanners','홈페이지 편집 메인 배너 관리 홈 유튜브 동영상');
   add('manage','수강 후기 관리','reviews');
   continue;
  }
  const key=bucket[id]||'manage';
  add(key,names[id]||label,id==='members'?'members/all':id,[label,items[0][1],items[0][2]].join(' '));
  if(id==='members'){
   add('classes','재학생 통합 관리','members/enrolled','재학생 승인 명단 반 미배정 수강 종료 8주 수료 과제 피드백 로그북');
   add(key,'단기 수강생','members/short');
   add(key,'결제 이력','members/paid');
   add(key,'회원 처리 현황','members/board','업무 보드 기수 미확정 미제출');
   add(key,'무료 이용 설정','members/programs','프로그램 관리 무료 이용 기간 권한 단기');
  }
  if(id==='wonder'){
   for(const [href,title] of lessons.filter(([path])=>path.startsWith('wonder-desk.html')))pages.programs.push(['원더몬크 '+title,href]);
   for(const [href,title] of wonderSections[1][3].slice(0,2))pages.programs.push([title,href]);
  }
  if(id==='apps')add(key,'미입금 확인','apps/unpaid');
  for(const [route,title,words] of items.slice(1))add(key,title,route,words);
 }
 add('programs','영상 업로드','rounds/upload');
 add('manage','스터디 관리','community/studies');
 add('manage','자료 등록','labfiles/form');
 add('manage','후기 승인','reviews/pending');
 pages.office.push(['인재 채용','talent-admin.html']);
 add('manage','관리자 전체 메뉴','menu');
 window.StaffNav?.admin(d,profile,pages,openSearch,openGuide,desk||'today');
 const school=d.plan_class||d.register||d.teacher;
 const links=[];
 if(d.allowed)links.push(d.schedule?['operations.html#calendar','스케줄','cal','팀 달력·내 업무 확인']:['operations.html#today','오늘','cal','내 업무 확인']);
 if((d.intake??d.register)&&d.stage3!==false)links.push(['academy-desk.html#intake','상담·결제','users','상담 관리·등록·예약']);
 if(d.work)links.push(['operations.html#work','직원 업무','cal',d.targets>1?'배정 가능 '+d.targets+'명':'본인 업무 등록']);
 if(school)links.push(['academy-desk.html#term','반 관리','book','학생·과제·로그북']);
 if(d.work)links.push(['operations.html#sales',(d.sales_all??d.management)?'매출 관리':'내 실적','inbox',(d.sales_all??d.management)?'월별 매출·개인 실적':'개인 실적']);
 if(profile.is_owner===true&&d.staff_admin===true)links.push(['operations.html#staff','직원 권한','approve','직급·개별 권한']);
 staffLinks=links.map(([url,label,,desc])=>[url,label,'내 업무',desc]);
 if(d.schedule)staffLinks.push(['operations.html#calendar','스케줄','내 업무','주간표·직원별 일정·빈자리 확인 및 등록']);
 if(d.teacher)staffLinks.push(['academy-desk.html','과제·피드백','내 업무','담당 수업 제출물']);
 if(!d.allowed){
  ops.splice(0,ops.length,...ops.filter(([id])=>id!=='operations.html'));
  document.querySelectorAll('a[href="operations.html"],a[data-route="ops"]').forEach(a=>a.hidden=true);
 }
 scheduleVisible=d.allowed&&d.schedule===true;
 if(d.allowed){
  document.querySelectorAll('a[data-route="ops"]').forEach(a=>{
   if(!scheduleVisible){a.hidden=true;return;}
   a.href='operations.html#calendar';a.removeAttribute('data-route');
   if(desk==='ops')a.setAttribute('aria-current','page');
  });
  const all=el('#all .tiles:last-of-type');
  if(all&&!all.querySelector('[href="talent-admin.html"]'))all.insertAdjacentHTML('beforeend',go('talent-admin.html',icon('users')+'인재 채용'));
 }
 schoolVisible=school;
 if(!school){
  document.querySelectorAll('a[href="academy-desk.html"]').forEach(a=>a.hidden=true);
 }
 const host=el('#opsHome');
 if(!host||!links.length)return;
 const box=document.createElement('section');
 box.className='staff-launch';
 box.innerHTML='<div class="staff-title"><h2></h2><span></span></div><div class="staff-links">'+links.map(([href,label,k,desc])=>go(href,icon(k)+'<span><b>'+label+'</b><small>'+desc+'</small></span>'+arr)).join('')+'</div>';
 box.querySelector('h2').textContent=(profile.name||'직원')+'님의 업무';
 box.querySelector('.staff-title span').textContent=(d.courses||[]).join(' · ');
 host.querySelector('.pair').before(box);
}
function init(profile,access){
 schoolDesk.configure(access);
 staffHome(profile,access);
 sync();
 bindWonderLog(profile);
 bindSearch(el('#tabs'));
 el('#trend').addEventListener('click',e=>{
  const button=e.target.closest('[data-step]');
  if(!button)return;
  const step=Number(button.dataset.step);
  selectDay(dayIndex()+step,'[data-step="'+step+'"]');
 });
 el('#trend').addEventListener('change',e=>{
  if(!e.target.matches('input[type=date]'))return;
  const index=series.findIndex(row=>row.day===e.target.value);
  if(index<0){e.target.value=series[dayIndex()].day;return}
  selectDay(index,'input');
 });
 el('#opsLogout').onclick=()=>el('#logoutBtn').click();
 document.addEventListener('click',e=>{
  const b=e.target.closest('.ops [data-route],#staffNav [data-route],#trend [data-period],#trend [data-metric]');
  if(!b||e.defaultPrevented)return;
  if(b.dataset.route){
   if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
   e.preventDefault();
   if(popup.open)popup.close();
   const [id,focus]=b.dataset.route.split('/');
   const target=el('#opsSections [data-tab="'+id+'"]');
   if(!target)return;
   target.dataset.focus=focus||'';
   target.click();
   delete target.dataset.focus;
   return;
  }
  if(b.dataset.period){
   period=Number(b.dataset.period);selectedDay='';
   if(period===1)refresh();
  }else active=Number(b.dataset.metric);
  trends();el(b.dataset.period?'#trend [data-period].on':'#trend [data-metric].on').focus({preventScroll:true});
 });
 if(window.ResizeObserver)new ResizeObserver(draw).observe(el('#trend'));
 else window.addEventListener('resize',draw);
 refresh();
}
function bindSearch(root){
 root.querySelectorAll('.ops-guide-btn').forEach(b=>b.addEventListener('click',openGuide));
 root.querySelectorAll('[data-find]').forEach(b=>b.addEventListener('click',openSearch));
 popup.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();popup.close()}
 });
 popup.addEventListener('click',e=>{
  if(e.target!==popup)return;
  const r=popup.getBoundingClientRect();
  if(e.clientX<r.x||e.clientX>r.right||e.clientY<r.y||e.clientY>r.bottom)popup.close();
 });
 document.addEventListener('keydown',e=>{
  if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&(desk?root.isConnected:document.body.classList.contains('authed'))&&!el('dialog[open]')&&!e.target.closest('input,textarea,select,[contenteditable]')){
   e.preventDefault();openSearch();
  }
 });
}
window.MONCAdminUI={init,sync,tasks,refresh,openDay};
})();
