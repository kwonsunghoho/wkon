/* 중급 문항별 작성, 한 부분씩 코칭하고 확인한 답변만 완성본으로 저장한다. */
window.createSojaeWriter = function ({question, member, invoke, persist, onSave}) {
  const el = id => document.getElementById(id);
  const view = el('writingView'), body = el('wrBody'), action = el('wrAction');
  const status = el('wrStatus'), notice = el('wrNotice');
  let layout, state, history = [], version = 0, changed = 0, saved = 0, saving = Promise.resolve(true);
  let timer, screen = 'edit', focusPart, focusRange, conflict = false, submitting = false, finalId, polished;
  const storageKey = 'monc-writing:' + member + ':' + question.id;
  const node = (tag, value, cls) => {
    const n = document.createElement(tag);
    if (value != null) n.textContent = value;
    if (cls) n.className = cls;
    return n;
  };
  function button(label, callback, cls = 'wr-secondary') {
    const b = node('button', label, cls); b.type = 'button'; b.onclick = callback; return b;
  }
  function box(initial, label, callback, rows = 3) {
    const t = node('textarea'); t.rows = rows; t.maxLength = 1500; t.value = initial || '';
    t.setAttribute('aria-label', label); t.oninput = () => callback(t.value); return t;
  }
  function cache() {
    try { sessionStorage.setItem(storageKey, JSON.stringify({version,state})); } catch (_) {}
  }
  function change() {
    changed++; clearTimeout(timer); cache(); status.textContent = '작성 중';
    timer = setTimeout(() => flush(), 650);
  }
  function parts() { return [...layout.sections.map(s => s.id), 'other']; }
  function answer() { return parts().map(id => (state.values[id] || '').trim()).filter(Boolean).join(' '); }
  function flush(final = false) {
    clearTimeout(timer);
    if (!state) return Promise.resolve(true);
    saving = saving.catch(() => false).then(async () => {
      if (conflict) return false;
      if (!final && saved === changed) return true;
      const mark = changed, content = answer(), snapshot = JSON.parse(JSON.stringify(state));
      if (content.length > 1500 && final) { notice.textContent = '완성 답변을 1,500자 이내로 줄여주세요.'; return false; }
      try {
        const result = await persist({p_member:member, p_question:question.id, p_version:version, p_draft:snapshot, p_content:content, p_final:final});
        if (!result || result.conflict || !Number.isInteger(result.version)) {
          if (result?.conflict) conflict = true;
          throw Error();
        }
        version = result.version; saved = mark; finalId = result.answer_id;
        if (saved === changed) { try {sessionStorage.removeItem(storageKey);} catch (_) {} }
        else cache();
        status.textContent = final ? '완성본 저장됨' : '초안 저장됨';
        notice.textContent = '';
        return true;
      } catch (_) {
        cache();
        status.textContent = '저장 대기';
        notice.textContent = conflict ? '다른 화면에서 이 답변이 바뀌었어요. 작성한 글을 복사한 뒤 새로 열어주세요.' : '초안을 저장하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.';
        return false;
      }
    });
    return saving;
  }
  function render() {
    body.replaceChildren(); notice.textContent = ''; action.hidden=false;
    if (screen === 'polished') renderPolished(); else if (screen === 'edit') renderEdit(); else renderRead();
    view.querySelector('.wr-scroll').scrollTop = 0;
  }
  function renderEdit() {
    action.textContent = '내 답변 읽어보기'; action.disabled = false;
    const original = node('details', null, 'wr-original');
    original.append(node('summary', state.placed ? '붙여 넣은 원문 보기' : '이미 쓴 초안 가져오기'));
    if (state.placed) original.append(node('pre', state.original));
    else {
      const raw = box(state.original, '초안 원문', value => { state.original = value; change(); });
      const arrange = button('내 문장 배치하기', async () => {
        if (!state.original.trim()) { raw.focus(); return; }
        const source = state.original; raw.readOnly = true; arrange.disabled = true;
        const lines = source.match(/[^\n.!?。！？]+(?:[.!?。！？]+[”’"']*)?|[.!?。！？]+|\S+/gu)?.map(s => s.trim()).filter(Boolean) || [source];
        try {
          const result = await invoke({stage:'place', lines});
          if (!Array.isArray(result.slots) || result.slots.length !== lines.length) throw Error();
          lines.forEach((line,i) => { const id = layout.sections.some(s => s.id === result.slots[i]) ? result.slots[i] : 'other';
            state.values[id] = [state.values[id],line].filter(Boolean).join(' '); });
          state.placed = true; change(); render();
        } catch (_) { notice.textContent='문장을 배치하지 못했어요. 원문을 보관했어요. 다시 시도해 주세요.'; }
        finally {raw.readOnly=false; arrange.disabled=false;}
      });
      original.append(raw,arrange);
      if (state.original) original.open = true;
    }
    if(state.pastedOriginal && state.pastedOriginal!==state.original) original.append(node('strong','처음 붙여 넣은 글'),node('pre',state.pastedOriginal));
    body.append(original);
    if (state.outline?.steps?.length) {
      const outline=node('details',null,'wr-original'); outline.append(node('summary','답변 뼈대 보기'));
      for (const item of state.outline.steps) outline.append(node('p',[item.what,item.fill].filter(Boolean).join(' · ')));
      if(state.outline.revised_draft && state.outline.revised_draft!==state.original) {
        outline.append(node('strong','다듬은 초안'),node('p',state.outline.revised_draft));
        if(!state.placed) outline.append(button('다듬은 초안 배치하기',()=>{
          state.pastedOriginal ||= state.original;state.original=state.outline.revised_draft;change();render();
          body.querySelector('.wr-original button')?.click();
        }));
      }
      body.append(outline);
    }
    for (const s of layout.sections) body.append(renderSection(s));
    if (state.values.other) body.append(renderSection({id:'other',label:'아직 배치하지 않은 문장',prompt:'어느 부분에서 이 말을 하고 싶나요?'}));
    action.onclick = async () => {
      if (state.original.trim() && !state.placed) { original.open=true; notice.textContent='가져온 초안을 먼저 배치하거나 원문 입력칸을 비워주세요.'; return; }
      if (!answer()) {notice.textContent='떠오르는 부분부터 한 문장 적어주세요.';return;}
      if (!await flush()) return;
      screen='read'; render();
    };
    if (focusPart) {
      const t=body.querySelector('[data-section="'+focusPart+'"] textarea');
      if(t){ t.focus({preventScroll:true}); if(focusRange) t.setSelectionRange(...focusRange); t.closest('details').scrollIntoView({block:'nearest'}); }
      focusRange=null;
      focusPart=null;
    }
  }
  function renderSection(s) {
    const d=node('details',null,'wr-module'); d.dataset.section=s.id;
    d.open=focusPart ? focusPart===s.id : s.id === (layout.sections.find(item=>!state.values[item.id]) || layout.sections[0]).id;
    const heading=node('summary',s.label); d.append(heading,node('p',s.prompt,'wr-prompt'));
    if(s.hint) d.append(node('p',s.hint,'wr-hint'));
    const draft=box(state.values[s.id],s.label,value=>{state.values[s.id]=value;change();});
    d.append(draft);
    if(s.id==='other') return d;
    const row=node('div',null,'wr-row'), panel=node('div',null,'wr-coach');
    let thread=state.threads[s.id] || (state.threads[s.id]=[]);
    function conversation() {
      panel.replaceChildren();
      for(const turn of thread) {
        panel.append(node('p',(turn.role==='user'?'나 · ':'R연구원 · ')+turn.content));
        if(turn.role==='user' && turn.typed) {
          const remembered=state.preferences.includes(turn.content);
          panel.append(button(remembered?'기억에서 빼기':'다른 답변에서도 이 표현 기억하기',()=>{
            state.preferences=remembered?state.preferences.filter(t=>t!==turn.content):[...new Set([...state.preferences,turn.content])].slice(-15);
            change();conversation();
          }));
        }
      }
      const proposal=state.proposals[s.id];
      if(proposal) {
        panel.append(node('p',proposal.text),button('이 부분에 적용',()=>{
          if((state.values[s.id] || '')!==proposal.base){notice.textContent='이 부분이 바뀌었어요. 현재 문장으로 다시 요청해주세요.';return;}
          const revised=proposal.range ? proposal.base.slice(0,proposal.range[0])+proposal.text+proposal.base.slice(proposal.range[1]) : proposal.text;
          state.values[s.id]=revised;draft.value=revised;delete state.proposals[s.id];change();conversation();
        }));
      }
      const reply=box('',s.label+' 코칭 메시지',()=>{},2);
      reply.placeholder='내 생각이나 고치고 싶은 점';
      panel.append(node('label','R연구원에게'),reply,button('보내기',()=>coach(reply.value,null,true)));
    }
    let waiting=false;
    async function coach(message,range=null,typed=false) {
      if(waiting || !message.trim())return;
      const base=state.values[s.id] || '';
      waiting=true; panel.hidden=false; thread.push({role:'user',content:message.trim().slice(0,1500),typed});delete state.proposals[s.id];change();
      conversation(); panel.inert=true; row.inert=true; panel.append(node('p','R연구원이 읽고 있어요.'));
      try {
        const result=await invoke({stage:'section',section:s.id,values:state.values,selected_text:range?base.slice(...range):'',preferences:state.preferences,history,turns:thread.slice(-12),all_turns:Object.values(state.threads).flat().slice(-24),mode:state.mode});
        if(!result.message && !result.suggestion)throw Error();
        if(result.message)thread.push({role:'researcher',content:result.message});
        if(result.suggestion)state.proposals[s.id]={text:result.suggestion,base,range};
        change();conversation();
      } catch (_) {conversation();panel.append(node('p','연결하지 못했어요. 방금 남긴 말로 다시 요청할 수 있어요.'),button('다시 요청',()=>{const last=thread.at(-1);if(last?.role==='user'){thread.pop();coach(last.content);}}));}
      finally {waiting=false;panel.inert=false;row.inert=false;}
    }
    panel.hidden=!thread.length;conversation();
    row.append(button('R연구원과 쓰기',()=>{if(thread.length){panel.hidden=!panel.hidden;}else coach('이 부분에서 무엇을 떠올리면 좋을까요?');}),
      button('짧게 다듬기',()=>{if(!draft.value.trim()){draft.focus();return;}
        const range=draft.selectionEnd>draft.selectionStart?[draft.selectionStart,draft.selectionEnd]:null;
        coach(range?'선택한 문장만 짧게 다듬어 주세요.':'제가 쓴 이 부분만 짧게 다듬어 주세요.',range);
      }));
    d.append(row,panel); return d;
  }
  function renderPolished() {
    body.append(node('h3','첨삭을 반영한 내 답변'),node('p',polished.content,'wr-reading'));
    action.textContent='이 답변으로 이어 쓰기';action.disabled=false;
    action.onclick=()=>{
      const from=answer(),values={},edits=polished.changes || [];let pos=0,handled=0;
      for(const id of parts()){
        const text=(state.values[id] || '').trim();if(!text)continue;
        const letters=Array.from(text),end=pos+letters.length;
        const local=edits.filter(c=>c.start>=pos && c.end<=end);let last=0,v='';
        for(const c of local){v+=letters.slice(last,c.start-pos).join('')+c.after;last=c.end-pos;handled++;}
        values[id]=v+letters.slice(last).join('');pos=end+1;
      }
      if(from===polished.base && handled===edits.length)state.values=values;
      else if(from!==polished.content){state.values={other:polished.content};state.placed=true;}
      state.proposals={};state.original ||= polished.base;state.placed=true;screen='edit';change();render();
    };
    if(answer() && answer()!==polished.content)body.append(button('첨삭 전 작성하던 초안 열기',()=>{screen='edit';render();}));
  }
  function renderRead() {
    body.append(node('h3','내 답변 읽어보기'));
    if(layout.video_seconds) {
      const mode=node('select');mode.setAttribute('aria-label','면접 방식');
      for(const [v,title] of [['face','대면 면접'],['video','영상 면접']]) {const o=node('option',title);o.value=v; mode.append(o);}
      mode.className='wr-mode';mode.value=state.mode;mode.onchange=()=>{state.mode=mode.value;change();render();};body.append(mode);
    }
    body.append(node('p', (state.mode==='video' && layout.video_seconds?'영상 면접 · '+layout.video_seconds+'초':'대면 면접 · 30초 안팎')+'  ·  '+answer().length+'자','wr-hint'));
    body.append(node('p','문장을 누르면 그 자리부터 고칠 수 있어요.','wr-hint'));
    const reading=node('div',null,'wr-reading');body.append(reading);
    for(const id of parts()) if(state.values[id]?.trim()) {
      const value=state.values[id];
      const pieces=typeof Intl.Segmenter==='function'?[...new Intl.Segmenter('ko',{granularity:'sentence'}).segment(value)]:[{segment:value,index:0}];
      for(const piece of pieces) {
        const b=button(piece.segment.trim(),()=>{screen='edit';focusPart=id;focusRange=[piece.index,piece.index+piece.segment.trimEnd().length];render();},'wr-read');
        b.title='이 문장 고치기';reading.append(b,document.createTextNode(' '));
      }
    }
    body.append(button('작성 화면으로',()=>{screen='edit';render();}));
    action.disabled = false; action.textContent='내 답변에 저장';
    action.onclick=async()=>{
      if(submitting)return;submitting=true;action.disabled=true; body.inert=true;
      try{
        if(!await flush(true))return;
        await onSave({answer_id:finalId});
        notice.textContent='내 답변에 저장했어요.';action.hidden=true;
        const links=node('div',null,'wr-actions');
        const a=node('a','내 답변 보기','wr-link');a.href='answers.html';links.append(a);
        const next=el('nsGo');if(!next.hidden)links.append(button(next.textContent,()=>next.click()));
        const polish=node('a','크레딧으로 첨삭받기','wr-link');polish.href='polish.html?answer='+encodeURIComponent(finalId);links.append(polish);
        body.append(links);
      }finally{submitting=false;body.inert=false;action.disabled=false;}
    };
  }
  async function open(input) {
    if(!layout) {
      layout=await invoke({stage:'writing'});
      if(!layout?.sections?.length){layout=null;throw Error();}
    }
    if(!state) {
      const initial=input.initial;version=initial?.version || 0;
      state=initial?.data || {values:{}, threads:{}, proposals:{}, original:input.original || '',placed:false,mode:'face',outline:input.outline || null};
      let local;
      try {local=JSON.parse(sessionStorage.getItem(storageKey));}catch(_){}
      if(local?.state) {
        if(local.version===version) {state=local.state;changed++;}
        else {conflict=true;state=local.state;}
      }
      if(initial?.polished && !local){polished=initial.polished;screen='polished';}
      state.preferences ||= [];
      history=input.history || [];
      if(!initial && !local && input.previous?.content) {
        state.original=input.previous.content;state.values.other=input.previous.content;state.placed=true;
        if(input.previous.status==='final') screen='read';
      }
      if(!initial && !local && (state.original || state.outline)) change();
    }
    el('wrQuestion').textContent=question.content;view.hidden=false;document.body.classList.add('writing-open');
    action.hidden=false;render();
    if(conflict)notice.textContent='다른 화면에서 저장한 버전이 있어요. 여기 작성한 글을 복사한 뒤 새로 열어주세요.';
    if(conflict) {
      const latest=button('내 글 복사 후 최신본 열기',async()=>{
        try {await navigator.clipboard.writeText([answer(),state.original].filter(Boolean).join('\n\n'));sessionStorage.removeItem(storageKey);location.reload();}
        catch(_){notice.textContent='글을 직접 복사한 뒤 최신본을 열어주세요.';const reset=button('복사 완료 · 최신본 열기',()=>{sessionStorage.removeItem(storageKey);location.reload();});body.append(reset);}
      });body.prepend(latest);
    } else if(changed!==saved)flush();
  }
  window.addEventListener('pagehide',()=>{if(state && changed!==saved)cache();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && state && changed!==saved)flush();});
  function hasPending() {
    try {return !!sessionStorage.getItem(storageKey);} catch (_) {return false;}
  }
  return {open,flush,hasPending};
};
