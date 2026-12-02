/* 받은 리포트의 원문 위치에 학생이 고른 수정만 적용한다. */
window.createPolishRevision = function ({report, answerId, member, marks, start}) {
  const box=document.getElementById('prSummary'), source=String(report._text || ''), chars=Array.from(source);
  const key='monc-polish-edits:'+member+':'+report.id;
  const forms=new Map();
  let active=true,loaded=false,saving=false,version=0,changes=[],stored=[],answer=null,next=null,issue='',savedText='';
  let cardsPromise;
  function node(tag,value,cls){const n=document.createElement(tag);if(value!=null)n.textContent=value;if(cls)n.className=cls;return n;}
  function button(label,fn,primary=false){const b=node('button',label,'pr-btn'+(primary?' primary':''));b.type='button';b.onclick=fn;return b;}
  function link(label,href){const a=node('a',label,'pr-btn');a.href=href;return a;}
  function section(el,title){el.append(node('strong',title,'pr-label'));}
  function textarea(label,text){const input=node('textarea');input.setAttribute('aria-label',label);input.rows=3;input.maxLength=1500;input.value=text||'';return input;}
  function sourceRange(start,end){const a=Array.from(source.slice(0,start)).length;return {start:a,end:a+Array.from(source.slice(start,end)).length,before:source.slice(start,end)};}
  function revised(){
    let text='',cursor=0;
    for(const p of changes){text+=chars.slice(cursor,p.start).join('')+p.after;cursor=p.end;}
    return text+chars.slice(cursor).join('');
  }
  const different=()=>JSON.stringify(changes)!==JSON.stringify(stored);
  function cache(){try{if(different())sessionStorage.setItem(key,JSON.stringify({version,changes}));else sessionStorage.removeItem(key);}catch(_){}}
  function note(message){const n=box.querySelector('[role=status]');if(n)n.textContent=message;}
  function paint(){
    if(!active)return;box.replaceChildren();
    if(savedText || changes.length)box.append(node('h2',different()?'수정 중인 답변':'저장한 수정본'));
    if(!source || !answerId || !report.id){box.append(node('p','연결된 원문과 답변이 있는 첨삭에서 수정본을 저장할 수 있어요.','pr-status'));return;}
    const launch=button('첨삭 반영해서 수정하기',()=>{const m=marks.find(m=>!m.g);if(m)start(m.i);else manual(report.rewrites?.length?0:-1);},true);
    launch.classList.add('pr-launch');launch.disabled=!loaded;
    if(!changes.length && !savedText)box.append(launch);
    if(!loaded){box.append(node('p',issue || '수정 이력을 불러오는 중…','pr-status'));if(issue)box.append(button('다시 불러오기',load));return;}
    if(changes.length || savedText){
      if(!different() && next){const go=link(next.label,next.href);go.classList.add('primary');box.append(go);}
      box.append(node('div',revised(),'pr-box'));
      const list=node('details');list.append(node('summary','첨삭 전 답변과 적용한 문장 보기'),node('p',source));
      for(const p of changes){
        const item=node('div');item.append(node('p',p.before+' → '+(p.after || '삭제')));
        if(!saving)item.append(button('이 수정 되돌리기',()=>{changes=changes.filter(c=>c.start!==p.start);cache();paint();}));list.append(item);
      }
      box.append(list);
    }
    for(const mark of marks.filter(m=>!m.g)){
      const h=document.querySelector('#orig [data-f="'+mark.i+'"]');if(!h)continue;
      const range=sourceRange(mark.start,mark.end),p=changes.find(c=>c.start===range.start&&c.end===range.end);
      if(h.firstChild?.nodeType===Node.TEXT_NODE)h.firstChild.nodeValue=p?(p.after||'삭제할 문장'):range.before;
      const badge=h.querySelector('.n');if(badge)badge.textContent=p?'반영':String(mark.no);
    }
    const info=node('p',issue || (savedText && !different()?'수정본을 내 답변에 저장했어요.':''),'pr-status');info.setAttribute('role','status');box.append(info);
    if(different()){
      const save=button(saving?'저장 중…':'수정본을 내 답변에 저장',saveChanges,true);save.disabled=saving;box.append(save);
    }
    if(savedText && !different())box.append(link('내 답변 보기','answers.html'));
    if(loaded && (marks.some(m=>!m.g) || savedText || changes.length)){
      const more=button('다른 문장 고치기',()=>manual(-1));
      more.classList.add('pr-text-action');box.append(more);
    }
  }
  async function nextQuestion(){
    if(!answer?.question_id)return;
    const S=window.SOJAE;
    const [questions,done,finals]=await Promise.all([S.fetchQuestionPool(MONC.sb),
      MONC.sb.from('discovery_sessions').select('question_id').eq('member_id',member).eq('stage','done'),
      MONC.sb.from('answers').select('question_id').eq('member_id',member).eq('status','final')]);
    const q=questions.find(q=>q.id===answer.question_id);if(!q || done.error || finals.error)return;
    const level=S.levelOf(q),list=S.poolOf(questions,level).filter(v=>!q.notebook_flow || v.notebook_flow);
    const used=new Set([...done.data||[],...finals.data||[]].map(row=>row.question_id));used.add(q.id);
    const idx=list.findIndex(v=>v.id===q.id);
    const candidate=[...list.slice(idx+1),...list.slice(0,idx)].find(v=>!used.has(v.id));
    next=candidate?{label:'다음 '+S.LEVEL_LABEL[level]+' 질문',href:'sojae.html?q='+encodeURIComponent(candidate.id)}:null;
  }
  async function load(){
    issue='';paint();if(!source || !report.id || !answerId)return;
    try{
      const [row,own]=await Promise.all([
        MONC.sb.from('answer_polish_edits').select('content,changes,version').eq('member_id',member).eq('polish_id',report.id).maybeSingle(),
        MONC.sb.from('answers').select('id,content,question_id').eq('member_id',member).eq('id',answerId).maybeSingle()]);
      if(row.error || own.error || !own.data)throw Error();
      if(!active)return;answer=own.data;version=row.data?.version||0;stored=row.data?.changes||[];savedText=row.data?.content||'';changes=stored.slice();
      try{const cached=JSON.parse(sessionStorage.getItem(key));if(cached?.version===version && Array.isArray(cached.changes))changes=cached.changes;}catch(_){}
      loaded=true;paint();if(savedText){await nextQuestion();paint();}
    }catch(_){issue='수정 이력을 불러오지 못했어요.';paint();}
  }
  const ready=load();
  async function saveChanges(){
    if(saving || !loaded)return;
    saving=true;issue='';paint();
    try{
      const {data,error}=await MONC.sb.rpc('save_polish_edits',{p_member:member,p_polish:report.id,p_version:version,p_changes:changes});
      if(error || !data)throw Error();
      if(data.conflict){issue='다른 화면에서 답변이 바뀌었어요. 작성한 수정안은 이 탭에 남아 있어요. 내 답변에서 최신 내용을 확인해 주세요.';return;}
      savedText=data.content;version=data.version;stored=structuredClone(changes);cache();await nextQuestion().catch(()=>{});
    }catch(_){issue='저장하지 못했어요. 수정안은 이 탭에 남아 있어요. 다시 저장해 주세요.';}
    finally{saving=false;paint();}
  }
  async function materials(){
    if(!cardsPromise)cardsPromise=(async()=>{
      const members=MONC.sb.from('sojae_materials').select('id,question_id,title,one_line,scene,actions').eq('member_id',member).eq('status','active').order('updated_at',{ascending:false});
      const session=answer?.question_id ? MONC.sb.from('discovery_sessions').select('source_material_ids').eq('member_id',member).eq('question_id',answer.question_id).maybeSingle() : Promise.resolve({data:null});
      const [cards,s]=await Promise.all([members,session]);if(cards.error)throw Error();
      return {cards:cards.data || [],selected:s.data?.source_material_ids || []};
    })().catch(e=>{cardsPromise=null;throw e;});return cardsPromise;
  }
  function sentences(){
    if(typeof Intl.Segmenter==='function')return [...new Intl.Segmenter('ko',{granularity:'sentence'}).segment(source)].map(s=>sourceRange(s.index,s.index+s.segment.trimEnd().length)).filter(s=>s.before.trim());
    return [...source.matchAll(/[^.!?\n]+[.!?]*|[^\s]/gu)].map(m=>sourceRange(m.index,m.index+m[0].length)).filter(s=>s.before.trim());
  }
  function manual(i,host=box){
    if(!loaded || !active)return;host.querySelector('.pr-manual')?.remove();
    const panel=node('div',null,'pr-manual pr-editor'),select=node('select');select.setAttribute('aria-label','수정할 원문 위치');
    const options=sentences(),quote=report.rewrites?.[i]?.quote?.trim();
    if(quote){let at=source.indexOf(quote);const hits=[];while(at!==-1){hits.push(sourceRange(at,at+quote.length));at=source.indexOf(quote,at+quote.length);}if(hits.length)options.unshift(...hits);}
    const unique=options.filter((o,index)=>options.findIndex(v=>v.start===o.start && v.end===o.end)===index);
    select.append(node('option','고칠 문장을 골라주세요'));unique.forEach((p,n)=>{const opt=node('option',(n+1)+'. '+p.before.slice(0,85));opt.value=String(n);select.append(opt);});
    section(panel,'고칠 원문');panel.append(select);host.append(panel);panel.scrollIntoView({block:'center'});select.focus();
    select.onchange=()=>{if(select.selectedIndex>0)mount(i,panel,unique[select.selectedIndex-1]);};
  }
  async function mount(i,host,picked){
    await ready;if(!active)return;
    const previousPanel=host.querySelector('.pr-inline');
    if(!loaded){host.append(node('p','아래 첨삭 반영에서 수정 이력을 다시 불러와 주세요.','pr-inline'));return;}
    const mark=marks.find(m=>!m.g && m.i===i),range=picked || (mark && sourceRange(mark.start,mark.end));if(!range)return;
    const id=[i,range.start,range.end].join('-'),edit=changes.find(c=>c.start===range.start&&c.end===range.end),w=report.rewrites?.[i]||{};
    if(previousPanel?.dataset.range===id && host.contains(previousPanel))return;
    previousPanel?.remove();
    if(!forms.has(id))forms.set(id,{value:edit?.after??range.before,card:'',turns:[],suggestion:''});
    const form=forms.get(id),panel=node('div',null,'pr-editor pr-inline');panel.dataset.range=id;host.append(panel);
    if(picked && w.why)panel.append(node('p',w.why,'pr-status'));
    section(panel,'내 수정안');const field=textarea('내 수정안',form.value);panel.append(field);
    const apply=button('이 문장 적용',()=>{
      if(saving)return;
      if(changes.some(c=>(c.start!==range.start || c.end!==range.end) && c.start<range.end && c.end>range.start)){msg.textContent='겹치는 수정이 있어요. 아래에서 먼저 그 수정을 되돌려 주세요.';return;}
      const rest=changes.filter(c=>c.start!==range.start || c.end!==range.end);
      if(form.value!==range.before)rest.push({...range,after:form.value,index:i});
      const len=chars.length+rest.reduce((n,c)=>n+Array.from(c.after).length-(c.end-c.start),0);
      if(len<1 || len>1500){msg.textContent='완성 답변을 1~1,500자로 맞춰주세요.';return;}
      changes=rest.sort((a,b)=>a.start-b.start);cache();issue='';paint();updateApply();
      if(!panel.isConnected){note('문장을 반영했어요. 수정본을 확인하고 저장해 주세요.');return;}
      msg.textContent='이 문장을 반영했어요.';msg.append(button('수정본 확인',()=>box.scrollIntoView({block:'start'})));
    },true);
    function updateApply(){
      const applied=changes.find(c=>c.start===range.start && c.end===range.end);
      apply.disabled=form.value===(applied?.after??range.before);
    }
    field.oninput=()=>{form.value=field.value;updateApply();};
    updateApply();
    const row=node('div',null,'pr-buttons');row.append(apply);
    let example=host.querySelector(':scope > .pr-example');
    if(!example && w.fix){example=node('details',null,'pr-example');example.append(node('summary','첨삭 예시 보기'),node('p',w.fix,'pr-box'));panel.prepend(example);}
    if(example){
      example.querySelector('button')?.remove();
      example.append(button('이 예시로 시작하기',()=>{
        field.value=form.value=w.fix;updateApply();example.open=false;field.focus();
      }));
    }
    panel.append(row);
    const msg=node('div',null,'pr-status');msg.setAttribute('role','status');panel.append(msg);
    const help=node('details',null,'pr-help');
    help.append(node('summary','AI와 이 문장 다듬기'));
    panel.append(help);
    const log=node('div',null,'pr-coach');
    const reply=textarea('AI에게 보낼 답','');
    reply.rows=2;
    reply.placeholder='그때 한 말이나 고치고 싶은 점';
    const status=node('p','','pr-status');
    status.setAttribute('role','status');
    const materialsBox=node('details',null,'pr-materials');
    materialsBox.append(node('summary','내 소재 참고하기'));
    const cardBody=node('div');
    materialsBox.append(cardBody);
    let cardsLoaded=false,loadingCards=false;
    async function loadCards(){
      if(cardsLoaded || loadingCards)return;
      loadingCards=true;
      try{
        const all=await materials();
        if(!active || !panel.isConnected)return;
        cardBody.replaceChildren();
        cardsLoaded=true;
        if(!all.cards.length){cardBody.append(node('p','저장한 소재가 아직 없어요.','pr-status'));return;}
        const words=(range.before+' '+(w.why||'')+' '+(w.fix||'')).match(/[가-힣]{2,}/g)||[];
        const rank=c=>(all.selected.includes(c.id)?1000:0)+words.filter(t=>[c.title,c.one_line,c.scene,c.actions].join(' ').includes(t)).length;
        const cards=all.cards.slice().sort((x,y)=>rank(y)-rank(x));
        const select=node('select');
        select.setAttribute('aria-label','코칭에 연결할 내 소재');
        const none=node('option','소재 선택');none.value='';select.append(none);
        for(const card of cards){
          const option=node('option',(card===cards[0] && rank(card)>0?'추천 · ':'')+card.title);
          option.value=card.id;select.append(option);
        }
        const scene=node('p',null,'pr-status');
        select.value=form.card;
        function choose(){
          form.card=select.value;
          const card=cards.find(c=>c.id===form.card);
          scene.textContent=card?[card.scene,card.actions].filter(Boolean).join(' · ')||card.one_line:'';
          syncSend();
        }
        select.onchange=choose;choose();cardBody.append(select,scene);
      }catch(_){cardBody.replaceChildren(button('내 소재 다시 불러오기',loadCards));}
      finally{loadingCards=false;}
    }
    materialsBox.ontoggle=()=>{if(materialsBox.open)loadCards();};
    let retry=false;
    const send=button('보내기',()=>submit(false));
    function syncSend(){
      send.disabled=!!form.busy || (!retry && !reply.value.trim() && !form.card);
      send.textContent=retry?'다시 시도':!reply.value.trim() && form.card?'이 소재로 다듬기':'보내기';
    }
    function paintChat(){
      log.replaceChildren();
      for(const turn of form.turns){
        if(turn.opening)continue;
        const line=node('p',turn.content,turn.role==='user'?'pr-my-line':'pr-ai-line');
        line.setAttribute('aria-label',turn.role==='user'?'내 답':'AI 코치');log.append(line);
      }
      if(form.suggestion){
        log.append(node('p',form.suggestion,'pr-box'),button('이 표현으로 고치기',()=>{
          field.value=form.value=form.suggestion;updateApply();
          help.open=false;
          field.focus();
        }));
      }
    }
    async function submit(opening){
      if(form.busy || !active)return;
      const text=reply.value.trim();
      const first=opening || (!form.turns.length && !text && !form.card);
      if(!first && !text && !form.card)return;
      const turn={role:'user',content:first?'이 문장을 고치려면 어떤 점을 떠올리면 좋을까요?':text || '선택한 내 소재의 장면으로 이 문장을 다듬어 주세요.',opening:first};
      const turns=[...form.turns,turn];
      form.busy=true;reply.readOnly=true;retry=false;syncSend();
      status.textContent='AI가 문장을 읽고 있어요.';
      try{
        const {data,error}=await MONC.sb.functions.invoke('sojae-chat',{body:{stage:'polish_sentence',member_id:member,polish_id:report.id,index:i,quote:range.before,draft:form.value,material_id:form.card||null,
          turns:turns.slice(-12).map(({role,content})=>({role,content}))}});
        if(error || !data?.message)throw Error();
        form.turns=[...turns,{role:'researcher',content:data.message}];
        form.suggestion=data.suggestion || '';reply.value='';status.textContent='';paintChat();
      }catch(_){retry=true;status.textContent='AI와 연결되지 않았어요. 다시 시도해 주세요.';}
      finally{form.busy=false;reply.readOnly=false;syncSend();}
    }
    reply.oninput=syncSend;
    help.append(log,status,reply,send,materialsBox);
    help.ontoggle=()=>{if(help.open && !form.turns.length && !retry)submit(true);};
    paintChat();syncSend();
  }
  return {mount,manual,close(){active=false;if(loaded)cache();}};
};
