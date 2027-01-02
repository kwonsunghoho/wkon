// 합격 표시는 서버가 승인한 전형만 사용한다. 신청서의 진출 단계나 글 내용으로 추론하지 않는다.
window.MoncPass = (() => {
  const finalStage='최종면접';
  const stages=[finalStage,'임원면접','영상면접','토론면접'];
  // 기존 인증과 대표 선택은 같은 키를 유지하고 화면에서만 통합 명칭을 쓴다.
  const name=stage=>stage==='토론면접'?'토론&실무면접':stage;
  const label=stage=>stage===finalStage?'최종합격':name(stage)+' 합격';
  const proofText=text=>text?.replace(/^토론면접 합격(?=이 인증됐어요$|$)/,label('토론면접'));
  const icons={
    최종면접:'<path fill="#874600" d="M6 13h12l3 10-5-1.9-2.4 2.8-1.6-6-1.6 6L8 21.1 3 23z"/><circle cx="12" cy="9.5" r="9" fill="#ffdf69" stroke="#844308"/><circle cx="12" cy="9.5" r="7.2" fill="#8b4900"/><path d="m12 3.6 1.82 3.67 4.06.59-2.94 2.87.7 4.04L12 12.86l-3.64 1.91.7-4.04-2.94-2.87 4.06-.59Z" fill="#fff0a1"/>',
    영상면접:'<rect x="1" y="4" width="16.6" height="16" rx="4.5"/><path d="M19 9.15 22.2 7c.8-.54 1.45-.07 1.45.8v8.4c0 .88-.75 1.28-1.45.8L19 14.85Z"/><path d="m5.2 12.1 2.7 2.55L13.3 9" class="tick"/>',
    임원면접:'<circle cx="12" cy="5" r="3.4"/><circle cx="4.2" cy="7.3" r="2.65"/><circle cx="19.8" cy="7.3" r="2.65"/><path d="M.8 15v-.6c0-2.3 2.6-3.9 5-3.1A7.8 7.8 0 0 0 5 15zm6 0v-.6a5.2 5.2 0 0 1 10.4 0v.6zm12.2 0a7.8 7.8 0 0 0-.8-3.7c2.4-.8 5 .8 5 3.1v.6zM.7 16.5h22.6v2H22v3.7H2v-3.7H.7z"/>',
    토론면접:'<circle cx="5" cy="12.25" r="3.4"/><circle cx="19" cy="12.25" r="3.4"/><path d="M.4 22v-.7a4.75 4.75 0 0 1 9.5 0v.7zm13.7 0v-.7a4.75 4.75 0 0 1 9.5 0v.7zM7 1.6h10a1.8 1.8 0 0 1 1.8 1.8v2.2a1.8 1.8 0 0 1-1.8 1.8h-2L12 11 9 7.4H7a1.8 1.8 0 0 1-1.8-1.8V3.4A1.8 1.8 0 0 1 7 1.6Z"/>'
  };
  function marks(values){
    if(!Array.isArray(values))return '';
    return stages.filter(stage=>values.includes(stage)).map(stage=>
      `<button type="button" class="cm-pass" data-pass="${stage}" aria-label="${label(stage)} 인증 안내" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true">${icons[stage]}</svg>${label(stage)}</button>`
    ).join('');
  }
  function author(html,values){
    const badges=marks(values);
    return badges?`<span class="cm-pass-author">${html}${badges}</span>`:html;
  }
  function valid(values){
    return Array.isArray(values)?Array.from(new Set(values.filter(s=>stages.includes(s)))):[];
  }
  function chip(s){
    return stages.includes(s)?`<span class="cm-pass" data-pass="${s}"><svg viewBox="0 0 24 24" aria-hidden="true">${icons[s]}</svg>${label(s)}</span>`:'';
  }
  function byline(html,values){
    const list=valid(values);
    if(list.length<2)return author(html,list);
    return `<span class="cm-pass-author">${html}<span class="cm-featured">${marks(list.slice(0,1))}<button type="button" class="cm-pass-more" data-passes="${list.join(',')}" aria-label="합격 배지 ${list.length}개 모두 보기" aria-haspopup="dialog">+${list.length-1}</button></span></span>`;
  }
  function picker(values){
    const list=valid(values);
    return `<p class="cm-help">게시글과 댓글에 표시할 배지 하나를 선택하세요. 프로필에는 모든 배지가 표시됩니다.</p>
      <fieldset class="cm-feature-options"><legend class="cm-sr-only">대표 배지</legend>${stages.filter(s=>list.includes(s)).map(s=>
      `<label><input type="radio" name="stage" value="${s}" required ${s===list[0]?'checked':''}>${chip(s)}</label>`).join('')}</fieldset>`;
  }
  function selected(stage){
    const clean=String(stage).replace(/\s/g,'');
    return clean==='최종합격'?finalStage:stages.find(s=>s+'합격'===clean||name(s)+'합격'===clean)||'';
  }
  return {stages,name,proofText,marks,author,selected,label,finalStage,byline,valid,chip,picker};
})();
