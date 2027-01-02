// 합격 표시는 서버가 승인한 전형만 사용한다. 신청서의 진출 단계나 글 내용으로 추론하지 않는다.
window.MoncPass = (() => {
  const finalStage='최종면접';
  const label=stage=>stage===finalStage?'최종합격':stage+' 합격';
  const icons={
    최종면접:'<path fill="#874600" d="M6 13h12l3 10-5-1.9-2.4 2.8-1.6-6-1.6 6L8 21.1 3 23z"/><circle cx="12" cy="9.5" r="9" fill="#ffdf69" stroke="#844308"/><circle cx="12" cy="9.5" r="7.2" fill="#8b4900"/><path d="m12 3.6 1.82 3.67 4.06.59-2.94 2.87.7 4.04L12 12.86l-3.64 1.91.7-4.04-2.94-2.87 4.06-.59Z" fill="#fff0a1"/>',
    영상면접:'<rect x="1" y="4" width="16.6" height="16" rx="4.5"/><path d="M19 9.15 22.2 7c.8-.54 1.45-.07 1.45.8v8.4c0 .88-.75 1.28-1.45.8L19 14.85Z"/><path d="m5.2 12.1 2.7 2.55L13.3 9" class="tick"/>',
    임원면접:'<path fill-rule="evenodd" d="M7 6V4a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2h2.5A3.5 3.5 0 0 1 23 9.5v8a3.5 3.5 0 0 1-3.5 3.5h-15A3.5 3.5 0 0 1 1 17.5v-8A3.5 3.5 0 0 1 4.5 6H7zm2.5 0h5V4.5h-5z"/><path d="m8 13.5 2.7 2.6 5.4-5.5" class="tick"/>',
    토론면접:'<path d="M5 2.5h14a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4H9l-5.5 3v-3.3A4 4 0 0 1 1 15.5v-9a4 4 0 0 1 4-4Z"/><path d="m7.8 11 2.8 2.7 5.7-5.8" class="tick"/>'
  };
  const stages=Object.keys(icons);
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
  function selected(stage){
    const clean=String(stage).replace(/\s/g,'');
    return clean==='최종합격'?finalStage:stages.find(name=>name+'합격'===clean)||'';
  }
  return {stages,marks,author,selected,label,finalStage};
})();
