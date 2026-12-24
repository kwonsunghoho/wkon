/* 발표용 요약은 기기 안에서 만든다. 시연판의 핵심가치·복합어 추출을 문장 단위로 확장한다. */
window.MONC_INTERVIEW=(()=>{
  'use strict';
  const values=/\b(Professional|Responsible|Caring|Collaborative|Proactive|Challenging)\b/i;
  const action=/(확인|제공|전달|발견|점검|공유|해결|제안|개선|지원|안내|준비|실천|정리|설명|대응|관리|조율|관찰|기록|파악|방문|설계|협력|연결|변경|제작|도입|예방|기획|완성|개발|적용|운영|경청|응대|감소|증가|단축|달성|배려|보호|통역|응급처치|분석|안심|협업|해소|제시|실행|주문|도움|추천|전환|배치|참여|유지|안전)/;
  const normalize=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  function phrase(line){
    return line
      .replace(/^(?:(?:안녕하세요|저는|제가|저의|당시|이에|그때|또한|그리고|그래서|하지만|특히|이후|먼저|이를 통해|마지막으로|이 과정에서|이러한 경험을 통해|그 결과|그중|이때|한편)\s+)+/g,'')
      .replace(/\s*(?:이러한 |이런 )?(?:저의 )?(?:경험|강점|역량|장점)을 바탕으로\s*/g,' ')
      .replace(/(\d+(?:[.,]\d+)?(?:회|명|건|번|개|년|시간|개월|일))가? 넘는/g,'$1 이상')
      .replace(/(?:한 |하는 |할 |해 나가는 |해내는 )?(?:대한항공의 )?(?:객실)?\s?승무원이 되겠습니다$/,'')
      .replace(/(?:하고|해서|하여|할 수 있었습니다|할 수 있습니다|해 드렸습니다|해드렸습니다|하겠습니다|하였습니다|했습니다|하였고|했으며|하고 있습니다|해 왔습니다|합니다|하던 중|하며|하였으며|입니다|이었습니다|였습니다|이라고 생각합니다|라고 생각합니다)$/,'')
      .replace(/(?:챙겨왔습니다|챙겼습니다|챙겨 왔습니다)$/,'챙김')
      .replace(/(?:도왔습니다|도와드렸습니다)$/,'도움').replace(/드렸습니다$/,'드림')
      .replace(/찾아갔습니다$/,'찾아감').replace(/건넸습니다$/,'건넴')
      .replace(/만들었습니다$/,'만듦').replace(/보였습니다$/,'보임')
      .replace(/(?:됐습니다|되었습니다)$/,'').replace(/만에$/,'')
      .replace(/(?:일하며|근무하며)$/,' 근무')
      .replace(/(?:있다면|있을 때|이 있다면|이 있을 때|에서 근무|했을 때|했을때)$/,'')
      .replace(/(?:을|를) (?:보았습니다|봤습니다|만났습니다|보았을 때)$/,'')
      .replace(/(?:있었습니다|있습니다|없었습니다|것입니다)$/,'')
      .replace(/(?:[였었았]고|했고|하여)$/,'')
      .replace(/^(?:직접 |먼저 )?찾아가 /,'').replace(/를 했는지 /,' 여부 ')
      .replace(/\s*사람이$/,' 사람')
      .replace(/([가-힣]{2,})(?:에게|까지|을|를) (?=\S+$)/,'$1 ')
      .replace(/\s+/g,' ').trim();
  }
  function summarize(source){
    const text=source.trim().replace(/[“”‘’"']/g,'').replace(/[ \t]+/g,' ');
    const value=text.match(values)?.[0];
    const key=text.match(/(?:(?:필요한|중요한) (?:자질|역량)은|강점은|가장 중요한 것은|저의 무기는|핵심은)\s*([가-힣a-zA-Z· ]{2,15}?)(?:입니다|이라고|라고|이라 생각|입니다만|이라고 생각)/)?.[1];
    let title=value||key||'';
    const candidates=[],seen=new Set(),original=normalize(text);
    let order=0;
    for(const sentence of text.split(/(?:[.!?](?!\d)|\n|[。！？])+/)){
      const s=sentence.trim();
      if(!s||/^(안녕하세요|만나서 반갑습니다|반갑습니다|감사합니다)$/.test(s))continue;
      const pieces=s.split(/(?:,\s+|[;:→]|(?<=(?:하며|했고|했으며|였고|었고|았고|때는|있다면|한다면|때문에|했지만|지만|했는데|한 뒤|한 후|하여|해서|하자|하니|하고|였으며|통해|당시|했을 때|었을 때|았을 때))\s+)/);
      for(const part of pieces){
        const line=phrase(part.trim());
        if(title && line.toLowerCase().includes(title.toLowerCase()) && /핵심가치|닮은|닮아|자질|중요|강점/.test(line))continue;
        if(/(?:일하며| 근무하며)$/.test(part.trim())&&!/\d/.test(part))continue;
        if(!line||line.length<2||line.length>1200)continue;
        const tokens=line.split(/\s+/);
        const rank=Number(/\d/.test(line))*5+Number(action.test(line))*4+Number(/[A-Za-z]{2}|[가-힣]+항공|기내|승객|고객|결과|서비스/.test(line))*2;
        let best='',score=-Infinity;
        // 문장 안에서 수치, 행동과 그 대상을 함께 담는 완결된 어절 묶음을 고른다.
        for(let end=0;end<tokens.length;end++){
          if(/^(?:때|있다면|통해|있는|수|그|사람이|경우|제가|저는|또는|것|했던|있어|위해|때문에|가장|한|직접|않은|대한|따라|하게|먼저)$/.test(tokens[end])||
            /(?:하는|되는|적인|하던|위한|했던|하지|하면|했고|에서의|보다|하러|하지는|으로|해온|으로써|면서|라면|싶다|하게|항공의|있는|어떤|넘는|으로서|것입니다|습니다|있었|합니다)$/.test(tokens[end]))continue;
          for(let start=end;start>=0;start--){
            const part=tokens.slice(start,end+1).join(' ');
            if(part.length>20)break;
            if(part.length<2||/^(?:저는|제가|그|이를|것|있다면|정말|다른|한편|통해|또|그리고|매우|수|가장|그런|더|해|있는|그렇게|할|같이|하게|않는|않은|못하는|때|넘는|직접적인|제|많은|수많은)(?: |$)/.test(part))continue;
            if(title && part.toLowerCase().includes(title.toLowerCase()))continue;
            const compact=part.replace(/(?<=[가-힣]{2})(이|가)$/,'').replace(/(?:에서|에게|으로|에서의|의|을|를|은|는)$/,'');
            if(compact.length<2||/(?:했|었|았|였|중|물었|으며|했고|이며|하고|하였|이며|되었|입니|하였습니)$/.test(compact)||/^(?:대한항공|핵심가치|가치|자기소개|대한항공의 핵심가치 중|생각|고객|필요|제일|경험|자질|닮아|닮아 있|중|사람|일|중요|있|있다|없|근무)$/.test(compact))continue;
            const weight=Number(/\d/.test(part))*10+Number(action.test(tokens[end]))*7
              +Number(end===tokens.length-1)*4+Number(start===0)*1.5+Math.min(4,end-start)*1.7
              -Number(/(?:있다면|있는 경우|가장|대한항공의 핵심가치|닮아|했습니다|이라고|생각합니다|할 수|저의|없었)/.test(part))*12;
            if(weight>score){score=weight;best=compact;}
          }
        }
        if(best && score>0 && !seen.has(normalize(best))){
          seen.add(normalize(best));
          candidates.push({text:best,order:order++,rank:rank+Math.min(score/3,6)});
        }
      }
    }
    if(!title){
      const headline=candidates.find(c=>c.text.length<=16 && !/\d/.test(c.text));
      if(headline && candidates.length>3)title=headline.text;
    }
    const usable=candidates.filter(c=>c.text!==title && normalize(c.text)!==original);
    if(usable.length){usable[0].rank+=3;usable[usable.length-1].rank+=4;}
    const points=usable.sort((a,b)=>b.rank-a.rank).slice(0,5).sort((a,b)=>a.order-b.order).map(c=>c.text);
    return {title,points};
  }

  // 제공된 시연판의 주제만 사용한다. 원문 질문지와 학원 교재는 공개 페이지에 싣지 않는다.
  const topics=['객실승무원에게 필요한 자질','기내 와이파이 서비스 제안','대한항공 뉴스룸 소식','기내 환경보호 아이디어','직접 입력'];
  const questions=['어떤 자질이 필요한지 경험을 들어 설명해 주세요.','기내 인터넷으로 어떤 서비스를 제공하고 싶나요?','기억에 남은 뉴스룸 소식과 그 이유는 무엇인가요?','승무원으로서 실천할 기내 환경보호 방안은 무엇인가요?',''];
  const prompt='핵심가치로 소개하는 나';
  function parse(raw){
    try{
      const d=JSON.parse(raw);
      if(d?.format==='interview-v1' && [d.common,d.choice,d.q1,d.q2].every(v=>typeof v==='string'))return d;
    }catch{}
    return {common:raw||'',choice:'',q1:prompt,q2:questions[0]};
  }
  function readback(raw,esc){
    const d=parse(raw);
    return [d.q1,d.common,d.q2,d.choice].map(esc).join('\n\n');
  }
  function form(pair,raw,esc){
    const data=parse(raw);
    const editor=(i,name,question,answer)=>`<div class="wi-answer-field">
      <div class="wi-line"><label for="${i?'wiSecond':pair?'wiFirst':'acBody'}">${name}</label><small>나만 보기</small></div>
      ${i?`<select id="wiTopics" aria-label="선택 문항 주제">${topics.map(t=>`<option>${t}</option>`).join('')}</select>`:''}
      ${pair?`<textarea class="wi-question" id="wiQ${i}" rows="${i?2:1}" aria-label="${name} 질문" maxlength="100" placeholder="질문을 입력하세요">${esc(question)}</textarea>`:''}
      <textarea id="${i?'wiSecond':pair?'wiFirst':'acBody'}" rows="4" maxlength="${pair?13000:30000}" placeholder="${i?'선택 문항 답변':'자기소개 원고'}을 붙여 넣어 주세요.">${esc(answer)}</textarea>
    </div>`;
    return `<div id="wiScriptPanel">
      ${pair?`<textarea id="acBody" hidden>${esc(raw)}</textarea><small>대한항공 2026년 하반기 · 질문은 수정할 수 있어요.</small>`:''}
      ${editor(0,pair?'01 공통 문항 · 자기소개':'자기소개 원고',data.q1,pair?data.common:raw)}
      ${pair?editor(1,'02 선택 문항',data.q2,data.choice):''}
      <small id="acSaveStatus" role="status">원고는 비공개로 자동 저장돼요.</small>
      <div class="wi-line wi-heading"><strong>발표 요약</strong><button id="wiSummarize">다시 요약</button></div>
      <small>촬영할 때는 제목과 핵심 구절만 보여요. 문항마다 3~5개를 확인해 주세요.</small>
      <div id="wiOutline">${Array.from({length:pair?2:1},(_,i)=>`<div>
        ${pair?`<b>${i?'02 선택 문항':'01 자기소개'}</b>`:''}
        <input aria-label="${i+1}번 핵심 제목" maxlength="16" placeholder="핵심 제목" class="wi-key">
        ${Array.from({length:5},(_,n)=>`<input aria-label="${i+1}번 핵심 구절 ${n+1}" maxlength="20" placeholder="핵심 구절 ${n+1}${n>=3?' · 선택':''}">`).join('')}
      </div>`).join('')}</div>
      <small role="status" id="wiHint"></small>
    </div>`;
  }
  function setup($,pair,events){
    const raw=$('acBody'),answers=pair?[$('wiFirst'),$('wiSecond')]:[raw];
    const fields=Array.from($('wiOutline').children,el=>[...el.querySelectorAll('input')]);
    const hint=$('wiHint'),timers=[],previous=[];
    function render(i){
      clearTimeout(timers[i]);timers[i]=null;
      const answer=answers[i].value;
      previous[i]=answer;
      const {title,points}=summarize(answer);
      const result=[title || (points.length?(i?'선택 문항':'자기소개'):''),...points];
      fields[i].forEach((f,j)=>f.value=result[j]||'');
      hint.textContent=answers.some((a,j)=>a.value.trim()&&fields[j].slice(1).filter(f=>f.value.trim()).length<3)?
        '핵심 구절이 부족해요. 경험과 행동을 더 적거나 짧은 구절을 직접 채워 주세요.':'';
    }
    function restore(){
      if(pair){
        const data=parse(raw.value);
        $('wiFirst').value=data.common;$('wiSecond').value=data.choice;
        $('wiQ0').value=data.q1;$('wiQ1').value=data.q2;
        $('wiTopics').value=topics[questions.indexOf(data.q2)]||topics.at(-1);
      }
      answers.forEach((_,i)=>render(i));
    }
    function sync(){
      raw.value=JSON.stringify({format:'interview-v1',q1:$('wiQ0').value,q2:$('wiQ1').value,common:answers[0].value,choice:answers[1].value});
      raw.dispatchEvent(new Event('input'));
    }
    if(pair){
      $('wiTopics').onchange=()=>{
        $('wiQ1').value=questions[$('wiTopics').selectedIndex];
        sync();$('wiQ1').focus();
      };
      $('wiQ0').oninput=sync;
      $('wiQ1').oninput=()=>{$('wiTopics').value=topics[questions.indexOf($('wiQ1').value)]||topics.at(-1);sync();};
    }
    answers.forEach((answer,i)=>{
      answer.addEventListener('input',()=>{
        if(pair)sync();
        clearTimeout(timers[i]);
        timers[i]=setTimeout(()=>render(i),450);
      },events);
      fields[i].forEach(f=>f.addEventListener('focus',()=>{if(timers[i])render(i);},events));
    });
    events.signal.addEventListener('abort',()=>timers.forEach(clearTimeout),{once:true});
    $('wiSummarize').onclick=()=>answers.forEach((_,i)=>render(i));
    restore();
    let cards;
    function ready(){
      const warn=(node,msg)=>{
        hint.textContent=msg;node.focus();
        node.setCustomValidity(msg);node.reportValidity();node.setCustomValidity('');
        return false;
      };
      cards=[];
      for(const [i,answer] of answers.entries()){
        if(timers[i]||previous[i]!==answer.value)render(i);
        const [heading,...rows]=fields[i],title=heading.value.trim(),points=rows.map(f=>f.value.trim()).filter(Boolean);
        if(!answer.value.trim())return warn(answer,'답변을 입력하거나 PPT 업로드를 선택해 주세요.');
        if(!title)return warn(heading,'핵심 제목을 입력해 주세요.');
        if(new Set(points).size<3)return warn(rows.find(f=>!f.value.trim())||rows[0],'서로 다른 핵심 구절을 3개 이상 적어 주세요.');
        const source=normalize(answer.value);
        if(!source || normalize([title,...points].join(' ')).includes(source)){
          return warn(heading,'전체 원고 대신 발표를 떠올릴 짧은 표현으로 바꿔 주세요.');
        }
        // 질문 전체와 답변은 촬영용 자료에 복사하지 않는다.
        cards.push({title,points,label:i?(topics.slice(0,-1)[questions.indexOf($('wiQ1').value)]||'선택 문항'):'자기소개'});
      }
      hint.textContent='';
      return true;
    }
    function display(host){
      host.replaceChildren();
      for(const [i,card] of cards.entries()){
        const column=document.createElement('div');
        for(const [tag,copy] of [['span',pair?'0'+(i+1)+'   '+card.label:card.label],['strong',card.title],...card.points.map(p=>['div',p])]){
          const el=document.createElement(tag);el.textContent=copy;column.append(el);
        }
        host.append(column);
      }
    }
    return {ready,display,restore};
  }
  return {form,setup,readback,summarize};
})();
