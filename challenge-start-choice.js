/* 결제 완료와 마이페이지가 같은 서버 선택지를 사용한다. */
window.MONCStart = (() => {
  'use strict';
  const labels={voice:'보신각',expression:'영합각',spinning:'스피닝',answer:'승자각',culture:'댄특완'};
  const key='monc_challenge_receipts_v1';
  let receipts=[];
  try { receipts=JSON.parse(localStorage.getItem(key)||'[]').filter(x=>/^[0-9a-f]{64}$/.test(x.secret) && x.at>Date.now()-90*86400000); } catch (_) {}
  const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  const date=s=>new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Seoul'}).format(new Date(s+'T12:00:00+09:00'));
  function shortDate(s) { const d=new Date(s+'T12:00:00+09:00'); return Number(s.slice(5,7))+'.'+Number(s.slice(8))+'('+'일월화수목금토'[d.getUTCDay()]+')'; }
  function el(tag,text,cls) {
    const n=document.createElement(tag);
    if (text) n.textContent=text;
    if (cls) n.className=cls;
    return n;
  }
  async function newReceipt() {
    if (!window.crypto?.subtle) return null;
    const secret=hex(crypto.getRandomValues(new Uint8Array(32)));
    const digest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))));
    receipts.push({secret,at:Date.now()});
    try { localStorage.setItem(key,JSON.stringify(receipts)); } catch (_) {}
    return digest;
  }
  let offers={};
  async function preview(rounds, previous) {
    // 방금 조회한 같은 기수 조합에만 한 번 재사용한다.
    if (previous && Object.keys(previous.rounds).length===Object.keys(rounds).length &&
        Object.keys(rounds).every(k=>previous.rounds[k]===rounds[k])) {
      offers=previous.offers;
      return;
    }
    const {data,error}=await MONC.sb.rpc('challenge_start_preview',{p_rounds:rounds});
    if (error) { offers={}; return; }
    offers=data || {};
  }
  function previewText(ids) {
    return ids.filter(code=>Object.hasOwn(offers,code)).map(code=>{
      const options=offers[code];
      if (!options.length) return labels[code]+' · 선택 가능한 기수가 마감됐어요.';
      const desc=options.map(o=>o.mode==='now'?'지금 시작 · 지난 챕터 포함 '+o.opened+'개':date(o.start)+' 시작').join(' 또는 ');
      return labels[code]+' · '+desc;
    });
  }
  function fixedDates(ids) {
    return ids.filter(code=>code!=='voice' && !Object.hasOwn(offers,code) && window._challengeStartDates?.[code])
      .map(code=>labels[code]+' · '+date(window._challengeStartDates[code])+' 시작');
  }
  function optionTitle(o) {
    if (o.opened>0) return o.mode==='now'?'지금 바로 시작하기':'예약 기수로 지금 시작하기';
    return date(o.start)+'부터 시작하기';
  }
  async function list(member,paymentId) {
    const requests=member ? [null] : receipts.map(r=>r.secret);
    const rows=await Promise.all(requests.map(async receipt=>{
      const {data,error}=await MONC.sb.rpc('challenge_start_choice',{...(receipt?{p_receipt:receipt}:{}),...(paymentId?{p_payment_id:paymentId}:{})});
      if (error) throw error;
      return (data||[]).map(row=>({...row,receipt}));
    }));
    return rows.flat();
  }
  function selectedCard(card,row,pick) {
    card.replaceChildren(el('h3',labels[row.challenge]+' · '+pick.round+'기 일정 확정'));
    card.append(el('p',shortDate(pick.start)+' ~ '+shortDate(pick.end),'start-dates'));
    const a=el('a',row.receipt?'로그인하고 미션 보기':'내 챌린지 입장','start-confirm');
    const path='challenge-mission.html?challenge='+encodeURIComponent(row.challenge)+'&round='+encodeURIComponent(pick.round);
    a.href=row.receipt?'login.html?returnTo='+encodeURIComponent(path):path;card.append(a);
  }
  function formFor(row,refresh) {
    const form=el('form',null,'start-card');
    if (row.selected) { selectedCard(form,row,row.selected);return form; }
    const set=el('fieldset'),legend=el('legend',labels[row.challenge]);
    set.append(legend);
    if (!row.options.length) {
      form.append(legend,el('p','현재 선택할 수 있는 기수가 없습니다. 운영팀에 신청 일정을 확인해 주세요.'));
      return form;
    }
    row.options.forEach(o=>{
      const label=el('label',null,'start-option'),radio=el('input');radio.type='radio';radio.name='round';radio.value=o.id;
      const copy=el('span');copy.append(el('strong',optionTitle(o)),el('span',o.round+'기 · '+shortDate(o.start)+' ~ '+shortDate(o.end),'start-dates'),
        el('span',o.opened?'확정하면 공개된 챕터 '+o.opened+'개를 바로 볼 수 있어요.':'시작일에 DAY 1부터 차례로 열려요.','start-detail'));
      label.append(radio,copy);set.append(label);
    });
    const note=el('p','확정한 일정은 변경할 수 없습니다.','start-note');
    const save=el('button','이 일정으로 확정하기','start-confirm');save.type='submit';save.disabled=true;
    const msg=el('p',null,'start-message');msg.setAttribute('role','status');
    form.append(set,note,save,msg);
    set.addEventListener('change',()=>{save.disabled=false;});
    let busy=false;
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const chosen=set.querySelector('input:checked');if (!chosen || busy) return;
      busy=true;set.disabled=true;save.disabled=true;save.textContent='확정 중…';msg.textContent='';
      try {
        const args={p_application:row.application,p_challenge:row.challenge,p_round:chosen.value,p_expected_start:row.options.find(o=>o.id===chosen.value).start};
        if (row.receipt) args.p_receipt=row.receipt;
        const {data,error}=await MONC.sb.rpc('challenge_start_choice',args);
        if (error) throw error;
        if (!data?.id) throw Error();
        selectedCard(form,row,data);
        const box=form.closest('.start-choice');
        if (box && !box.querySelector('fieldset')) box.querySelector('h2').textContent='챌린지 시작 일정';
        const heading=form.querySelector('h3');heading.tabIndex=-1;heading.focus();
        document.dispatchEvent(new CustomEvent('monc-start-confirmed',{detail:{challenge:row.challenge,round:data.round}}));
      } catch (error) {
        if (/locked|unavailable|forbidden|full/.test(error?.message||'')) {
          msg.textContent='선택 가능한 일정이 바뀌었습니다. 다시 확인해 주세요.';
          const retry=el('button','현재 일정 확인','start-confirm');retry.type='button';retry.onclick=refresh;form.append(retry);
        } else {
          busy=false;set.disabled=false;save.disabled=false;save.textContent='이 일정으로 확정하기';
          msg.textContent='확정 결과를 확인하지 못했어요. 같은 일정으로 다시 눌러 주세요.';
        }
      }
    });
    return form;
  }
  async function mount(root,member,{focus=false,receiptPage=false,only=null,paymentId=null,onLoad}={}) {
    if (!root) return false;
    const turn=String(Number(root.dataset.request||0)+1);root.dataset.request=turn;
    const retry=()=>mount(root,member,{focus,receiptPage,only,paymentId,onLoad});
    try {
      const rows=await list(member,paymentId);
      if(root.dataset.request!==turn) return !root.hidden;
      const visible=rows.filter(row=>(!only||only.includes(row.challenge)) && (!row.selected||(receiptPage && paymentId)));
      root.replaceChildren();root.hidden=!visible.length;
      onLoad?.(visible.length ? 'ready' : 'empty');
      if (!visible.length) return false;
      const head=el('h2',visible.some(r=>!r.selected)?'시작 일정을 선택해 주세요':'챌린지 시작 일정');
      head.tabIndex=-1;root.append(head,...visible.map(row=>formFor(row,retry)));
      if (focus) { head.focus({preventScroll:true});root.scrollIntoView({block:'center'}); }
      return true;
    } catch (error) {
      if(root.dataset.request!==turn) return !root.hidden;
      if(error?.code==='PGRST202' && !receiptPage) return false;
      onLoad?.('error');
      root.hidden=false;root.replaceChildren(el('p','시작 일정을 불러오지 못했어요.'));
      const b=el('button','다시 확인','start-confirm');b.type='button';b.onclick=retry;root.append(b);return true;
    }
  }
  return {newReceipt,preview,previewText,fixedDates,mount,hasReceipt:()=>receipts.length>0,isFull:ids=>ids.some(id=>Array.isArray(offers[id])&&!offers[id].length)};
})();
