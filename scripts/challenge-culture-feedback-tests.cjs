/* 운영 SQL을 격리 DB에서 실행해 월요일 편성과 댄특완 피드백 권한을 검증한다. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {PGlite} = require('@electric-sql/pglite');

const site = path.resolve(__dirname, '..');
const sql = file => fs.readFileSync(path.join(site, 'supabase/migrations', file+'.sql'), 'utf8');
const target = '20261208102437_challenge_culture_weekly_feedback';

async function run() {
  const db = new PGlite();
  const q = async (query, values = []) => (await db.query(query, values)).rows;
  const scalar = async (query, values) => Object.values((await q(query, values))[0])[0];
  const admin = randomUUID(), student = randomUUID(), peer = randomUUID();
  const earlier = randomUUID(), outsider = randomUUID(), pending = randomUUID();
  const monday = "challenge_room_data.first_mission_monday((now() at time zone 'Asia/Seoul')::date)";
  const asRoot = () => db.exec('reset role');
  async function asUser(id) {
    await asRoot();
    await q("select set_config('request.jwt.claim.sub',$1,false)", [id || '']);
    await db.exec(id ? 'set role authenticated' : 'set role anon');
  }
  const rpc = (name, action, payload) =>
    scalar('select public.'+name+'($1,$2::jsonb)', [action, JSON.stringify(payload)]);
  const room = (action, payload) => rpc('challenge_room', action, payload);
  const scope = (mission, id, value) =>
    rpc('challenge_peer_room', 'scope', {mission, id, scope: value});
  const notebook = mission => scalar('select public.challenge_culture_notebook($1::uuid)', [mission]);

  try {
    await db.exec(fs.readFileSync(path.join(__dirname, 'fixtures/challenge-room-schema.sql'), 'utf8'));
    await db.exec(
      "alter table public.challenge_rounds alter column id set default gen_random_uuid()," +
      "add recruit_start date, add recruit_end date, add start_mode text default 'scheduled'," +
      "add created_at timestamptz default now(), add unique(challenge,round);" +
      "alter table public.members add name text, add phone text;" +
      "alter table public.applications add name text, add phone text, add payment_id text," +
      "add total_price integer, add created_at timestamptz default now();" +
      "create table public.refunds(application_id uuid,items jsonb);" +
      "create table public.answers(id uuid default gen_random_uuid(),member_id uuid,title text," +
      "content text,updated_at timestamptz default now());" +
      "create function public.monc_norm_phone(text) returns text language sql immutable as 'select nullif($1,'''')';" +
      "create function public.monc_app_live(boolean,text) returns bool language sql immutable as $$" +
      "select not coalesce($1,false) and coalesce($2,'') not in ('refunded','failed','cancelled','canceled')$$;" +
      "create function public.monc_is_student() returns bool language sql as 'select true';"
    );
    const migrations = [
      '20261126105000_challenge_room_midnight', '20261127090000_challenge_mission_weekly_chapters',
      '20261127110000_challenge_week_video_storage', '20261128090000_challenge_room_four_challenges',
      '20261128110000_challenge_chapter_reuse', '20261128120000_challenge_shared_curriculum',
      '20261128140000_voice_monday_admissions', '20261128152000_admin_voice_participation',
      '20261128165000_voice_first_assignment', '20261128183000_admin_challenge_participation',
      '20261202090000_challenge_culture_video', '20261202091000_challenge_peer_feedback'
    ];
    for (const name of migrations) await db.exec(sql(name));
    for (const id of [admin, student, peer, earlier, outsider, pending]) {
      await q('insert into public.members(id,role,agreed_at) values($1,$2,now())', [id, id === admin ? 'admin' : 'member']);
    }

    const rounds = {};
    const days = {};
    for (const [number, weeks] of [[1, 3], [2, 2], [3, 1]]) {
      rounds[number] = await scalar(
        'insert into public.challenge_rounds(challenge,round,program_start) values($1,$2,'+monday+'-7*$3) returning id',
        ['culture', number, weeks]
      );
      days[number] = number === 2 ? [] : await q(
        'insert into challenge_room_data.missions(round_id,day_no,release_date,title,body) '+
        'select id,g,program_start+g-1,\'공통 미션\',\'공통 문항\' from public.challenge_rounds cross join generate_series(1,2) g '+
        'where id=$1 returning id,day_no', [rounds[number]]
      );
    }
    const mission = (round, day = 1) => days[round].find(item => item.day_no === day).id;
    for (const [member, number] of [[student, 3], [peer, 3], [earlier, 1]]) {
      await q('insert into public.applications(member_id,paid,payment_status,challenges) values($1,true,$2,$3::jsonb)',
        [member, 'paid', JSON.stringify([{challenge: 'culture', round: number}])]);
    }
    async function video(week) {
      return scalar(
        'insert into challenge_room_data.video_uploads(round_id,week_no,actor_id,original_name,mime_type,bytes,path,expected_revision,status) '+
        "values($1,$2,$3,'공통.mp4','video/mp4',100,$4,0,'committed') returning id",
        [rounds[1], week, admin, week+'.mp4']
      );
    }
    await q('insert into challenge_room_data.mission_chapters select id,0,5 from challenge_room_data.missions where round_id=$1',
      [rounds[3]]);
    const firstVideo = await video(1);
    await q('insert into challenge_room_data.week_videos(round_id,week_no,upload_id,curriculum_copy) values($1,1,$3,true),($2,1,$3,true)',
      [rounds[1], rounds[3], firstVideo]);
    const legacyAudio = earlier+'/'+mission(1)+'/'+randomUUID()+'.wav';
    const legacyAnswer = await scalar(
      'insert into challenge_room_data.answers(mission_id,member_id,request_id,body,audio_path,shared,shared_beyond_round) '+
      "values($1,$2,$3,'앞 기수 개인 기록',$4,true,true) returning id", [mission(1), earlier, randomUUID(), legacyAudio]
    );

    await asUser(student);
    assert.equal(await scalar('select public.challenge_peer_audio_read($1)', [legacyAudio]), true);
    await asRoot();
    await db.exec(sql('20261202123000_challenge_start_choice'));
    await db.exec(sql(target));
    assert.equal(await scalar('select count(*)::int from public.challenge_rounds where weekly_culture'), 0);

    const secondVideo = await video(2);
    await q("insert into challenge_room_data.curricula values('culture',1)");
    await q("insert into challenge_room_data.curriculum_sources(challenge,week_no,upload_id) values('culture',1,$1),('culture',2,$2)",
      [firstVideo, secondVideo]);
    await q("insert into challenge_room_data.curriculum_days select 'culture',g,'연습 '||g,'문항',0,5 from generate_series(1,10) g");
    await db.exec('select challenge_room_data.prepare_culture_weeks()');
    await db.exec('select challenge_room_data.prepare_culture_weeks()');
    const upcoming = await q(
      'select id,round,program_start::text,program_start-recruit_start as lead,recruit_end=program_start as closes_on_start '+
      'from public.challenge_rounds where weekly_culture order by program_start'
    );
    assert.deepEqual(upcoming.map(item => [item.round, item.lead, item.closes_on_start]), [[4, 6, true], [5, 6, true]]);
    assert.equal(await scalar('select (max(program_start)-min(program_start)) from public.challenge_rounds where weekly_culture'), 7);
    for (const item of upcoming) {
      const release = await q('select release_date-$2::date as offset from challenge_room_data.missions where round_id=$1 order by day_no',
        [item.id, item.program_start]);
      assert.deepEqual(release.map(row => row.offset), [0, 1, 2, 3, 4, 7, 8, 9, 10, 11]);
    }
    assert.equal(await scalar('select count(*)::int from public.challenge_rounds where challenge=$1 and not weekly_culture', ['culture']), 3);
    assert.equal(await scalar('select shared_beyond_round from challenge_room_data.answers where id=$1', [legacyAnswer]), false);

    await asRoot();
    await q("insert into public.answers(member_id,title,content) values($1,'댄.특.완 DAY 1. 협업','내 승준노트 답변'),"+
      "($1,'대.문.각 DAY 1. 기존 제목','이전 제목 답변'),($1,'댄.특.완 DAY 10. 협업','다른 DAY'),"+
      "($2,'댄.특.완 DAY 1. 협업','다른 회원 답변')", [student, peer]);
    await asUser(student);
    assert.equal(await scalar('select public.challenge_peer_audio_read($1)', [legacyAudio]), false);
    assert.deepEqual(await rpc('challenge_peer_room','others',{mission:mission(3)}), []);
    const items = await notebook(mission(3));
    assert.deepEqual(items.map(row => row.body).sort(), ['내 승준노트 답변','이전 제목 답변'].sort());

    const answer = await room('submit', {id: mission(3), body: '내가 선택한 부분', request_id: randomUUID()});
    assert.equal((await room('mission', {id: mission(3)})).answers.find(row => row.mine).shared, false);
    await asUser(peer);
    assert.equal((await room('mission', {id: mission(3)})).answers.length, 0);
    await asUser(student);
    await assert.rejects(scope(mission(3), answer.id, 'peers'), /invalid_scope/);
    assert.equal((await scope(mission(3), answer.id, 'round')).scope, 'round');
    await asUser(peer);
    assert.equal((await room('mission', {id: mission(3)})).answers[0].body, '내가 선택한 부분');
    await room('comment', {id: answer.id, request_id: randomUUID(), body: '한 상황을 더 구체적으로 써 보세요.'});
    await asUser(earlier);
    assert.equal(await rpc('challenge_peer_room', 'others', {mission: mission(1)}).then(rows => rows.length), 0);
    await assert.rejects(room('mission', {id: mission(3)}), /not_found/);
    await assert.rejects(scope(mission(1), legacyAnswer, 'peers'), /invalid_scope/);
    await asUser(student);
    assert.equal((await scope(mission(3), answer.id, 'private')).scope, 'private');
    assert.equal((await room('mission', {id: mission(3)})).answers.find(row => row.mine).comments.length, 1);
    await asUser(peer);
    assert.equal((await room('mission', {id: mission(3)})).answers.length, 0);

    await asUser(outsider);
    await assert.rejects(notebook(mission(3)), /forbidden/);
    await asUser(null);
    await assert.rejects(notebook(mission(3)), /permission denied/);
    await asUser(pending);
    const preview = await scalar("select public.challenge_start_preview(jsonb_build_object('culture',$1::int))", [upcoming[0].round]);
    const today = await scalar("select ((now() at time zone 'Asia/Seoul')::date)::text");
    if (upcoming[0].program_start > today) assert.deepEqual(preview.culture.map(option => option.round), [3, 4]);
    else assert.deepEqual(preview, {});
    await asRoot();
    assert.equal(await scalar("select has_function_privilege('authenticated','challenge_room_data.prepare_culture_weeks()','execute')"), false);

    console.log('PASS 댄특완 월요일반, 복제 일정, 기존 기수, 승준노트 본인 조회, 기수별 비공개·동료 댓글·공유 회수와 권한');
  } finally {
    await db.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
