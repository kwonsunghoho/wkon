// 입력값과 오류 원문은 전송하지 않는다. 알림 전송 실패로 원래 작업을 막지 않는다.
(() => {
  'use strict';
  const pending = new Map();
  let running = false, timer, generation = 0;
  async function flush() {
    if (running || !pending.size || !navigator.onLine) return;
    running = true;
    const version = generation;
    try {
      for (const [key, row] of pending) {
        if (version !== generation) return;
        try {
          const {error} = await MONC.sb.rpc('report_operation',row.data);
          if (error) throw error;
          pending.delete(key);
        } catch {
          if (++row.attempts >= 3) pending.delete(key);
          else break;
        }
      }
    } finally {
      running = false;
      clearTimeout(timer);
      if (pending.size) timer = setTimeout(flush,5000);
    }
  }
  window.addEventListener('online',flush);
  window.MONC?.sb?.auth?.onAuthStateChange?.((event)=>{
    if (event==='SIGNED_OUT') {generation++;pending.clear();clearTimeout(timer);}
  });
  window.reportOperation = (kind,scope,stage) => {
    if (!scope || !window.MONC?.sb || pending.size>=50) return;
    pending.set(Symbol(), {attempts:0,data:{p_kind:kind,p_scope:scope,p_stage:stage}});
    flush();
  };
})();
