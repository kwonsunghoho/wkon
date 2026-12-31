// 서버에서 본인·담당자 열람 범위를 확인한 문서만 표시한다. 외부 관계와 스크립트는 실행하지 않는다.
(()=>{
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
 const all=(node,tag)=>Array.from(node.getElementsByTagNameNS('*',tag));
 const children=(node,tag)=>Array.from(node.children).filter(x=>x.localName===tag);
 const attr=(node,key)=>node?.getAttribute('w:'+key);
 const click=(s,fn,cls)=>{const b=el('button',cls,s);b.type='button';b.onclick=fn;return b};
 async function unpack(raw){
  const data=Uint8Array.from(atob(raw),c=>c.charCodeAt(0)),view=new DataView(data.buffer);
  const int=i=>view.getUint32(i,true),short=i=>view.getUint16(i,true);
  let pos=data.length-22;
  while(pos>=0&&int(pos)!==0x06054b50)pos--;
  if(pos<0)throw Error('zip');
  const count=short(pos+10),files=new Map(),dec=new TextDecoder();
  pos=int(pos+16);
  for(let i=0;i<count;i++){
   if(int(pos)!==0x02014b50)throw Error('index');
   const len=short(pos+28),name=dec.decode(data.subarray(pos+46,pos+46+len));
   const offset=int(pos+42),start=offset+30+short(offset+26)+short(offset+28);
   const method=short(pos+10),bytes=data.subarray(start,start+int(pos+20));
   files.set(name,async()=>{
    if(method===0)return bytes;
    if(method!==8)throw Error('compression');
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
   });
   pos+=46+len+short(pos+30)+short(pos+32);
  }
  const xml=async name=>{
   if(!files.has('word/'+name))return null;
   const doc=new DOMParser().parseFromString(dec.decode(await files.get('word/'+name)()),'application/xml');
   if(doc.querySelector('parsererror'))throw Error('xml');
   return doc;
  };
  const doc=await xml('document.xml'),rels=await xml('_rels/document.xml.rels'),comments=await xml('comments.xml');
  const images=new Map(),refs=new Map();
  for(const rel of all(rels,'Relationship')){
   const path=rel.getAttribute('Target');
   if(!/^media\/[\w.-]+\.(?:png|jpe?g|gif|webp)$/i.test(path)||!files.has('word/'+path))continue;
   const bytes=await files.get('word/'+path)();
   images.set(rel.getAttribute('Id'),new Blob([bytes],{type:'image/'+path.split('.').pop().toLowerCase().replace(/^jpg$/,'jpeg')}));
  }
  if(comments)for(const c of all(comments,'comment'))refs.set(attr(c,'id'),all(c,'p').map(p=>all(p,'t').map(t=>t.textContent).join('')).join('\n'));
  return {body:all(doc,'body')[0],images,refs};
 }
 const date=s=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(s));
 window.MONC_LEGACY=async({api,context={},versions=null,version=0,preview=null,student='',review=null})=>{
  if(document.querySelector('#legacyBook'))return;
  const modal=el('dialog');modal.id='legacyBook';modal.setAttribute('aria-label','승준로그북');
  const paper=el('article','lg-paper'),top=el('header','lg-head'),status=el('span','lg-status','불러오는 중');
  const close=click('‹',leave,'lg-close');close.setAttribute('aria-label','로그북 닫기');
  const save=click('저장',()=>flush(),'lg-save');save.disabled=true;
  status.setAttribute('role','status');
  top.append(close,el('strong','','승준로그북'),status,save);
  const bar=el('div','lg-bar'),picker=el('select');picker.setAttribute('aria-label','주차 선택');
  const alert=el('div','lg-alert');alert.setAttribute('role','alert');alert.hidden=true;
  modal.append(top,bar,alert,paper);document.body.append(modal);modal.showModal();
  let book,part=0,timer,sending,blocked=false,loading=false;
  const dirty=new Set(),urls=[],pages=[],anchors=new Map();
  const warn=e=>{if(dirty.size){e.preventDefault();e.returnValue=''}};
  window.addEventListener('beforeunload',warn);
  modal.oncancel=e=>{e.preventDefault();leave()};
  async function leave(){
   if(dirty.size&&!(await flush())&&!confirm('저장하지 못한 글을 버리고 닫을까요?'))return;
   clearTimeout(timer);window.removeEventListener('beforeunload',warn);
   modal.close();modal.remove();urls.forEach(u=>URL.revokeObjectURL(u));
  }
  async function flush(){
   clearTimeout(timer);
   if(sending)return sending;
   if(blocked||!dirty.size)return !dirty.size;
   sending=(async()=>{
    status.textContent='저장 중';save.disabled=true;
    try{
     while(dirty.size){
      const anchor=dirty.values().next().value,{value,revision}=book.notes[anchor];
      const result=await api('legacy_write',{source:book.source,anchor,value,revision});
      if(!result?.revision)throw Error('session');
      book.notes[anchor].revision=result.revision;
      if(value===book.notes[anchor].value)dirty.delete(anchor);
     }
     status.textContent='저장됨';alert.hidden=true;return true;
    }catch(e){
     blocked=/conflict/.test(e.message);
     status.textContent='미저장';alert.hidden=false;
     alert.textContent=blocked?'다른 화면에서 먼저 저장했습니다. 작성한 글을 복사한 후 다시 열어 주세요.':'저장하지 못했습니다. 연결과 수강 기간을 확인하고 저장을 다시 눌러 주세요.';
     return false;
    }
   })();
   try{return await sending}finally{sending=null;save.disabled=blocked||!dirty.size}
  }
  function field(host,key,blank=false){
   if(!book.editable){
    if(book.notes[key]?.value)host.append(el('div','lg-written',book.notes[key].value));
    return;
   }
   const note=book.notes[key]??={value:'',revision:0};
   const btn=click(blank?'＋ 작성':'＋',()=>edit(true),'lg-add');
   btn.setAttribute('aria-label','여기서 이어 쓰기');
   if(!blank)host.classList.add('lg-inline');
   const edit=focus=>{
    if(host.querySelector(':scope > textarea'))return;
    const area=el('textarea');area.maxLength=12000;area.rows=2;area.value=note.value;
    area.placeholder='여기에 작성하세요';area.setAttribute('data-anchor',key);area.setAttribute('aria-label','이어서 작성 '+key);
    const grow=()=>{area.style.height='auto';area.style.height=Math.max(84,area.scrollHeight+6)+'px'};
    area.oninput=()=>{grow();note.value=area.value;dirty.add(key);status.textContent='편집 중';save.disabled=blocked;
     clearTimeout(timer);timer=setTimeout(flush,700)};
    area.onblur=()=>{if(dirty.size)flush()};
    host.classList.remove('lg-inline');btn.replaceWith(area);if(focus){grow();area.focus()}else requestAnimationFrame(grow);
   };
   host.append(btn);anchors.set(key,()=>{if(note.value)edit(false)});
  }
  function paragraph(p){
   const out=el('div','lg-para');
   for(const run of all(p,'r')){
    const span=el('span');
    if(all(run,'b').some(n=>attr(n,'val')!=='0'&&attr(n,'val')!=='false'))span.style.fontWeight='700';
    const color=attr(all(run,'color')[0],'val');
    if(/^[0-9a-f]{6}$/i.test(color)&&parseInt(color.slice(2,4),16)<170)span.style.color='#'+color;
    for(const x of run.children){
     if(x.localName==='t')span.append(x.textContent);
     if(x.localName==='br')span.append('\n');
     if(x.localName==='tab')span.append('\t');
     if(x.localName==='drawing'){
      const blob=images.get(all(x,'blip')[0]?.getAttribute('r:embed'));
      if(!blob)continue;
      const img=el('img'),box=el('span','lg-photo'),crop=all(x,'srcRect')[0];
      const a=k=>Number(crop?.getAttribute(k)||0)/100000;
      img.src=URL.createObjectURL(blob);urls.push(img.src);img.alt='과제북 자료';
      const h=1-a('t')-a('b'),w=1-a('l')-a('r');
      if(h>0&&w>0){img.style.width=100/w+'%';img.style.clipPath='inset('+['t','r','b','l'].map(k=>100*a(k)+'%').join(' ')+')';
       img.onload=()=>{box.style.aspectRatio=(img.naturalWidth*w)+'/'+(img.naturalHeight*h);img.style.transform='translate(-'+100*a('l')+'%,-'+100*a('t')+'%)'};}
      box.append(img);span.append(box);
     }
     if(x.localName==='commentReference'){
      const id=attr(x,'id');if(refs.has(id)){span.append(el('span','lg-comment','댓글 · '+refs.get(id)));used.add(id)}
     }
    }
    if(span.childNodes.length)out.append(span);
   }
   return out;
  }
  const used=new Set();let images,refs;
  function layout(body){
   let page,pi=0,ci=0,feedback=false;
   const start=title=>{page=el('section','lg-unit');pages.push(page);picker.add(new Option(title,String(pages.length-1)))};
   for(const x of body.children){
    if(x.localName==='p'){
     const node=paragraph(x),t=node.textContent.trim(),key='p'+(++pi);
     if(!t&&!node.querySelector('img'))continue;
     const head=t.match(/^(1주차\s*(?:-|스피치)|2주차\s*객실|3주차\s*(?:필수|객실)|4주차\s*중간|5\s*[-~·–,]\s*6주차|7주차\s*항공|8주차\s*최종)/);
     if(head){
      start(t.slice(0,46));node.classList.add('lg-heading');
     }else if(!page)start('개강 전 준비');
     const label=t.replace(/\s/g,'');
     feedback=/^(선생님|강사)피드백/.test(label);
     if(feedback)node.classList.add('lg-feedback');
     const next=x.nextElementSibling;
     if(!head&&t&&!feedback&&t!=='MONC 정규반'&&next?.localName!=='tbl'&&!/^\(꼭/.test(next?.textContent?.trim()||''))field(node,key);
     page.append(node);
    }else if(x.localName==='tbl'){
     if(!page)start('개강 전 준비');
     const wrap=el('div','lg-table'),table=el('table');
     for(const row of children(x,'tr')){
      const tr=table.insertRow(),cells=children(row,'tc');
      for(const cell of cells){
       const td=tr.insertCell(),key='c'+(++ci);
       td.colSpan=Number(attr(all(cell,'gridSpan')[0],'val'))||1;
       for(const p of all(cell,'p')){
        const para=paragraph(p);if(para.textContent.trim()||para.querySelector('img'))td.append(para);
       }
       if(!feedback&&(!td.childNodes.length||cells.length===1||td.cellIndex>0||td.textContent.length>20))field(td,key,!td.childNodes.length);
      }
     }
     wrap.append(table);page.append(wrap);feedback=false;
    }
   }
   for(const [id,text] of refs)if(!used.has(id))page.append(el('div','lg-comment','댓글 · '+text));
  }
  async function draw(index){
   if(dirty.size&&!await flush()){picker.value=String(part);return}
   part=index;picker.value=String(part);paper.replaceChildren(pages[index]);
   for(const open of anchors.values())open();
   const footer=el('div','lg-footer');
   if(index>0)footer.append(click('‹ 이전',()=>draw(index-1)));
   if(index+1<pages.length)footer.append(click('다음 ›',()=>draw(index+1)));
   paper.append(footer);modal.scrollTop=0;
   requestAnimationFrame(()=>paper.querySelectorAll('textarea').forEach(n=>{n.style.height='auto';n.style.height=n.scrollHeight+6+'px'}));
  }
  const change=async options=>{
   if(loading||dirty.size&&!await flush())return false;
   await leave();
   if(!modal.isConnected)await window.MONC_LEGACY(options);
   return true;
  };
  try{
   loading=true;
   if(!preview&&!versions)versions=await api('drive_shelf',context).catch(()=>null);
   if(!modal.isConnected)return;
   if(!preview&&!versions?.length&&Object.keys(context).length){
    status.textContent='';save.hidden=true;
    paper.append(el('h2','',student||'승준로그북'),el('p','',versions?'아직 연결된 과제북이 없습니다.':'과제북 열람 권한이나 연결 상태를 확인해 주세요.'));
    if(review&&versions)paper.append(click('원본 대조하기',async()=>{await leave();review()}));
    return;
   }
   const selected=versions?.[version];
   book=preview?await api('drive_preview',{id:preview.id}):selected?await api('drive_read',{...context,source:selected.source}):await api('legacy_read',{});
   if(!modal.isConnected)return;
   if(!book)throw Error('missing');
   if(!book.editable&&!book.readonly){
    status.textContent='내 기록';save.hidden=true;bar.hidden=true;
    paper.append(el('h2','','내가 이어 쓴 글'));
    for(const n of Object.values(book.notes))if(n.value)paper.append(el('p','lg-para',n.value));
    return;
   }
   const loaded=await unpack(book.file);
   if(!modal.isConnected)return;
   images=loaded.images;refs=loaded.refs;layout(loaded.body);
   if(!pages.length)throw Error('empty');
   status.textContent=book.editable?'자동 저장':'읽기 전용';save.hidden=!book.editable;
   picker.onchange=()=>draw(Number(picker.value));
   if(student||preview)bar.append(el('strong','lg-who',student||preview.name));
   if(versions?.length>1){
    const choice=el('select');choice.setAttribute('aria-label','과제북 버전');
    versions.forEach((v,i)=>choice.add(new Option((i===0?'최신 · ':v.drive?'이전 · ':'기존 이관본 · ')+date(v.date)+(v.notes?' · 홈페이지 글 '+v.notes+'건':''),i)));
    choice.value=String(version);
    choice.onchange=async()=>{
     const target=Number(choice.value);choice.disabled=true;
     if(!await change({api,context,versions,version:target,student,review})){choice.disabled=false;choice.value=String(version)}
    };
    bar.append(choice);
    const written=versions.findIndex((v,i)=>i!==version&&v.notes>0);
    if(written!==-1)bar.append(click('홈페이지에 쓴 글 '+versions[written].notes+'건 보기',()=>change({api,context,versions,version:written,student,review}),'lg-jump'));
   }else if(preview||selected)bar.append(el('small','',date((preview||selected).date)+' · '+(preview?'보관 원본':'과제북')));
   if(review)bar.append(click('다른 원본 확인',async()=>{await leave();review()},'lg-jump'));
   const writtenNotes=Object.values(book.notes).filter(n=>n.value?.trim());
   if(writtenNotes.length){
    const list=el('details','lg-history');
    list.append(el('summary','','홈페이지에 쓴 글 모아보기 · '+writtenNotes.length+'건'));
    for(const n of writtenNotes)list.append(el('p','lg-written',n.value));
    bar.append(list);
   }
   bar.append(picker,el('small','',book.editable?'기존 글과 피드백은 그대로 두고 ＋로 이어 쓰세요.':'기존 글과 피드백을 원본 순서대로 표시합니다.'));
   loading=false;
   await draw(0);
  }catch{
   status.textContent='';bar.hidden=true;save.hidden=true;
   paper.append(el('p','','과제북을 열지 못했습니다. 수강 기간과 브라우저 연결을 확인해 주세요.'));
  }
 };
 // 원본 목록은 오너에게만 반환한다. 단순 열람으로 학생 계정을 연결하지 않는다.
 window.MONC_BOOK_ARCHIVE=async({api,member=null,done})=>{
  if(document.querySelector('#lgArchive'))return;
  const modal=el('dialog');modal.id='lgArchive';modal.setAttribute('aria-label','과제북 원본 보관함');
  const head=el('header'),list=el('div','lg-rows'),info=el('p'),search=el('input'),scope=el('select');
  const close=()=>{modal.close();modal.remove()};
  head.append(el('strong','',member?member.name+' · 원본 대조':'과제북 원본 보관함'),click('닫기',close));
  search.type='search';search.placeholder='학생 이름 검색';search.setAttribute('aria-label',search.placeholder);
  scope.setAttribute('aria-label','원본 연결 상태');
  for(const [i,t] of ['전체 원본','미연결','연결됨'].entries())scope.add(new Option(t,i));
  const filters=el('div','lg-filters');filters.append(search,scope);
  if(member)search.hidden=true;
  modal.append(head,filters,info,list);document.body.append(modal);modal.showModal();
  modal.oncancel=e=>{e.preventDefault();close()};info.textContent='원본 목록을 확인하고 있습니다.';
  try{
   const docs=await api('drive_inventory',{});if(!Array.isArray(docs))throw Error();
   const render=()=>{
    const filtered=docs.filter(v=>(member?v.name===member.name:v.name.includes(search.value.trim()))&&
     (scope.value==='0'||v.linked===(scope.value==='2')));
    info.textContent=filtered.length+'개 · 수정일순 · '+(member?'학생과 원본이 일치할 때만 연결하세요.':'미연결 자료는 학생에게 보이지 않습니다.');
    list.replaceChildren();
    for(const v of filtered){
     const row=el('div','lg-entry'),label=el('div');
     label.append(el('strong','',v.title.replace(/\.docx$/i,'')),el('small','',date(v.date)+' · '+v.size.toLocaleString('ko-KR')+'자 · '+(v.linked?'연결됨':'미연결')));
     const open=click('원본 보기',()=>window.MONC_LEGACY({api,preview:v}));
     row.append(label,open);
     if(member&&!v.linked){
      const attach=click('연결',async()=>{
       if(!confirm(member.name+' 님의 과제북이 맞나요?\n'+v.title+' · '+date(v.date)+'\n연결하면 이 학생과 열람 권한이 있는 담당자가 원문을 볼 수 있습니다. 기존 기록은 유지됩니다.'))return;
       attach.disabled=true;
       try{
        const r=await api('drive_attach',{id:v.id,member:member.id,confirm:member.name});
        if(!r?.ok)throw Error();
        v.linked=true;render();done?.();
       }catch{attach.disabled=false;info.textContent='연결할 수 없습니다. 학생 본인 인증과 승인 상태, 다른 계정 연결 여부를 확인하세요.'}
      },'lg-link');
      row.append(attach);
     }
     list.append(row);
    }
   };
   search.oninput=scope.onchange=render;render();
  }catch{info.textContent='원본 보관함을 열 수 없습니다. 오너 계정과 연결 상태를 확인하세요.'}
 };
})();
