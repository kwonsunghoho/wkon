// 공통 로고가 들어간 발급본에 수강자 표시를 더한다. 원본과 회원 정보는 저장하지 않는다.
import {PDFDocument} from './vendor/pdf-lib/pdf-lib.esm.min.js';
export async function stampedFile(url,label,signal){
 const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
 if(!response.ok)throw Error('pdf_fetch_failed');
 const pdf=await PDFDocument.load(await response.arrayBuffer(),{updateMetadata:false});
 const canvas=document.createElement('canvas');
 canvas.width=660;canvas.height=58;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='rgba(255,255,255,.82)';ctx.fillRect(0,0,660,58);
 ctx.fillStyle='#485367';ctx.font='500 34px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
 ctx.fillText('MONC   /   '+label,330,29,640);
 const mark=await pdf.embedPng(canvas.toDataURL('image/png'));
 for(const page of pdf.getPages()){
  const {x,y,width}=page.getCropBox(),w=Math.min(142,width*.46);
  page.drawImage(mark,{x:x+width-w-5,y:y+3,width:w,height:w*58/660});
 }
 const bytes=await pdf.save({useObjectStreams:false,objectsPerTick:150});
 if(signal?.aborted)throw Error('closed');
 const href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
 setTimeout(()=>URL.revokeObjectURL(href),120000);
 return href;
}
