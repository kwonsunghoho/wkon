/* 동료 녹음의 좋아요와 같은 미션의 순위를 표시한다. */
window.ChallengeRecordingLikes = (() => {
  'use strict';
  let active;

  function make(tag, className, label) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (label) el.textContent = label;
    return el;
  }

  function resetPlayer(state) {
    state.player.replaceChildren();
    state.playing = null;
  }

  function stop() {
    const state = active;
    if (!state) return;
    active = null;
    clearTimeout(state.timer);
    clearInterval(state.heartbeat);
    document.removeEventListener('visibilitychange', state.resume);
    if (state.channel) void MONC.sb.removeChannel(state.channel);
    resetPlayer(state);
  }

  function paintLike(button, stats, mine) {
    button.hidden = !stats;
    if (!stats) return;
    button.textContent = (stats.liked ? '♥ ' : '♡ ') + stats.likes;
    button.setAttribute('aria-label', '좋아요 ' + stats.likes + '개');
    button.setAttribute('aria-pressed', String(stats.liked));
    button.disabled = mine || active.saving;
  }

  function render(state, data) {
    state.data = data;
    const rows = new Map(Array.from(state.list.children, row => [row.dataset.row, row]));
    data.top.forEach((item, index) => {
      let row = rows.get(item.id);
      if (!row) {
        row = make('li', 'recording-row');
        row.dataset.row = item.id;
        const play = make('button', 'rank-listen');
        play.type = 'button';
        play.dataset.listenRank = item.id;
        play.append(make('span','rank-author'), make('span','rank-cohort'));
        const like = make('button','recording-like');
        like.type = 'button';
        like.dataset.recordingLike = item.id;
        row.append(make('span','rank-position'), play, like);
      }
      rows.delete(item.id);
      row.children[0].textContent = (index + 1) + '위';
      const play = row.children[1];
      play.firstChild.textContent = item.name;
      play.lastChild.textContent = item.round + '기 · 녹음 듣기';
      play.setAttribute('aria-label', item.name + ' ' + item.round + '기 녹음 듣기');
      paintLike(row.lastChild, item, item.mine);
      if (state.list.children[index] !== row) state.list.insertBefore(row, state.list.children[index] || null);
    });
    rows.forEach(row => row.remove());
    if (state.playing && !data.top.some(item => item.id === state.playing)) resetPlayer(state);
    for (const button of state.panel.querySelectorAll('[data-recording-like]')) {
      paintLike(button, data.cards[button.dataset.recordingLike], false);
    }
    state.empty.hidden = data.top.length > 0;
    state.board.hidden = false;
  }

  async function sync(state, change) {
    if (state !== active || !state.board.isConnected || (state.saving && !change)) return;
    if (!change && state.reading) { state.readAgain = true; return; }
    if (!change) state.reading = true;
    const turn = ++state.request;
    const cards = Array.from(state.panel.querySelectorAll('[data-recording-like]'), el => el.dataset.recordingLike);
    try {
      const {data,error} = await MONC.sb.rpc('challenge_recording_likes', {
        p_mission:state.mission.id, p_cards:cards, ...change
      });
      if (active !== state || turn !== state.request) return;
      if (error) throw error;
      if (!Array.isArray(data?.top) || !data.cards) throw Error('랭킹 응답 오류');
      state.saving = false;
      render(state, data);
      state.message.textContent = '';
      state.retry.hidden = true;
    } catch (err) {
      if (active !== state || turn !== state.request) return;
      state.saving = false;
      if (err?.code === 'PGRST202') { state.board.hidden = true; return; }
      if (err?.code === '42501') { render(state, {top:[],cards:{}}); resetPlayer(state); }
      else if (state.data) render(state, state.data);
      state.empty.hidden = true;
      state.message.textContent = change ? '좋아요를 저장하지 못했어요. 다시 눌러 주세요.' : '랭킹을 불러오지 못했어요.';
      state.retry.hidden = false;
    } finally {
      if (!change) {
        state.reading = false;
        if (state.readAgain && state === active) { state.readAgain = false; refresh(); }
      }
    }
  }

  function refresh() {
    const state = active;
    if (!state || document.hidden) return;
    if (state.timer) return;
    state.timer = setTimeout(() => { state.timer = null; void sync(state); }, 90);
  }

  async function click(button) {
    const state = active;
    if (!state) return;
    if (button.hasAttribute('data-rank-retry')) { refresh(); return; }
    if (button.dataset.listenRank) {
      const item = state.data?.top.find(row => row.id === button.dataset.listenRank);
      if (!item) return;
      resetPlayer(state);
      state.playing = item.id;
      try {
        const {data,error} = await MONC.sb.storage.from('challenge-room-audio').createSignedUrl(item.audio_path,60);
        if (active !== state || state.playing !== item.id) return;
        if (error || !data?.signedUrl) throw Error('녹음 조회 실패');
        const audio = make('audio');
        audio.controls = true;
        audio.src = data.signedUrl;
        audio.setAttribute('aria-label',item.name + ' 녹음');
        audio.addEventListener('error',() => { state.player.textContent = '녹음을 다시 선택해 주세요.'; });
        state.player.replaceChildren(make('p','mission-meta',item.name + ' · ' + item.round + '기'),audio);
        await audio.play().catch(() => {});
      } catch (_) {
        if (active === state && state.playing === item.id) state.player.textContent = '녹음을 다시 선택해 주세요.';
      }
      return;
    }
    const id = button.dataset.recordingLike;
    if (state.saving || !id || button.disabled) return;
    state.saving = true;
    const liked = button.getAttribute('aria-pressed') !== 'true';
    if (state.data) render(state,state.data);
    await sync(state,{p_answer:id,p_liked:liked});
    if (active === state && state.retry.hidden) refresh();
  }

  function start(board, panel, mission) {
    if (active?.board === board) { refresh(); return; }
    stop();
    const state = {board,panel,mission,request:0,saving:false,connected:false};
    active = state;
    board.innerHTML = '<details open><summary>이 미션의 녹음 랭킹</summary><p class="mission-hint">좋아요 순으로 최대 10개까지 보여요.</p><ol class="recording-list" aria-label="좋아요 순위"></ol><p class="mission-hint rank-empty" hidden>아직 좋아요를 받은 녹음이 없어요.</p><div class="rank-player"></div></details><p class="mission-feedback" role="status">랭킹을 불러오는 중이에요.</p><button type="button" class="mission-action" data-rank-retry hidden>다시 불러오기</button>';
    state.list = board.querySelector('ol');
    state.player = board.querySelector('.rank-player');
    state.empty = board.querySelector('.rank-empty');
    state.message = board.querySelector('[role=status]');
    state.retry = board.querySelector('[data-rank-retry]');
    board.hidden = false;
    state.resume = refresh;
    document.addEventListener('visibilitychange',state.resume);
    if (MONC.sb.channel) {
      state.channel = MONC.sb.channel('recording-likes:' + mission.challenge, {config:{private:true}});
      state.channel.on('broadcast',{event:'changed'},refresh).subscribe(status => {
        if (state !== active) return;
        state.connected = status === 'SUBSCRIBED';
        if (state.connected) refresh();
      });
    }
    let ticks = 0;
    state.heartbeat = setInterval(() => {
      if (!state.connected || ++ticks % 6 === 0) refresh();
    },5000);
    void sync(state);
  }

  return {start,refresh,stop,click};
})();
