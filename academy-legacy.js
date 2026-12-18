// 이관된 본인 과제북만 화면에서 읽는다. 외부 관계와 문서 스크립트는 실행하지 않는다.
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
   if(!/^media\/[\w.-]+\.png$/i.test(path))continue;
   const bytes=await files.get('word/'+path)();
   images.set(rel.getAttribute('Id'),new Blob([bytes],{type:'image/png'}));
  }
  if(comments)for(const c of all(comments,'comment'))refs.set(attr(c,'id'),all(c,'p').map(p=>all(p,'t').map(t=>t.textContent).join('')).join('\n'));
  return {body:all(doc,'body')[0],images,refs};
 }
 window.MONC_LEGACY=async({api})=>{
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
  let book,part=0,timer,sending,blocked=false;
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
  try{
   book=await api('legacy_read',{});
   if(!modal.isConnected)return;
   if(!book)throw Error('missing');
   if(!book.editable){
    status.textContent='내 기록';save.hidden=true;bar.hidden=true;
    paper.append(el('h2','','내가 이어 쓴 글'));
    for(const n of Object.values(book.notes))if(n.value)paper.append(el('p','lg-para',n.value));
    return;
   }
   const loaded=await unpack(book.file);
   if(!modal.isConnected)return;
   images=loaded.images;refs=loaded.refs;layout(loaded.body);
   if(!pages.length)throw Error('empty');
   status.textContent='자동 저장';picker.onchange=()=>draw(Number(picker.value));
   bar.append(picker,el('small','','기존 글과 피드백은 그대로 두고 ＋로 이어 쓰세요.'));
   await draw(0);
  }catch{
   status.textContent='';bar.hidden=true;save.hidden=true;
   paper.append(el('p','','과제북을 열지 못했습니다. 수강 기간과 브라우저 연결을 확인해 주세요.'));
  }
 };
})();
