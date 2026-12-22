// 제출 파일과 답변은 재전송하지 않는다. 계정별로 실패한 단계와 분류만 잠시 보관한다.
(() => {
  'use strict';
  const ua = navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints>1) ? 'ios'
    : /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : /Mac/.test(ua) ? 'mac' : 'other';
  const browser = /KAKAOTALK|Instagram|NAVER|; wv\)/i.test(ua) ? 'inapp' : /Edg/.test(ua) ? 'edge'
    : /Chrome|CriOS/.test(ua) ? 'chrome' : /Firefox|FxiOS/.test(ua) ? 'firefox' : /Safari/.test(ua) ? 'safari' : 'other';
  const device = os+'-'+browser;
  const pending = new Map(), active = new Set();
  let owner, enabled, busy=false, timer, delay=3000;
  const key = uid=>'monc.wonder.failed.v1.'+uid;
  function persist() {
    if (!owner) return;
    try {
      if (pending.size) localStorage.setItem(key(owner),JSON.stringify([...pending.values()]));
      else localStorage.removeItem(key(owner));
    } catch {}
  }
  function start(id) {
    if (!id || owner===id) return;
    owner=id; enabled=undefined; pending.clear(); active.clear();
    // 공용 과제·챌린지 페이지에서 1기 외 회원은 원래 제출 경로를 그대로 쓴다.
    void (async()=>{
      try {
        const {data}=await MONC.sb.rpc('wonder_submission',{act:'scope',p:{}});
        if(owner===id && typeof data?.enabled==='boolean') enabled=data.enabled;
      } catch {}
    })();
    try {
      for (const item of JSON.parse(localStorage.getItem(key(id))||'[]').slice(-50)) {
        if (Date.parse(item.at)>Date.now()-7*86400000) pending.set(item.id,item);
      }
      persist();
    } catch {}
    void flush();
  }
  async function flush() {
    if (!owner || busy || !pending.size || navigator.onLine===false) return;
    busy=true;
    const uid=owner;
    try {
      for (const [id,p] of pending) {
        if (uid!==owner) break;
        const request=MONC.sb.rpc('wonder_submission',{act:'log',p});
        const {error}=await (typeof AbortSignal?.timeout==='function'?request.abortSignal(AbortSignal.timeout(10000)):request);
        if (uid!==owner || error) break;
        pending.delete(id); delay=3000; persist();
      }
    } catch {} finally {
      busy=false; clearTimeout(timer);
      if (pending.size) {
        timer=setTimeout(flush,delay);
        delay=Math.min(120000,delay*2);
      }
    }
  }
  function classify(e) {
    const msg=String(e?.kind||e?.message||''), status=Number(e?.statusCode||e?.status||e?.context?.status||e?.originalResponse?.getStatus?.());
    if (navigator.onLine===false) return 'offline';
    if (status===413) return 'size';
    if (status===401 || /JWT|로그인이 만료|login_required/i.test(msg)) return 'session';
    if (status===403 || e?.code==='42501' || /권한|read_only|forbidden/.test(msg)) return 'permission';
    if (status===409 || /40001|23505/.test(e?.code) || /conflict|new_version/.test(msg)) return 'conflict';
    if (status===429 || /too_many/.test(msg)) return 'rate';
    if (status===408 || status===504 || /timeout|timed out|시간 초과/i.test(msg+' '+e?.name)) return 'timeout';
    if (status>=500) return 'server';
    if (/invalid_upload|upload_incomplete/.test(msg)) return 'incomplete';
    if (/전송이 중단|fetch|network|load failed|연결하지 못|네트워크/i.test(msg)) return 'network';
    if (/도구를 불러/.test(msg)) return 'sdk';
    if (/invalid_file/.test(msg)) return 'format';
    if (/empty_body|문항/.test(msg)) return 'empty';
    if (/storage|media|missing_object/i.test(msg)) return 'storage';
    if (status===400 || /22023|P0001|23514/.test(e?.code)) return 'invalid';
    return 'unknown';
  }
  function attempt(target,stage) {
    const uid=owner, at=new Date().toISOString();
    const token={stage,pct:null,done(){active.delete(token);},fail(error,reason){
      if (!active.delete(token) || enabled===false || !uid || owner!==uid || error?.recorded) return;
      try {
        const id=crypto.randomUUID();
        pending.set(id,{...target,id,at,device,stage:token.stage,reason:reason||classify(error),pct:token.pct});
        if (pending.size>50) pending.delete(pending.keys().next().value);
        persist(); void flush();
      } catch {}
    }};
    active.add(token);
    return token;
  }
  async function submit(target,payload,fallback) {
    if (enabled===false || !owner) return fallback();
    const token=attempt(target,'submit');
    try {
      const {data,error}=await MONC.sb.rpc('wonder_submission',{act:'submit',p:{...target,device,payload}});
      if (error?.code==='PGRST202'||data?.skip) return await fallback();
      if (error) throw error;
      if (data?.failed) throw Object.assign(new Error('서버에서 제출을 완료하지 못했습니다. 다시 시도해 주세요.'),{recorded:true});
      if (!data?.saved) throw Error('제출 상태를 확인해 주세요.');
      return data.result;
    } catch (e) { token.fail(e);throw e; }
    finally { token.done(); }
  }
  window.addEventListener('online',flush);
  window.addEventListener('pageshow',flush);
  window.addEventListener('pagehide',event=>{
    if (!event.persisted) for (const token of active) token.fail(null,'interrupted');
  });
  window.WonderSubmission={start,attempt,submit};
})();
