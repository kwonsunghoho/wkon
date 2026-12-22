// 개인 기록과 팀 제출 경로를 분리한다. 기존 소재는 읽기만 한다.
window.createMonstudy = function(room) {
  'use strict';
  const programs = {
    self: [
      '자기이해 답변반',
      [
        '나를 보여주는 한 장면',
        '성격, 관심사, 경험 중 한 가지를 골라 보세요. 그 특징이 드러났던 순간에 어떤 말을 하거나 행동했나요?',
        '마인드맵에서 고른 나의 이야기',
        '그날 있었던 일과 내가 한 행동을 적어 보세요.',
      ],
      [
        '성격을 역량으로 잇기',
        '내 장점이 동료나 손님에게 도움이 됐던 순간을 떠올려 보세요. 승무원 업무와 연결해 30초로 답해 보세요.',
        '내 장점이 드러난 순간',
        '저의 장점은 …',
      ],
      [
        '경험으로 강점 보여주기',
        '누군가를 위해 한 걸음 더 움직였던 경험을 골라 보세요. 그때 왜 그렇게 행동했는지도 담아 보세요.',
        '내가 먼저 움직였던 경험',
        '상황과 행동, 그 뒤에 달라진 점을 담아 보세요.',
      ],
      [
        '내가 생각하는 좋은 서비스',
        '첫 주에 쓴 이야기와 지금의 답변을 비교해 보세요. 좋은 서비스를 판단하는 나만의 기준이 무엇인가요?',
        '나만의 서비스 기준',
        '내가 중요하게 여기는 기준과 그 이유를 적어 보세요.',
      ],
    ],
    mock: [
      '실전모의면접반',
      [
        '함께 일하는 방식',
        '동료와 의견이 달랐던 상황에서 어떻게 합의했나요? 결론부터 말하고 실제 대화를 덧붙여 보세요.',
        '첫 답변과 꼬리질문',
        '면접에서 실제로 한 말을 적어 보세요.',
      ],
      [
        '기내 승객 응대',
        '말이 통하지 않는 승객에게 안내해야 한다면 어떻게 하겠어요? 첫 행동과 확인 방법을 말해 보세요.',
        '기내 상황 모의 답변',
        '승객에게 건넬 첫 문장부터 써 보세요.',
      ],
      [
        '선택의 기준 세우기',
        '서로 다른 두 가치를 두고 하나를 골라 보세요. 반대 질문을 받은 뒤에도 지키고 싶은 기준은 무엇인가요?',
        '선택과 판단 근거',
        '나의 선택, 근거, 반대 질문에 대한 답을 적어 보세요.',
      ],
      [
        '이력서에서 나온 질문',
        '경력이나 전공에서 받은 예상 밖의 질문을 떠올려 보세요. 개인 연락처와 실명은 적지 마세요.',
        '실전 질문과 수정 답변',
        '질문과 다시 답하고 싶은 내용을 적어 보세요.',
      ],
    ],
    past: [
      '기출문제풀이반',
      [
        '대한항공 기출 연습',
        '준비한 세 문항 중 답하기 가장 어려웠던 하나를 골라 보세요. 내 경험과 회사의 특징이 어떻게 이어지나요?',
        '기출 문항과 내 답변',
        '질문을 먼저 쓰고 내 경험으로 답해 보세요.',
      ],
      [
        '내가 선택한 LCC',
        '지원할 항공사를 하나 정하고, 그 회사에서 일하고 싶은 이유를 경험에 연결해 보세요.',
        '지원동기 답변',
        '다른 회사 이름으로 바꿔도 통하는 문장은 없는지 살펴보세요.',
      ],
      [
        '승객 응대 롤플레이',
        '연습 중 가장 당황했던 요청을 골라 보세요. 승객에게 실제로 할 말과 다음 행동을 구분해 보세요.',
        '내가 건넬 말과 행동',
        '승객에게 말하듯 써 보세요.',
      ],
      [
        '토론과 상황 대처',
        '반대 입장에서 가장 설득력 있었던 의견을 적어 보세요. 상대의 우려를 반영하면 내 결론은 어떻게 바뀌나요?',
        '토론 후 달라진 내 답변',
        '반대 의견, 공통점, 최종 제안을 정리해 보세요.',
      ],
    ],
  };
  const panel=document.getElementById('weeklyPanel');
  const $ = id => panel.querySelector('#'+id),
    root = $('weekly'),
    modal = $('picker');
  const q=new URLSearchParams(location.search);
  const drafts=new Map();
  const esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );
  let data,
    week,
    source,
    dirty = false,
    pending = false,
    timer,
    locked = false;
  const note = (w) => data.notes.find((n) => n.week === w);
  const api = async (action, body = {}) => {
    const { data: result, error } = await MONC.sb.rpc('monstudy_weekly', {
      p_room: room,
      p_action: action,
      p_data: body,
    });
    if (error || locked) throw error || new Error('locked');
    return result;
  };
  function toast(text) {
    clearTimeout(timer);
    $('toast').hidden = false;
    $('toast').textContent = text;
    timer = setTimeout(() => ($('toast').hidden = true), 3200);
  }
  function show(title, body) {
    modal.innerHTML = `<div class="row"><h2 id="pickerTitle">${title}</h2><button class="text" id="closePicker">닫기</button></div>${body}`;
    $('closePicker').onclick = () => modal.close();
    modal.showModal();
  }
  const selfTools=['마인드맵','장점과 역량 연결하기','경험 정리하기','나만의 기준 정리하기'];
  function practice() {
    if (data.kind === 'mock') {
      show(
        '30초 모의면접',
        '<p>'+esc(programs.mock[week][1])+'</p><p class="meta">음성은 녹음되지 않습니다.</p><div id="seconds">00:30</div><button id="clock" class="primary">시작하기</button>',
      );
      let clock;
      const stop = () => {
        clearInterval(clock);
        clock = null;
      };
      modal.addEventListener('close', stop, { once: true });
      $('clock').onclick = () => {
        if (clock) {
          stop();
          $('seconds').textContent = '00:30';
          $('clock').textContent = '시작하기';
          return;
        }
        const start = Date.now();
        $('clock').textContent = '초기화';
        clock = setInterval(() => {
          const seconds = Math.max(
            0,
            30 - Math.floor((Date.now() - start) / 1000),
          );
          if (!$('seconds')) return stop();
          $('seconds').textContent = '00:' + String(seconds).padStart(2, '0');
          if (seconds === 0) {
            stop();
            $('clock').textContent = '한 번 더 연습하기';
          }
        }, 200);
      };
      return;
    }
    const map = data.kind === 'self';
    const fields = map
      ? [
          ['성격', '관심사', '경험', '가치관', '인간관계', '잘하는 것'],
          ['내 장점','도움이 된 순간','승무원 업무와의 연결'],
          ['당시 상황','내가 한 말과 행동','달라진 점','예상 꼬리질문'],
          ['중요한 가치','선택한 이유','서비스에 적용할 기준'],
        ][week - 1]
      : [
          ['기출 문항', '기업 특징', '내 경험'],
          ['지원 항공사', '선택한 이유', '나와의 연결점'],
          ['승객의 요청', '첫 응대 문장', '다음 행동'],
          ['찬성 근거', '반대 근거', '내 결론'],
        ][week - 1];
    show(
      map ? selfTools[week-1] : '기출 정리',
      `<p class="meta">필요한 칸만 채워 보세요. 작성한 내용이 내 기록 끝에 추가됩니다.</p><div class="${map ? 'branches' : ''}">${fields.map((name, i) => `<label>${name}<input id="point${i}" maxlength="120"></label>`).join('')}</div><button class="primary" id="append">내 기록에 추가하기</button><p role="alert" id="tip"></p>`,
    );
    $('append').onclick = () => {
      const lines = fields
        .map((name, i) => {
          const v = $('point' + i).value.trim();
          return v ? name + ' · ' + v : '';
        })
        .filter(Boolean);
      const box = $('content'),
        next = [box.value.trim(), lines.join('\n')]
          .filter(Boolean)
          .join('\n\n');
      if (!lines.length || next.length > box.maxLength) {
        $('tip').textContent = !lines.length
          ? '한 칸 이상 채워 주세요.'
          : '4,000자 이내로 줄여 주세요.';
        return;
      }
      box.value = next;
      box.dispatchEvent(new Event('input'));
      modal.close();
      box.focus();
    };
  }
  async function feedback() {
    show('받은 피드백', '<p role="status">스터디룸에서 불러오는 중입니다.</p>');
    const target = modal.querySelector('[role=status]');
    try {
      const result = await MONC.sb.rpc('study_room', {
        p_room: room,
        p_action: 'read',
        p_data: { scheduled: true, task_archive: true },
      });
      if (result.error) throw result.error;
      if (!target.isConnected || locked) return;
      const rows = result.data.tasks.flatMap((t) =>
        (t.answers.find((a) => a.mine)?.notes || []).map((n) => ({
          title: t.title || '과제 ' + t.week,
          body: n.body,
        })),
      );
      target.innerHTML = rows.length
        ? rows
            .map((r) => `<b>${esc(r.title)}</b><br>${esc(r.body)}`)
            .join('<br><br>')
        : '이 방에서 받은 피드백이 아직 없어요.';
      if (rows.length && !data.ended) {
        const memo = document.createElement('button');
        memo.className = 'primary';
        memo.textContent = '다음에 바꿀 점 적기';
        memo.onclick = () => {
          modal.close();
          $('reflection').focus();
        };
        target.after(memo);
      }
    } catch {
      target.textContent =
        '피드백을 불러오지 못했습니다. 스터디룸에서 확인해 주세요.';
    }
  }

  function render() {
    const program = programs[data.kind],
      [title, guide, label, hint] = program[week],
      n = note(week),
      prior = note(1);
    const draft=drafts.get(week);
    source = draft ? draft.source : n?.source_id || null;
    dirty = !!draft;
    drafts.delete(week);
    const target=n?'?room='+encodeURIComponent(room)+'&amp;week='+week:'';
    root.innerHTML = `<div class="row"><small>몬스터디 · ${data.notes.length}/4주 기록</small><a href="academy.html${target}#archive">내 아카이브 →</a></div>
 <nav aria-label="주차 선택">${[1, 2, 3, 4].map((w) => `<button data-week="${w}" ${week === w ? 'aria-current="step"' : ''}>${w}주차${drafts.has(w)||w===week&&dirty?'<i aria-label="작성 중">·</i>':note(w) ? '<i aria-label="기록 있음">✓</i>' : ''}</button>`).join('')}</nav>
 <div class="layout"><section class="guide"><div class="kicker">${week}주차 활동</div><h2>${title}</h2><p>${guide}</p>
 ${data.ended ? '' : '<button id="practice">' + (data.kind === 'mock' ? '30초 모의면접 시작' : data.kind === 'past' ? '기출 정리표 열기' : selfTools[week-1]+(week===1?' 펼치기':'')) + '</button>'}
 ${week>1 && prior ? `<details class="compare"><summary>${week===4?'1주차 기록과 비교하기':'1주차 기록 참고하기'}</summary><div class="previous">${esc(prior.content)}</div></details>` : ''}</section>
 <section class="work"><div class="row"><h3>내 기록</h3><span class="private"><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="8" width="12" height="10" rx="2"/><path d="M7 8V5a3 3 0 016 0v3"/></svg>나만 보기</span></div>
 ${data.ended ? '<p class="meta">종료된 스터디입니다.</p>' : '<div class="tools"><button id="materials">소재 발굴에서 가져오기</button><button id="history">이전 기록 보기</button></div>'}
 <div id="source"></div><label>${label}<textarea id="content" rows="5" maxlength="4000" placeholder="${esc(hint)}">${esc(draft?.content ?? n?.content)}</textarea></label>
 <label>피드백을 듣고 바꿀 점 <small>선택</small><textarea id="reflection" rows="2" maxlength="1200" placeholder="다음 답변에서 바꿀 한 가지를 적어 보세요.">${esc(draft?.reflection ?? n?.reflection)}</textarea></label>
 ${data.ended ? '' : `<button id="save" class="primary">${n ? '기록 수정하기' : '내 아카이브에 저장'}</button>`}
 <div class="bottom">${n?.saved_id ? '<a href="answers.html?material='+encodeURIComponent(n.saved_id)+'#materials">저장한 소재 보기 ↗</a>' : data.ended ? '' : '<button class="text" id="export">새 소재로 남기기</button>'}
 <button class="text" id="feedback">받은 피드백 보기</button></div><p role="alert" id="weeklyError"></p></section></div>`;
    function markDraft(){
      dirty=true;
      const active=root.querySelector('[aria-current="step"]');
      active.innerHTML=week+'주차<i aria-label="작성 중">·</i>';
      if($('save'))$('save').textContent='내 아카이브에 저장';
    }
    root.querySelectorAll('textarea').forEach((el) => {
      el.readOnly = data.ended;
      el.oninput = markDraft;
    });
    root.querySelectorAll('[data-week]').forEach(
      (b) =>
        (b.onclick = () => {
          if (pending || +b.dataset.week === week) return;
          if(dirty)drafts.set(week,{content:$('content').value,reflection:$('reflection').value,source});
          week = +b.dataset.week;
          const url=new URL(location.href);
          url.searchParams.set('week',week);
          window.history.replaceState(window.history.state,'',url);
          render();
        }),
    );
    $('feedback').onclick = feedback;
    paintSource();
    if (data.ended) return;
    if(dirty)markDraft();
    $('practice').onclick = practice;
    $('save').onclick = () => save();
    $('materials').onclick=chooseSource;
    $('history').onclick = () => {
      const rows = data.notes.filter((row) => row.week < week);
      show(
        '이전 기록',
        rows.length
          ? rows
              .map(
                (r) =>
                  `<article><h3>${r.week}주차 · ${program[r.week][0]}</h3><p style="white-space:pre-wrap">${esc(r.content)}</p><p class="meta">${esc(r.reflection)}</p></article>`,
              )
              .join('')
          : '<p>이전 주차에 저장한 기록이 없습니다.</p>',
      );
    };
    if ($('export'))
      $('export').onclick = () => {
        if (!note(week) || dirty) {
          toast('먼저 내 아카이브에 현재 기록을 저장해 주세요.');
          $('save').focus();
          return;
        }
        show(
          '새 소재로 남기기',
          `<p class="meta">선택한 장면만 소재 발굴과 승준노트에 연결돼요. 저장한 소재는 담당 강사가 볼 수 있습니다.</p>
 <label>소재 제목<input id="label" maxlength="70" placeholder="한 줄로 기억할 수 있는 제목"></label>
 <label>경험 장면<textarea id="scene" rows="6" maxlength="4000">${esc(n.content)}</textarea></label><button class="primary" id="add">내 소재에 저장</button><p id="exportError" role="alert"></p>`,
        );
        $('add').onclick = () => save(true);
      };
  }
  function chooseSource() {
    show('내 소재 불러오기',
      '<p class="meta">참고할 장면을 고르세요. 작성 중인 답변은 그대로 남아요.</p>'+
      '<div class="materials-link"><a href="sojae.html" target="_blank" rel="noopener">새 소재 발굴하기 ↗</a><button class="text" id="refreshCards">새로고침</button></div>'+
      '<div id="cardList"></div>');
    const list=$('cardList');
    let serial=0;
    const refresh=async()=>{
      const key=++serial;
      list.innerHTML='<p role="status">소재를 불러오는 중입니다.</p>';
      try {
        const rows=await api('cards');
        if(!list.isConnected || !modal.open || serial!==key)return;
        data.cards=rows;
        paintSource();
        list.innerHTML=rows.map((c,i)=>
          `<button class="option" data-card="${i}">${esc(c.title)}<small>${esc(c.scene?.slice(0,115))}</small></button>`
        ).join('') || '<p>저장된 소재가 없어요. 소재 발굴에서 장면을 저장한 뒤 이곳으로 돌아오세요.</p>';
        list.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>{
          source=rows[+b.dataset.card].id;
          $('content').dispatchEvent(new Event('input'));
          modal.close();
          paintSource();
          $('content').focus();
        });
      } catch {
        list.innerHTML='<p role="alert">소재를 불러오지 못했어요. 새로고침을 눌러 주세요.</p>';
      }
    };
    $('refreshCards').onclick=refresh;
    window.addEventListener('focus',refresh);
    modal.addEventListener('close',()=>window.removeEventListener('focus',refresh),{once:true});
    refresh();
  }
  function paintSource() {
    const c = data.cards.find((c) => c.id === source);
    $('source').innerHTML = !source
      ? ''
      : `<div class="linked"><details open><summary>${esc(c?.title || '사용할 수 없는 소재')}</summary>${esc([c?.scene, c?.actions].filter(Boolean).join(' '))}</details>${data.ended ? '' : '<button id="unlink">해제</button>'}</div>`;
    if ($('unlink'))
      $('unlink').onclick = () => {
        source = null;
        $('content').dispatchEvent(new Event('input'));
        paintSource();
      };
  }
  async function save(exporting = false) {
    if (pending || data.ended || locked) return;
    const msg = exporting ? $('exportError') : $('weeklyError');
    const body = exporting
      ? { title: $('label').value.trim(), scene: $('scene').value.trim() }
      : {
          content: $('content').value.trim(),
          reflection: $('reflection').value.trim(),
          source_id: source,
        };
    if (exporting ? !body.title || !body.scene : !body.content) {
      msg.textContent = exporting
        ? '제목과 장면을 입력해 주세요.'
        : '저장할 내용을 입력해 주세요.';
      return;
    }
    pending = true;
    msg.textContent = '';
    const fields = panel.querySelectorAll(
      'button,textarea,input',
    );
    fields.forEach((el) => (el.disabled = true));
    try {
      const row = await api(exporting ? 'material' : 'save', {
        week,
        revision: note(week)?.revision || 0,
        ...body,
      });
      data.notes = data.notes
        .filter((x) => x.week !== week)
        .concat(row)
        .sort((a, b) => a.week - b.week);
      if (exporting) {
        data.cards.unshift({ ...body, id: row.saved_id });
        modal.close();
      }
      render();
      toast(
        exporting ? '내 소재에 저장했어요.' : '승준 아카이브에 저장했어요.',
      );
    } catch (e) {
      msg.textContent = /conflict|already_saved/.test(e.message)
        ? '다른 화면에서 변경했습니다. 작성 내용을 복사하고 새로고침해 주세요.'
        : '저장하지 못했습니다. 연결과 참여 상태를 확인해 주세요.';
    } finally {
      pending = false;
      fields.forEach((el) => (el.disabled = false));
    }
  }
  function leave(e) {
    if (dirty || pending || drafts.size) {
      e.preventDefault();
      e.returnValue = '';
    }
  }
  window.addEventListener('beforeunload',leave);
  let loading=false;
  async function load(){
    if(loading||locked||data)return;
    loading=true;
    try {
      data=await api('open');
      const requested=Number(q.get('week'));
      week=[1,2,3,4].includes(requested)?requested:[1,2,3,4].find(w=>!note(w))||4;
      render();
    }catch{
      if(locked)return;
      root.innerHTML='<p role="alert">주차별 기록을 열지 못했습니다. 참여 상태와 연결을 확인해 주세요.</p><button id="weeklyRetry">다시 시도</button>';
      $('weeklyRetry').onclick=load;
    }finally{loading=false;}
  }
  function hide(){
    modal.close();
    panel.hidden=true;
  }
  return {
    show(){
      panel.hidden=false;
      load();
    },
    hide,
    lock(){
      locked=true;
      hide();
      window.removeEventListener('beforeunload',leave);
      clearTimeout(timer);
      $('toast').hidden=true;
      data=null;
      drafts.clear();
      root.replaceChildren();
      modal.replaceChildren();
    }
  };
};
