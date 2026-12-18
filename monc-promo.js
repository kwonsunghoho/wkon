// 원본을 통째로 제외하고 검증된 항공사와 전형만 새 이미지에 조판한다.
window.MoncPromo=(()=>{
 const $=s=>document.createElement(s);
 async function card(name,stage){
  const logo=new Image();logo.src='images/MONC_Logo_Full_Package/assets/master/monc-wordmark-native-transparent.png';
  await Promise.all([document.fonts.ready,logo.decode()]);
  const el=$('canvas');el.width=1080;el.height=1350;el.style.cssText='display:block;width:100%;max-width:405px;margin:16px auto;border-radius:14px';
  const c=el.getContext('2d');
  const ink='#0b2244',blue='#214b80',yellow='#ffda55';
  function label(t,x,y,size,color,weight=700){
   c.fillStyle=color;c.font=weight+' '+size+'px Pretendard, "Malgun Gothic", sans-serif';c.fillText(t,x,y,896);
  }
  c.fillStyle=ink;c.fillRect(0,0,1080,1350);
  c.fillStyle='#f6f8fb';c.fillRect(0,0,1080,192);
  c.drawImage(logo,82,58,242,242*logo.height/logo.width);
  label('MONC   /   CREW NEWS',610,115,32,blue);
  c.strokeStyle=blue;c.lineWidth=2;
  for(let i=0;i<6;i++){c.beginPath();c.arc(1080,1060,245+44*i,0,Math.PI*2);c.stroke();}
  label('CONGRATULATIONS',84,343,36,yellow);
  label(name,80,533,113,'white',800);label(stage+' 합격',80,676,106,'white',800);
  label('진심으로 축하합니다',80,823,66,yellow);
  c.setLineDash([14,13]);c.beginPath();c.moveTo(84,1084);c.lineTo(995,1084);c.strokeStyle='#90a7c6';c.stroke();
  label('MONC',84,1217,52,'white',800);label('monc.ai.kr',755,1217,36,'white',500);
  return el;
 }
 async function mount(root,r,air,stages,stage){
  const panel=$('div');root.append(panel);
  try{
   const chosen=stages.find(s=>s.name===stage);
   const {data:d,error}=await MONC.sb.rpc('monc_hub_api',{action:'proofs',p:{round:r.id,stage}});
   if(error||!d||!panel.isConnected)return;
   const info=$('p');info.textContent='판독 검증 중 · 관리자 확인 '+d.count+'건 / 자동 판독 후보 중 일정까지 일치 '+d.matched+'건 (후보 '+d.candidates+'건)';
   panel.append(info);
   if(!stage){info.append(' · 전형을 선택하면 인증된 합격 소식을 만들 수 있습니다.');return;}
   if(!chosen||!air||!d.verified)return;
   const safe=stage.replace(/\s+/g,'').match(/^(?:서류(?:전형|접수)?|영상(?:면접)?|실무(?:면접)?|임원(?:면접)?|최종(?:면접)?|[1-5]차(?:면접)?|영어면접|화상면접|체력검사|인성검사)$/);
   if(!safe)return;
   const gen=$('button');gen.type='button';gen.textContent='합격 소식 이미지 만들기';panel.append(gen);
   gen.onclick=async()=>{
    gen.disabled=true;
    try{
     const el=await card(air,stage==='서류 접수'?'서류 전형':stage);
     const label=$('label'),check=$('input');label.className='fl-check';check.type='checkbox';
     label.append(check,' 원본과 개인정보가 제외된 결과물과 홍보 이용 근거를 확인했습니다.');
     const btn=$('button');btn.type='button';btn.disabled=true;btn.textContent='검토한 PNG 저장';
     check.onchange=()=>btn.disabled=!check.checked;
     btn.onclick=()=>{if(!check.checked)return;const a=$('a');a.download='MONC-pass.png';a.href=el.toDataURL();a.click();};
     panel.append(el,label,btn);
    }catch{gen.textContent='이미지 다시 만들기';gen.disabled=false;}
   };
  }catch{panel.textContent='판독 통계를 불러오지 못했습니다.';}
 }
 return {mount};
})();
