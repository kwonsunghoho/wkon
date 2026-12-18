// OCR 원문 전체를 보관하지 않는다. 날짜·시각은 면접이나 집결에 명시적으로 연결된 한 건만 제안한다.
function unique(values){
 const all=Array.from(new Set(values));
 return all.length===1?all[0]:undefined;
}
export function readFields(raw,carriers,stages){
 const text=raw.normalize('NFKC').replace(/[ \t]+/g,' ');
 const lines=text.split('\n').map(x=>x.trim());
 const compact=text.replace(/\s+/g,'');
 const find=items=>unique(items.filter(x=>compact.includes(x.replace(/\s+/g,''))));
 const airline=find(carriers),stage=find(stages);
 const result=/불합격|미합격|합격하지|탈락/.test(compact)?'불합격':/합격을축하|합격하셨|최종합격|전형합격|합격입니다/.test(compact)?'합격':undefined;
 const interview={};
 for(const line of lines){
  if(!/면\s*접|집\s*결|일\s*시|입\s*실/.test(line)||/마감|발표/.test(line))continue;
  const dt=line.match(/(20\d\d)\s*[.년/-]\s*(\d{1,2})\s*[.월/-]\s*(\d{1,2})/);
  if(dt){
   const d=dt[1]+'-'+dt[2].padStart(2,'0')+'-'+dt[3].padStart(2,'0');
   if(!isNaN(Date.parse(d))&&new Date(d).toISOString().startsWith(d))(interview.day??=[]).push(d);
  }
  const t=line.match(/(오전|오후)?\s*(\d{1,2})\s*[:시]\s*([0-5]\d)/);
  if(t&&Number(t[2])<24){
   let h=+t[2];if(t[1])h=(h%12)+(t[1]==='오후'?12:0);
   (interview.time??=[]).push(String(h).padStart(2,'0')+':'+t[3]);
  }
 }
 const place=unique(lines.map(x=>x.match(/장\s*소\s*[:：-]\s*([^|]{2,70})/)?.[1]).filter(Boolean));
 const team=unique([...compact.matchAll(/([A-Z]|\d{1,3})조/g)].map(m=>m[1]+'조'));
 return {airline,stage,result,interview:{day:unique(interview.day||[]),time:unique(interview.time||[]),place,team}};
}
const asset=file=>new URL('./vendor/flight-ocr/'+file,import.meta.url).href;
async function recognize(canvas){
 if(!window.Tesseract)await new Promise((ok,fail)=>{
  const script=document.createElement('script');script.src=asset('tesseract.min.js');
  script.onload=ok;script.onerror=fail;document.head.append(script);
 });
 const worker=await window.Tesseract.createWorker(['kor','eng'],1,{
  workerPath:asset('worker.min.js'),langPath:asset('.'),corePath:asset('tesseract-core-lstm.wasm.js'),workerBlobURL:false,
  errorHandler:()=>{}
 });
 try{
  await worker.setParameters({tessedit_pageseg_mode:'6'});
  return (await worker.recognize(canvas)).data.text;
 }finally{await worker.terminate();}
}
export async function extract(file,carriers,stages){
 if(!file||file.size>15*1024*1024||!/^image\/(jpeg|png|webp)$/.test(file.type))throw Error('bad_image');
 const bmp=await createImageBitmap(file);
 const scale=Math.min(2,2200/Math.max(bmp.width,bmp.height));
 const canvas=document.createElement('canvas');canvas.width=bmp.width*scale;canvas.height=bmp.height*scale;
 const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bmp,0,0,canvas.width,canvas.height);bmp.close();
 let jpeg;
 for(const quality of [.9,.75,.55,.35]){
  jpeg=canvas.toDataURL('image/jpeg',quality).split(',')[1];
  if(jpeg.length<2000000)break;
 }
 if(!jpeg||jpeg.length>=2000000)throw Error('bad_image');
 let timer;
 try{
  const raw=await Promise.race([recognize(canvas).catch(()=>''),new Promise(ok=>{timer=setTimeout(()=>ok(''),30000);})]);
  return {jpeg,...readFields(raw,carriers,stages)};
 }finally{clearTimeout(timer);}
}
