import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseWonderSource, wonderSeedSql } from './wonder-sojae-seed.mjs';

const { PGlite } = await import(pathToFileURL(process.env.ACADEMY_PGLITE_MODULE).href);
const db = new PGlite();
const [admin, student, peer, otherGroup, outsider, first, second, third, researcher, unconsented] = Array.from({ length: 10 }, randomUUID);
const classA = randomUUID(), classB = randomUUID(), courseA = randomUUID(), courseB = randomUUID();
const enrollment = randomUUID(), peerEnrollment = randomUUID(), otherEnrollment = randomUUID();
const app = randomUUID(), peerApp = randomUUID(), otherApp = randomUUID();
const otherProgram = randomUUID(), otherClass = randomUUID(), crossEnrollment = randomUUID(), crossApp = randomUUID();
const training = { program: { id: randomUUID(), title: '격리 면접 답변 훈련', total_days: 1 },
  question: { id: randomUUID(), content: '수정한 원문을 바탕으로 자기소개를 해주세요.', qtype: 'experience' },
  session: { id: randomUUID(), state: 'experience_selecting', selected_cards: [], followup_qa: [] } };
const migration = (name) => readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8');
const query = async (sql, args) => (await db.query(sql, args)).rows;
const one = async (sql, args) => (await query(sql, args))[0]?.value;
const api = (action, args = {}) => one('select public.wonder_sojae($1,$2::jsonb) value', [action, JSON.stringify(args)]);
const ai = (action, args, user = student) => one('select public.wonder_sojae_ai($1,$2,$3::jsonb) value', [action, user, JSON.stringify(args)]);
let checks = 0;
const test = async (label, work) => {
  await work();
  checks++;
  console.log('통과 · ' + label);
};
async function as(id, role = 'authenticated') {
  await db.exec('reset role');
  await query("select set_config('request.jwt.claim.sub',$1,false)", [id || '']);
  await db.exec('set role ' + role);
}

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    grant usage on schema auth,storage to anon,authenticated,service_role;
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table public.members(id uuid primary key,name text,email text,role text,agreed_at timestamptz,phone text,verified_at timestamptz);
    create function public.is_admin() returns boolean language sql stable security definer as $$
      select exists(select 1 from public.members where id=auth.uid() and role='admin')$$;
    create table public.answers(id uuid primary key);
    create table public.applications(member_id uuid,lecture_id uuid,challenges jsonb,payment_status text);
    create function public.is_challenge_participant(text) returns boolean language sql as $$select false$$;
    create function public.monc_norm_phone(text) returns text language sql immutable as $$select $1$$;
    create table public.academy_students(phone_norm text primary key,status text,valid_until date);
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,created_at timestamptz default now());
    create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
    create table public.challenge_submissions(id uuid primary key default gen_random_uuid(),member_id uuid,challenge text,type text,storage_path text,created_at timestamptz default now(),updated_at timestamptz default now());
    create table public.recordings(id uuid primary key default gen_random_uuid(),member_id uuid,storage_path text,created_at timestamptz default now());
    create publication supabase_realtime;
  `);
  for (const [i, id] of [admin, student, peer, otherGroup, outsider, first, second, third, researcher, unconsented].entries()) {
    await query('insert into public.members(id,name,email,role,agreed_at) values($1,$2,$3,$4,$5)',
      [id, '시험회원 ' + i, 'fixture' + i + '@example.invalid', id === admin ? 'admin' : 'member', id === unconsented ? null : new Date()]);
  }
  await db.exec((await migration('20260730150000_answer_program.sql')).replace(/^create extension if not exists pgcrypto;$/m, ''));
  await db.exec(await migration('20261013064830_academy_coursework.sql'));
  await db.exec(await migration('20261203152702_wonder_programs.sql'));
  await db.exec(await migration('20261204073140_wonder_intake_selection.sql'));
  await db.exec(await migration('20261215101744_wonder_sojae.sql'));
  await db.exec(await migration('20261223105732_wonder_admin_practice.sql'));
  await db.exec(await migration('20261226115831_wonder_sojae_admin_practice.sql'));
  await db.exec(await migration('20261229061713_wonder_sojae_independent_admin.sql'));
  await db.exec('grant select,insert,update,delete on experience_cards,experience_facts to authenticated');
  const program = await one("select id value from wonder_private.programs where slug='wonder-1'");
  await query("insert into public.researchers(member_id) values($1)", [researcher]);
  await query("insert into academy_private.courses(id,title) values($1,'테스트 A반'),($2,'테스트 B반')", [courseA, courseB]);
  await query(`insert into wonder_private.groups(id,program_id,kind,name,capacity,course_id)
    values ($1,$3,'class','테스트 A반',20,$4),($2,$3,'class','테스트 B반',20,$5)`, [classA, classB, program, courseA, courseB]);
  await query(`insert into academy_private.enrollments(id,course_id,member_id,display_name,starts_on)
    values ($1,$4,$6,'같은 이름',current_date+1),($2,$4,$7,'같은 이름',current_date+1),($3,$5,$8,'다른 반',current_date+1)`,
    [enrollment, peerEnrollment, otherEnrollment, courseA, courseB, student, peer, otherGroup]);
  await query(`insert into wonder_private.applications(id,program_id,member_id,class_id,enrollment_id)
    values ($1,$4,$5,$8,$10),($2,$4,$6,$8,$11),($3,$4,$7,$9,$12)`,
    [app, peerApp, otherApp, program, student, peer, otherGroup, classA, classB, enrollment, peerEnrollment, otherEnrollment]);
  await query("insert into wonder_private.programs(id,slug,name,policy) values($1,'test-wonder-2','검증용 다른 기수','{\"course\":\"wondermonc\"}')", [otherProgram]);
  await query("insert into wonder_private.groups(id,program_id,kind,name,capacity,course_id) values($1,$2,'class','다른 기수 수업반',20,$3)", [otherClass, otherProgram, courseB]);
  await query("insert into academy_private.enrollments(id,course_id,member_id,display_name,starts_on) values($1,$2,$3,'같은 이름',current_date+1)",
    [crossEnrollment, courseB, student]);
  await query('insert into wonder_private.applications(id,program_id,member_id,class_id,enrollment_id) values($1,$2,$3,$4,$5)',
    [crossApp, otherProgram, student, otherClass, crossEnrollment]);

  const source = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(process.env.WONDER_SOJAE_SOURCE));
  const parsed = parseWonderSource(source);
  await test('교재를 두 번 등록해도 5개 영역 30문항이 유지되고 질문·안내·예시가 원문과 일치', async () => {
    const sql = wonderSeedSql(parsed);
    await db.exec(sql);
    await db.exec(sql);
    const rows = await query('select no,content,guidance,example from wonder_private.sojae_questions order by no');
    const original = source.split(/\r?\n/).flatMap((line, index, lines) => {
      const m = /^Q(\d{2})\. (.+)$/.exec(line);
      return m ? [{ no: Number(m[1]), content: m[2], guidance: lines[index + 1], example: lines[index + 2] }] : [];
    });
    assert.equal(rows.length, 30);
    assert.deepEqual(rows, original);
    assert.equal(await one('select coach_prompt value from wonder_private.sojae_curriculum'), parsed.coach);
  });
  await test('개강 전 등록 학생의 30문항 자유 접근과 미등록·미동의·익명 계정 차단', async () => {
    await as(student);
    assert.equal((await api('read', { app })).questions.length, 30);
    await assert.rejects(api('read', { app: peerApp }), { code: '42501' });
    await assert.rejects(query('select * from wonder_private.sojae_curriculum'), { code: '42501' });
    await assert.rejects(query('select * from wonder_private.sojae_feedback'), { code: '42501' });
    await assert.rejects(ai('training', { cards: [] }), { code: '42501' });
    await as(outsider);
    assert.equal((await api('boot')).mine.length, 0);
    await assert.rejects(api('read', { app, staff: true }), { code: '42501' });
    await as(unconsented);
    await assert.rejects(api('boot'), { code: '42501' });
    await as(null, 'anon');
    await assert.rejects(api('boot'), { code: '42501' });
  });

  const enterPractice = async () => (await api('practice')).app;
  await test('관리자 소재 작성·이어쓰기·AI 코칭, 미션 과제와 수강 기록 생성 없음', async () => {
    await as(outsider);
    await assert.rejects(enterPractice(), { code:'42501' });
    await as(admin);
    const qa = await enterPractice(), card = randomUUID();
    assert.equal(await enterPractice(), qa);
    const boot = await api('boot');
    assert.equal(boot.mine.length,0);
    assert(!boot.staff.some(row=>row.slug.startsWith('wonder-qa-')));
    const home = await one("select wonder_private.dispatch('home','{}') value");
    assert(!home.mine.some(row=>row.id===qa));
    assert(![...home.programs,...home.desks].some(row=>row.slug.startsWith('wonder-qa-')));
    const own = await api('read',{app:qa});
    assert.equal(own.questions.length,30);
    assert.equal(own.class,null);
    await assert.rejects(api('roster',{program:own.program, class:own.class}),{code:'42501'});
    await api('save',{app:qa,card,question:1,raw:'관리자 테스트 기록'});
    await api('complete',{app:qa,question:1});
    assert.equal((await api('read',{app:qa})).completed,1);
    await assert.rejects(api('save',{app,card:randomUUID(),question:1,raw:'학생 대리 작성'}),{code:'42501'});
    await as(student);
    await assert.rejects(api('read',{app:qa}),{code:'42501'});
    const request = {app:qa,card,request:randomUUID(),mode:'coach',message:'테스트'};
    await as(null,'service_role');
    await assert.rejects(ai('start',request,student),{code:'42501'});
    await ai('start',request,admin);
    await ai('finish',{...request,result:'다음에는 어떻게 하셨나요?'},admin);
    const otherAdmin=randomUUID();
    await db.exec('reset role');
    await query("insert into public.members(id,name,role,agreed_at) values($1,'테스트 관리자','admin',now())",[otherAdmin]);
    await as(otherAdmin);
    await assert.rejects(api('read',{app:qa,staff:true}),{code:'42501'});
    const otherQa=await enterPractice();
    assert.notEqual(qa,otherQa);
    assert.equal((await api('read',{app:otherQa})).cards.length,0);
    await db.exec('reset role');
    assert.equal(await one("select count(*)::int value from academy_private.enrollments where member_id in ($1,$2)",[admin,otherAdmin]),0);
    assert.equal(await one("select count(*)::int value from academy_private.tasks"),0);
    assert.equal(await one("select count(*)::int value from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id where g.slug='wonder-qa-missions'"),0);
    await query("update public.members set role='member' where id=$1",[otherAdmin]);
    await as(otherAdmin);
    await assert.rejects(api('read',{app:otherQa}),{code:'42501'});
    await as(admin);
    assert.equal((await api('read',{app:qa})).cards[0].wonder_raw,'관리자 테스트 기록');
  });

  const card30 = randomUUID(), card2 = Array.from({ length: 5 }, randomUUID);
  let saved;
  const save = (card, question, raw, extra = {}) => api('save', { app, card, question, raw, ...extra });
  await test('Q30부터 저장·수정·재시도 및 Q02 여러 경험의 문항 단위 집계', async () => {
    await as(student);
    saved = await save(card30, 30, '작성한 원문\n두 번째 줄');
    assert.equal((await save(card30, 30, '작성한 원문\n두 번째 줄')).id, saved.id);
    await assert.rejects(save(card30, 30, '다른 창의 글'), { code: '40001' });
    saved = await save(card30, 30, '수정한 원문', { updated_at: saved.updated_at });
    assert.equal(saved.wonder_raw, '수정한 원문');
    assert.equal((await api('read', { app })).completed, 0);
    for (const [i, id] of card2.entries()) await save(id, 2, '학생 경험 ' + i);
    await api('complete', { app, question: 2 });
    let data = await api('read', { app });
    assert.equal(data.completed, 1);
    assert.equal(data.cards.filter((item) => item.wonder_question_no === 2).length, 5);
    await api('complete', { app, question: 30 });
    data = await api('read', { app });
    assert.equal(data.completed, 2);
    assert.equal(data.cards.find((item) => item.id === card30).wonder_raw, '수정한 원문');
    assert.equal(await one('select count(*)::int value from experience_cards where id=$1', [card30]), 1);
    assert.equal((await api('read', { app: crossApp })).cards.length, 0);
    await assert.rejects(api('save', { app: crossApp, card: card30, question: 30, raw: '다른 기수 기록' }), { code: '42501' });
  });

  await test('문항 편집·필수 경험 수와 Q12 칭찬·지적 검증', async () => {
    await as(admin);
    const q12 = (await api('questions')).questions.find((q) => q.no === 12);
    await api('edit_question', { ...q12, position: 101, required: true, recommended: 1, critique: 1 });
    await assert.rejects(api('edit_question', { ...q12 }), { code: '40001' });
    await as(student);
    await assert.rejects(save(randomUUID(), 12, '분류 누락'), { code: '22023' });
    await save(randomUUID(), 12, '칭찬 기록', { kind: 'praise' });
    await assert.rejects(api('complete', { app, question: 12 }), { code: '22023' });
    await save(randomUUID(), 12, '지적 기록', { kind: 'critique' });
    await api('complete', { app, question: 12 });
    assert.equal((await api('read', { app })).completed, 3);
  });

  await test('반별 선생님 3인의 개별 글·내부 메모와 실시간 접근 권한', async () => {
    await as(admin);
    for (const [i, member] of [first, second, third].entries()) {
      await api('assign_teacher', { program, class: classA, member, slot: i + 1 });
    }
    for (const [i, teacher] of [first, second, third].entries()) {
      await as(teacher);
      const data = await api('roster', { program, class: classA });
      assert.deepEqual(data.students.map((s) => s.id).sort(), [app, peerApp].sort());
      assert.equal((await api('roster', { program, class: classB })).students.length, 0);
      await assert.rejects(api('read', { app: otherApp, staff: true }), { code: '42501' });
      await api('feedback', { app, body: '공개 의견 ' + i, internal_note: '내부 기록 ' + i, checked: true });
      await assert.rejects(api('save', { app, card: randomUUID(), question: 30, raw: '교사의 입력' }), { code: '42501' });
    }
    await api('flags', { app, card: card30, flags: ['recommend','revise'] });
    assert.equal((await api('roster', { program, class: classA })).students.find((person) => person.id === app).reviews, 3);
    assert.equal((await api('read', { app, staff: true })).feedback.length, 3);
    await as(student);
    const data = await api('read', { app, staff: true });
    assert.equal(data.feedback.length, 3);
    assert.ok(data.feedback.every((item) => !('internal_note' in item)));
    assert.deepEqual(data.cards.find((item) => item.id === card30).flags[0].flags, ['recommend']);
    assert.equal((await query('select * from public.wonder_sojae_updates')).length, 1);
    await as(outsider);
    assert.equal((await query('select * from public.wonder_sojae_updates')).length, 0);
    await as(researcher);
    assert.equal(await one('select count(*)::int value from experience_cards where id=$1', [card30]), 0);
  });

  await test('30문항 완료 조건, AI 호출 실패 뒤 원문 보존, 근거 카드 검증과 선택 기록', async () => {
    const coach = { app, card: card30, request: randomUUID(), mode: 'coach' };
    const analysis = { app, request: randomUUID(), mode: 'analysis' };
    await as(null, 'service_role');
    await assert.rejects(ai('start', analysis), { code: '22023' });
    await assert.rejects(ai('start', coach, outsider), { code: '42501' });
    assert.equal((await ai('start', coach)).context.experience, '수정한 원문');
    await ai('release', coach);
    await as(student);
    assert.equal((await api('read', { app })).cards.find((c) => c.id === card30).wonder_raw, '수정한 원문');
    for (let question = 1; question < 30; question++) {
      if ([2, 12].includes(question)) continue;
      await save(randomUUID(), question, '완료 검증용 학생 글');
      await api('complete', { app, question });
    }
    await as(null, 'service_role');
    await ai('start', { ...coach, message: '학생의 추가 설명' });
    await ai('finish', { ...coach, result: '무엇을 먼저 했나요?' });
    assert.equal((await ai('start', coach)).cached.student_text, '학생의 추가 설명');
    const summary = { ...coach, request: randomUUID(), mode: 'summary' };
    await ai('start', summary);
    const draft = await ai('finish', { ...summary, result: { title: '검증용 소재 정리', scene: '학생의 원문에서 확인한 장면' } });
    assert.equal(draft.wonder_raw, '수정한 원문');
    assert.equal(draft.wonder_summary_confirmed, false);
    assert.ok((await ai('training', { cards: [card30] }))[0].dialogue.length);
    assert.ok((await ai('rank', { question: '자기소개를 해주세요' })).includes(card30));
    const context = await ai('start', analysis);
    assert.equal(context.context.completed, 30);
    const item = { kind: 'sentence', text: '학생 근거 연결 확인', evidence: [{ card: card30, question: 30 }] };
    await assert.rejects(ai('finish', { ...analysis, result: [{ ...item, evidence: [{ card: card30, question: 29 }] }] }), { code: '22023' });
    const report = await ai('finish', { ...analysis, result: [item] });
    await as(student);
    await api('character_choice', { app, report: report.id, item: 1, decision: 'representative' });
    assert.equal((await api('read', { app })).analysis.choices[0].representative, true);
    await as(first);
    await api('character_recommend', { app, report: report.id, item: 1 });
    await as(student);
    assert.equal((await api('read', { app })).analysis.recommendations.length, 1);
  });
  await test('기존 답변 훈련 세션에서 같은 카드 ID를 추천하고 사용 이력을 아카이브에서 조회', async () => {
    await db.exec('reset role');
    await query("select set_config('request.jwt.claim.sub','',false)");
    await query('insert into public.answer_programs(id,title,total_days) values($1,$2,1)', [training.program.id, training.program.title]);
    await query("insert into public.interview_questions(id,content,qtype) values($1,$2,'experience')", [training.question.id, training.question.content]);
    await query(`insert into public.answer_sessions(id,member_id,program_id,question_id,day_no,state,selected_cards)
      values($1,$2,$3,$4,1,'student_drafting',$5)`,
      [training.session.id, student, training.program.id, training.question.id, JSON.stringify([card30])]);
    await as(student);
    const options = await api('training_usage', { session: training.session.id });
    assert.ok(options.picks.includes(card30));
    assert.equal(options.uses[card30][0].question, training.question.content);
    assert.equal((await api('read', { app })).cards.find((card) => card.id === card30).uses[0].question, training.question.content);
    await as(peer);
    const other = await api('training_usage', { session: training.session.id });
    assert.equal(other.picks.length, 0);
    assert.equal(other.uses[card30], undefined);
  });
  if (process.env.WONDER_SOJAE_BROWSER === '1') {
    const { verifyWonderSojaeBrowser } = await import('./wonder-sojae-browser.mjs');
    await verifyWonderSojaeBrowser({ api, ai, as, student, peer, first, admin, app, peerApp, program, classA, training, card30 });
  }
  console.log(`${checks}개 시나리오 통과`);
} finally {
  await db.close();
}
