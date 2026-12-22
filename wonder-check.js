import { attendance } from './wonder-attendance.js?v=1';
import { when, byId } from './wonder-common.js?v=20261204-video-storage';
const key='wonder.attendance', submit=byId('submit');
window.addEventListener('hashchange',()=>{ if (location.hash) location.reload(); });
let code=location.hash.slice(1);
try {
  if (code) {
    sessionStorage.setItem(key,code);
    history.replaceState(null,'',location.pathname);
  } else code=sessionStorage.getItem(key);
} catch {}
async function check(action='preview') {
  submit.disabled=true;
  try {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(code||'')) throw Error('선생님 화면의 QR을 다시 찍어 주세요.');
    if (!window.MONC) throw Error('로그인 연결을 확인하고 새로고침해 주세요.');
    if (!await MONC.requireSession() || !await MONC.requireConsent()) return;
    const data=await attendance(action,code);
    byId('lesson').textContent=data.group+' · '+data.title+' · '+when(data.start);
    const marked=!!data.status;
    byId('title').textContent=({present:'출석 완료',excused:'예외 인정',absent:'결석 기록 확인'})[data.status] || '출석하시겠어요?';
    byId('state').textContent=marked ? (data.status==='present'?'출석부에 반영됐어요.':'선생님이 남긴 기록입니다. 변경은 선생님께 요청해 주세요.') : '본인 계정으로 아래 버튼을 눌러 주세요.';
    byId('account').hidden=marked;
    submit.hidden=marked;
    submit.textContent='출석하기';
    submit.onclick=()=>check('attend');
    if (marked) try { sessionStorage.removeItem(key); } catch {}
  } catch(error) {
    byId('title').textContent='출석 확인이 필요해요';
    byId('state').textContent=error.message;
    byId('account').hidden=false;
    submit.hidden=false;
    submit.textContent='다시 확인';
    submit.onclick=()=>check();
  } finally { submit.disabled=false; }
}
check();
