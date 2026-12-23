// 운영 호출 없이 실제 PostgreSQL 엔진에서 역할별 공개 범위와 한 기수의 전체 흐름을 확인한다.
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const { PGlite } = await import(pathToFileURL(process.env.ACADEMY_PGLITE_MODULE).href);
const db = new PGlite(), ids = Array.from({ length: 8 }, (_, i) => '00000000-0000-4000-8000-00000000000' + (i + 1));
const [admin, student, other, reviewer, second] = ids;
let checks = 0;
const yes = (v, msg) => {
  assert.ok(v, msg);
  checks++;
};
const deny = async (fn, msg) => {
  await assert.rejects(fn, undefined, msg);
  checks++;
};
const q = async (s, p = []) => (await db.query(s, p)).rows;
const json = async (s, p = []) => (await q(s, p))[0].j;
const api = (a, p = {}) => json('select public.wonder_api($1,$2) j', [a, JSON.stringify(p)]);
const as = async (id, role = 'authenticated') => {
  await db.exec('reset role');
  await q("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)", [
    id || '',
    JSON.stringify({ role }),
  ]);
  await db.exec('set role ' + role);
};
try {
  await db.exec(
    'create role anon;create role authenticated;create role service_role;create schema auth;create schema storage;grant usage on schema auth,storage to anon,authenticated,service_role;' +
      "create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function auth.role() returns text language sql as $$select current_setting('request.jwt.claims',true)::jsonb->>'role'$$;" +
      "create table members(id uuid primary key,name text,role text,email text,agreed_at timestamptz,verified_at timestamptz,phone text);create function public.is_admin() returns boolean language sql security definer as $$select exists(select 1 from public.members where id=auth.uid() and role='admin')$$;" +
      'create table public.applications(member_id uuid,lecture_id uuid,challenges jsonb,payment_status text);grant insert on public.applications to authenticated;' +
      'create function public.monc_norm_phone(text) returns text language sql immutable as $$select $1$$;create table public.academy_students(phone_norm text primary key,status text,valid_until date);' +
      'create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,created_at timestamptz default now());alter table storage.objects enable row level security;' +
      "create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;create function public.is_challenge_participant(text) returns boolean language sql as $$select false$$;" +
      'create table public.challenge_submissions(id uuid primary key default gen_random_uuid(),member_id uuid,challenge text,type text,storage_path text,created_at timestamptz default now(),updated_at timestamptz default now());create table public.recordings(id uuid primary key default gen_random_uuid(),member_id uuid,storage_path text,created_at timestamptz default now());' +
      'create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at:=now();return new;end$$;create trigger trg_challenge_submissions_updated_at before update on public.challenge_submissions for each row execute function public.set_updated_at();',
  );
  for (const [i, id] of ids.entries()) {
    await q('insert into members values($1,$2,$3,$4,now(),now(),$5)', [
      id,
      '검증' + i,
      i ? 'member' : 'admin',
      'role' + i + '@example.invalid',
      'test' + i,
    ]);
  }
  for (const suffix of ['_submission_feedback.sql', '_academy_coursework.sql', '_wonder_programs.sql', '_wonder_intake_selection.sql', '_wonder_course_visibility.sql', '_wonder_simple_intake.sql', '_wonder_private_video_storage.sql', '_wonder_test_application_delete.sql', '_wonder_class_sessions.sql', '_wonder_form_settings.sql', '_wonder_joint_video_review.sql', '_wonder_reviewer_score_totals.sql', '_wonder_applicant_contact.sql', '_wonder_edit_form_held_scores.sql', '_wonder_video_panel_alias.sql', '_wonder_submission_order.sql', '_wonder_review_submission_order.sql', '_wonder_remove_reviewer.sql', '_wonder_score_only_review.sql', '_wonder_score_decisions.sql', '_wonder_roster_contact_export.sql', '_wonder_interview_final_result.sql', '_wonder_daily_feed.sql', '_wonder_private_intake.sql']) {
    const f = (await fs.readdir('supabase/migrations')).find((x) => x.endsWith(suffix));
    await db.exec(await fs.readFile('supabase/migrations/' + f, 'utf8'));
  }
  await db.exec(await fs.readFile('supabase/migrations/20261216122529_wonder_week_release.sql', 'utf8'));
  yes(await json("select not public and file_size_limit=52428800 j from storage.buckets where id='wonder-applications'"),
    '지원 영상 버킷은 비공개이며 50MB까지만 저장');
  await db.exec('grant insert on storage.objects to authenticated; create policy fixture_storage_upload on storage.objects for insert to authenticated with check (true)');
  await as(student);
  await deny(() => q("insert into storage.objects(bucket_id,name) values('wonder-applications','unapproved.mp4')"),
    '서명 없는 지원 영상 저장 차단');
  await q("insert into storage.objects(bucket_id,name) values('test-other-bucket','fixture.mp4')");
  await db.exec('reset role; drop policy fixture_storage_upload on storage.objects; revoke insert on storage.objects from authenticated');
  await as(null, 'anon');
  const preview = await json("select public.wonder_catalog('wonder-1') j");
  assert.deepEqual(preview, [{ slug: 'wonder-1', name: '원더몬크 1기', phase: 'draft', open: false }]);
  assert.deepEqual(await json("select public.wonder_catalog('') j"), preview);
  yes(!(await json("select public.wonder_catalog('없는-기수') j")).length, '초대 링크에는 지정한 준비 기수만 표시');
  await deny(() => api('home'), '비로그인');
  await as(admin);
  let g = (await api('home')).programs[0];
  const draftSettings = (policy) => ({ program: g.id, revision: g.revision, name: g.name, phase: 'draft', policy });
  await deny(() => api('settings', draftSettings({ ...g.policy, share_preview: 'other' })), '공개 범위 형식 확인');
  await deny(() => api('settings', draftSettings({ ...g.policy, course: 'standalone', share_preview: 'course' })), '별도 모집 목록 공개 차단');
  for (const mode of [true, false, 'course']) {
    await api('settings', draftSettings({ ...g.policy, share_preview: mode }));
    await as(null, 'anon');
    assert.deepEqual(await json("select public.wonder_catalog('') j"), mode === 'course' ? preview : []);
    assert.deepEqual(await json("select public.wonder_catalog('wonder-1') j"), mode ? preview : []);
    await as(admin);
    g = (await api('desk', { program: g.id })).program;
  }
  yes(g.policy.seats === null && (await api('desk', { program: g.id })).groups.every((x) => x.capacity === 0),
    '1기는 최종 선발 및 반 정원 미정');
  const past = new Date(Date.now() - 864e5).toISOString(), future = new Date(Date.now() + 864e5).toISOString();
  const careCourse =
    (await json("select public.academy_api('create_course',$1) j", [JSON.stringify({ title: '정규반 검증' })])).id;
  const essayCourse =
    (await json("select public.academy_api('create_course',$1) j", [JSON.stringify({ title: '첨삭 과목 검증' })])).id;
  const pol = {
    ...g.policy,
    entry_fee: 20000,
    tuition: 490000,
    refund: 490000,
    care_course: careCourse,
    care_mode: 'approval',
    training_start: '2023-01-01',
    care_months: 6,
    weeks: 1,
    care_services: { lecture: { months: 0 }, essay: { months: 1, course: essayCourse } },
    report_deadlines: [future],
    rubric: [{ label: '전달력', max: 10 }],
    min_attempts: 1,
    video_question: '질문',
    bank: '시험 입금 안내',
    consent: '시험용 이용 동의',
    refund_rule: '출석·과제 전부',
    completion_rule: '담당자 완주 확인',
    video_mb: 50,
    video_seconds: 90,
    retention_days: 30,
    record_days: 30,
  };
  const setting = {
    program: g.id,
    name: g.name,
    phase: 'open',
    policy: pol,
    starts_at: past,
    closes_at: future,
    revision: g.revision,
  };
  await api('settings', setting);
  await as(null, 'anon');
  const [listing] = await json("select public.wonder_catalog('wonder-1') j");
  yes(!Object.hasOwn(listing.policy, 'coach') && !Object.hasOwn(listing.policy, 'seats'), '공개 공고에 트라이아웃 정보 누락');
  await as(admin);
  const deskBefore = await api('desk', { program: g.id });
  await api('group', { program: g.id, kind: 'slot', name: '검증 트라이아웃', starts_at: future, capacity: 7 });
  const slot = (await api('desk', { program: g.id })).groups.find((row) => row.kind === 'slot');
  await api('group', {
    program: g.id,
    id: deskBefore.groups[0].id,
    kind: 'class',
    name: 'A반',
    capacity: 1,
    teacher: reviewer,
  });
  for (const m of [reviewer, second]) await api('reviewer', { program: g.id, member: m });
  const answers = {
    name: '검증 회원',
    phone: '010-0000-0000',
    email: 'student@example.invalid',
    months: '12',
    payer: '검증',
    returning: '없음',
    availability: '저녁',
    motive: '지원 동기',
    difficulty: '개선점',
    improve: '목표',
    history: [{ airline: '대한항공', round: '검증 회차', stage: '서류' }],
    extra: {},
  };
  await as(student);
  let a = await api('start', { program: g.id });
  const started = await api('start', { program: g.id });
  yes(a.id === started.id, '동일 회원 기수 중복 방지');
  a = await api('draft', { program: g.id, revision: a.revision, answers });
  await deny(() => api('draft', { program: g.id, revision: 0, answers }), '오래된 초안 거부');
  const movie = (await api('video_reserve', { app: a.id, method: 'youtube', youtube_id: '123456789ab' })).id;
  await deny(
    () => q('select public.wonder_video_update($1,null,$2,null)', [movie, 'ready']),
    '학생이 직접 영상 승인 불가',
  );
  await as(null, 'service_role');
  await q('select public.wonder_video_update($1,null,$2,null)', [movie, 'ready']);
  await as(student);
  const submit = { program: g.id, video: movie, expected_version: 0, revision: a.revision, consent: true, answers };
  await deny(() => api('submit', { ...submit, consent: false }), '필수 동의');
  await deny(() => api('submit', { ...submit, answers: { ...answers, phone: '' } }), '연락처 없는 지원서 제출 차단');
  a = await api('submit', submit);
  yes(a.number && (await api('submit', submit)).number === a.number, '중복 제출 한 건');
  await as(admin);
  yes((await api('applicant_contact', { program: g.id, app: a.id })).phone === answers.phone, '관리자는 제출 연락처 확인');
  yes((await api('applicant_contact', { program: a.id, app: a.id })).phone === null, '다른 기수 경로의 연락처 조회 차단');
  assert.deepEqual(await api('applicant_contacts', { program: g.id, apps: [a.id, a.id] }), { [a.id]: answers.phone });
  assert.deepEqual(await api('applicant_contacts', { program: a.id, apps: [a.id] }), {});
  await api('reopen', { app: a.id, at: future });
  await as(student);
  await deny(
    () => api('submit', { ...submit, revision: a.revision, expected_version: a.version }),
    '이전 영상으로 보완 완료 불가',
  );
  await as(other);
  await deny(() => api('video_access', { id: movie }), '타인 영상');
  await deny(() => api('desk', { program: g.id }), '관리 목록 비공개');
  await deny(() => q('select * from wonder_private.applications'), '직접 조회 불가');
  await deny(() => api('retention_preview', { program: g.id }), '관리자만 보관 자료 조회');
  await as(admin);
  await deny(
    () =>
      api('payment', { app: a.id, kind: 'entry', value: 'confirmed', matched_name: '검증', matched_amount: 490000 }),
    '은행 대조 금액 재검증',
  );
  await api('payment', { app: a.id, kind: 'entry', value: 'confirmed', matched_name: '검증', matched_amount: 20000 });
  await api('distribute', { program: g.id });
  for (const m of [reviewer, second]) await api('assign', { app: a.id, member: m });
  const editForm = async (action, fields) => {
    const current = (await api('desk', { program: g.id })).program;
    return api(action, { program: current.id, revision: current.revision, ...fields });
  };
  const extraQuestion = '바꾸고 싶은 면접 습관은 무엇인가요?';
  const changedRubric = [{ label: '영상 전달력', max: 10 }];
  const applicationLabels = { phone: '면접 안내 받을 번호', school: '졸업 학교' };
  await editForm('application_settings', { questions: [extraQuestion], edit: false, labels: applicationLabels });
  const config = (await api('desk', { program: g.id })).program;
  yes(config.policy.questions[0] === extraQuestion && config.policy.edit === false, '접수 후 관리자 지원 문항·수정 허용 편집');
  assert.deepEqual(config.policy.application_labels, applicationLabels);
  await deny(() => editForm('application_settings', { questions: [], edit: false, labels: { bad_key: '잘못된 항목' } }),
    '지원서에 없는 항목의 문구 저장 차단');
  yes(!(await api('review_get', { app: a.id, stage: 'video' })).answers.extra[extraQuestion],
    '지원 문항 변경 뒤 먼저 접수된 답변 보존');
  await editForm('application_settings', { questions: pol.questions, edit: pol.edit, labels: {} });
  yes((await editForm('scoring_settings', { rubric: changedRubric })).updated === 1, '미심사 지원서에 새 심사 항목 적용');
  await as(reviewer);
  assert.deepEqual((await api('review_get', { app: a.id, stage: 'video' })).rubric, changedRubric);
  await deny(() => api('scoring_settings', { program: g.id, revision: config.revision, rubric: pol.rubric }), '심사위원의 항목 수정 차단');
  await as(admin);
  await editForm('scoring_settings', { rubric: pol.rubric });
  await as(reviewer);
  yes((await api('queue', { program: g.id, stage: 'video' })).length === 1, '배정 목록');
  await deny(() => api('applicant_contact', { program: g.id, app: a.id }), '배정된 심사위원은 지원서 연락처 조회 불가');
  await deny(() => api('applicant_contacts', { program: g.id, apps: [a.id] }), '심사위원은 지원자 연락처 파일을 내려받을 수 없음');
  const rv = {
    app: a.id,
    version: 1,
    stage: 'video',
    marks: { '전달력': 7 },
    notes: { question: '추가 질문', memo: '비공개' },
    done: true,
    recommendation: 'recommend',
    flag: false,
    revision: 0,
  };
  await api('review_save', rv);
  await deny(() => api('review_save', rv), '심사 충돌');
  await as(second);
  const initial = await api('review_get', { app: a.id, stage: 'video' });
  yes(!initial.review && !initial.previous, '독립 심사');
  await api('review_save', { ...rv, marks: { '전달력': 9 }, recommendation: 'hold' });
  await as(admin);
  const afterScoring = await editForm('scoring_settings', { rubric: changedRubric });
  yes(afterScoring.started && afterScoring.updated === 0, '심사 저장 뒤 기존 제출 건의 점수와 기준 보존');
  assert.deepEqual((await api('review_get', { app: a.id, stage: 'video' })).rubric, pol.rubric);
  await editForm('scoring_settings', { rubric: pol.rubric });
  const roster = (await api('desk', { program: g.id })).rows[0];
  yes(Number(roster.score) === 8 && roster.disagreement, '복수 심사 평균·이견');
  await api('decide', { app: a.id, stage: 'first', value: 'passed', at: future });
  await api('place_slot', { app: a.id, group: slot.id });
  await as(student);
  const hidden = await api('start', { program: g.id });
  yes(!hidden.first_result && !hidden.slot && !hidden.tryout && !JSON.stringify(hidden).includes('비공개'), '배정 후 발표 전에도 트라이아웃 안내 차단');
  yes(!(await api('home')).notices.some((n) => n.title.includes('전형 결과')), '예약 알림 조기 노출 차단');
  await as(admin);
  await api('decide', { app: a.id, stage: 'first', value: 'passed', at: past });
  await as(student);
  const firstResult = await api('start', { program: g.id });
  yes(firstResult.first_result === 'passed' && firstResult.tryout?.coach === pol.coach && firstResult.slot?.name === slot.name,
    '1차 합격 발표 후 본인에게 트라이아웃 안내와 일정 표시');
  await as(admin);
  await api('decide', { app: a.id, stage: 'final', value: 'passed', at: past });
  await as(student);
  await api('respond', { program: g.id, kind: 'registration', value: 'accepted' });
  await as(admin);
  await api('payment', { app: a.id, kind: 'tuition', value: 'confirmed' });
  await api('place_class', { app: a.id, group: deskBefore.groups[0].id });
  await api('place_class', { app: a.id, group: deskBefore.groups[0].id });
  let t = await api('training', { app: a.id });
  yes(t.receipt.enrolled && !t.eligible, '수강등록·조기 환급 차단');
  await as(reviewer);
  await api('guidance', { app: a.id, note: '답변을 먼저 요약해 보기', previous: '' });
  await deny(() => api('guidance', { app: a.id, note: '동시 수정', previous: '' }), '지도 방향 충돌');
  await as(student);
  const report = { summary: '배운 점', review: '수업 시간은 아쉬웠습니다.', change: '변화 기록', goal: '다음 목표' };
  const mine = await api('training', { app: a.id });
  yes(
    mine.guidance === '답변을 먼저 요약해 보기' && mine.diagnostics.length === 0 &&
      !JSON.stringify(mine).includes('비공개'),
    '지도 방향 공유와 내부 심사 분리',
  );
  await api('report', { app: a.id, week: 1, report, consent: false });
  await as(admin);
  yes((await api('public_reviews', { program: g.id })).length === 0, '홍보 비동의 제외');
  await as(student);
  await api('consent', { app: a.id, week: 1, consent: true });
  await as(admin);
  let pub = await api('public_reviews', { program: g.id });
  yes(pub[0].review === report.review && !pub[0].summary && !pub[0].name, '동의한 후기 한 문항만');
  await api('feature', { app: a.id, week: 1, value: true });
  yes((await api('archive', { program: g.id }))[0].featured, '내부 우수 후기 보관');
  await api('attendance', { app: a.id, week: 1, value: 'present' });
  await deny(() => api('refund', { app: a.id, value: 'approved' }), '과제 설정 누락 시 보류');
  const gr = (await api('desk', { program: g.id })).groups.find((x) => x.course_id);
  const task = (await json("select public.academy_api('create_task',$1) j", [
    JSON.stringify({ course_id: gr.course_id, title: '필수 과제', kind: 'text', due_at: '2023-01-05T00:00:00Z' }),
  ])).id;
  await api('task_required', { app: a.id, task, required: false });
  yes((await api('training', { app: a.id })).tasks_total === 0, '선택 과제 환급 집계 제외');
  await api('task_required', { app: a.id, task, required: true });
  await api('task_exception', { app: a.id, task, reason: '운영팀 예외 승인' });
  t = await api('training', { app: a.id });
  yes(t.eligible, '부정적 후기와 독립된 환급');
  const trainingClass = { program: g.id, class: gr.id };
  const sessionA = '10000000-0000-4000-8000-000000000021';
  const sessionB = '10000000-0000-4000-8000-000000000022';
  const sessionCancelled = '10000000-0000-4000-8000-000000000023';
  const studio = (session, revision, changes) => ({ ...trainingClass, session, revision, changes });
  await api('training_session_save', { ...trainingClass, session: sessionA, title: '보이스·스피치', starts_at: '2023-01-02T10:00Z' });
  await api('training_session_save', { ...trainingClass, session: sessionB, title: '실전 영상 답변', starts_at: '2023-01-04T10:00Z' });
  await api('training_session_save', {
    ...trainingClass, session: sessionCancelled, title: '취소된 회차', starts_at: '2023-01-05T10:00Z', cancelled: true,
  });
  t = await api('training', { app: a.id });
  yes(t.attendance_total === 2 && t.attendance_unrecorded === 2 && !t.eligible, '같은 주의 두 회차를 따로 계산하고 미기록 과거 집계를 막음');
  await deny(() => api('attendance', { app: a.id, week: 1, value: 'absent' }), '회차 주간에 주차 출석으로 덮어쓰기 불가');
  await deny(() => api('refund', { app: a.id, value: 'approved' }), '미기록 회차가 남으면 환급 승인 불가');
  await deny(() => api('training_attendance_save', studio(sessionCancelled, 1, [{ app: a.id, status: 'present' }])), '휴강 회차 출결 수정 차단');
  await as(student);
  await deny(() => api('training_class', { ...trainingClass, session: sessionA }), '수강생에게 반 전체 기록 미공개');
  await as(second);
  await deny(() => api('training_class', { ...trainingClass, session: sessionA }), '미담당 강사에게 기록 미공개');
  await as(reviewer);
  const sessionView = await api('training_class', { ...trainingClass, session: sessionA });
  yes(sessionView.attendance[0].status === null && sessionView.students[0].tasks[0].status === 'excused', '담당 반 출석과 미션 예외 확인');
  await deny(() => api('training_session_save', {
    ...trainingClass, session: '10000000-0000-4000-8000-000000000024', title: '임의 회차', starts_at: '2023-01-06T10:00Z',
  }), '회차 편집은 관리자 전용');
  await deny(() => api('training_attendance_save', studio(sessionA, 1, [
    { app: a.id, status: 'present' }, { app: 'ffffffff-ffff-4fff-8fff-ffffffffffff', status: 'present' },
  ])), '알 수 없는 수강생이 섞인 일괄 저장은 전체 취소');
  yes((await api('training_class', { ...trainingClass, session: sessionA })).attendance[0].status === null, '실패한 일괄 출결 원본 보존');
  await deny(() => api('training_attendance_save', studio(sessionB, 1, [{ app: a.id, status: 'excused' }])), '예외 인정 사유 필수');
  await assert.rejects(
    () => api('training_attendance_save', studio(sessionB, 1, [{ app: a.id, status: 'excused', reason: '   ' }])),
    /예외 인정 사유를 입력해 주세요/,
  );
  yes((await api('training_attendance_save', studio(sessionA, 1, [{ app: a.id, status: 'present' }]))).count === 1, '담당 강사 출석 저장');
  await deny(() => api('training_attendance_save', studio(sessionA, 1, [{ app: a.id, status: 'absent' }])), '다른 브라우저의 지난 출결 내용 덮어쓰기 방지');
  await api('training_attendance_save', studio(sessionB, 1, [{ app: a.id, status: 'excused', reason: '운영팀 예외 승인' }]));
  t = await api('training', { app: a.id });
  yes(t.present === 2 && t.attendance_total === 2 && t.reports === 1 && t.eligible, '회차 출석·주간 리포트·미션을 별도로 환급 집계');
  await as(admin);
  const oldEnrollment = (await api('desk', { program: g.id })).rows.find((x) => x.id === a.id).enrollment_id;
  await db.exec('reset role');
  const work = await json(
    "insert into academy_private.work(task_id,enrollment_id,state) values($1,$2,'submitted') returning id j",
    [task, oldEnrollment],
  );
  await q(
    "insert into academy_private.versions(work_id,number,body,request_id,submitted_at,late) values($1,1,'반 이동 전에 제출',gen_random_uuid(),'2023-01-04Z',false)",
    [work],
  );
  await as(admin);
  const nextGroup = deskBefore.groups.find((x) => x.id !== gr.id);
  await deny(() => api('place_class', { app: a.id, group: nextGroup.id }), '정원 미정인 반에 배정 방지');
  await api('group', { program: g.id, id: nextGroup.id, kind: 'class', name: nextGroup.name, capacity: 2 });
  await api('place_class', { app: a.id, group: nextGroup.id });
  t = await api('training', { app: a.id });
  yes(t.tasks_done === 1 && t.eligible && t.receipt.class !== 'A반', '반 이동 후 기존 제출·환급 인정 보존');
  await db.exec('reset role');
  yes(
    (await q('select id from academy_private.versions where work_id=$1', [work])).length === 1,
    '이전 반 제출 원본 보존',
  );
  await as(admin);
  await api('refund', { app: a.id, value: 'approved' });
  await deny(() => api('training_attendance_save', studio(sessionB, 2, [{ app: a.id, status: 'absent' }])), '환급 승인 후 회차 출결 수정 불가');
  await api('refund', { app: a.id, value: 'paid', reference: '검증 이체' });
  await api('refund', { app: a.id, value: 'paid', reference: '검증 이체' });
  await api('complete', { app: a.id, reason: '독립 운영에서 완주 확인' });
  const coreTraining = await api('training', { app: a.id });
  yes(
    coreTraining.receipt.completed && !coreTraining.receipt.care && coreTraining.allcare_available === false,
    '정규반 권한 연동 없이 완주와 환급 보존',
  );
  await assert.rejects(
    () => api('care', { app: a.id, start: past.slice(0, 10) }),
    /올케어 권한 연결을 준비 중/,
  );
  await db.exec('reset role');
  yes(
    !await json(
      "select exists(select 1 from pg_trigger where tgrelid='public.applications'::regclass and tgname='wonder_service_check') j",
    ),
    '모집·교육 설치가 기존 무료 신청 규칙을 변경하지 않음',
  );
  yes(!(await q('select * from wonder_private.care')).length, '독립 운영에서 정규반 권한 생성 차단');
  // 공용 권한에 영향을 주는 결합 검증은 이 메모리 DB에서만 수행한다.
  await db.exec(await fs.readFile('scripts/fixtures/wonder-shared-access.sql', 'utf8'));
  await q('update wonder_private.applications set completed_at=null where id=$1', [a.id]);
  await as(admin);
  await deny(() => api('care', { app: a.id, start: past.slice(0, 10) }), '환급과 완주 독립');
  await api('complete', { app: a.id, reason: '완주 기준 확인' });
  yes(!!(await api('training', { app: a.id })).receipt.care, '승인일 기준 올케어 자동 연결');
  await api('care', { app: a.id, start: past.slice(0, 10) });
  await api('care', { app: a.id, start: past.slice(0, 10) });
  await as(student);
  yes(await json('select public.monc_is_student() j'), '기존 정규반 권한');
  await api('outcome', { app: a.id, airline: '대한항공', round: '상반기', stage: '최종합격' });
  t = await api('training', { app: a.id });
  yes(
    t.outcomes[0].stage === '최종합격' && t.receipt.refund_state === 'paid' && t.receipt.refund_amount === 490000,
    '성장 기록·지급 기록',
  );
  yes(
    t.services.lecture === null && t.services.essay < t.receipt.care.ends_on && t.service_courses.essay,
    '서비스별 기간과 수업',
  );
  await deny(
    () =>
      q("insert into public.applications(member_id,lecture_id,payment_status) values($1,$2,'free')", [
        student,
        careCourse,
      ]),
    '제외된 서비스 직접 무료 신청 차단',
  );
  await q("insert into public.applications(member_id,challenges,payment_status) values($1,$2,'free')", [
    student,
    JSON.stringify([{ challenge: 'answer', round: 1 }]),
  ]);
  await db.exec('reset role');
  yes(
    (await q('select id from academy_private.enrollments where course_id=$1 and member_id=$2 and ends_on=$3', [
      essayCourse,
      student,
      t.services.essay,
    ])).length === 1,
    '개별 과목 수강권 실제 부여',
  );
  await q("insert into academy_students values('test1','approved',current_date+5)");
  await as(student);
  await q("insert into public.applications(member_id,lecture_id,payment_status) values($1,$2,'free')", [
    student,
    careCourse,
  ]);
  const extension = new Date(Date.parse(t.receipt.care.ends_on) + 864e5 * 5).toISOString().slice(0, 10);
  await deny(() => api('care_extend', { app: a.id, end: extension }), '학생 스스로 연장 불가');
  await as(admin);
  await api('care_extend', { app: a.id, end: extension });
  yes((await api('training', { app: a.id })).receipt.care.ends_on === extension, '정규반 종료일 연장');
  await as(student);
  await api('consent', { app: a.id, week: 1, consent: false });
  await as(admin);
  yes((await api('public_reviews', { program: g.id })).length === 0, '후기 철회');
  const copy = await api('clone', { program: g.id, slug: 'next-round', name: '다음 기수' });
  const cd = await api('desk', { program: copy });
  yes(
    cd.rows.length === 0 && cd.groups.length === 4 && cd.reviewers.length === 0 && !cd.program.starts_at,
    '기수 복제시 개인정보 제외',
  );
  yes(!cd.program.policy.report_deadlines && !cd.program.policy.email_enabled, '다음 기수 개별 일정·발송 초기화');
  yes(cd.program.policy.course === 'wondermonc', '다음 기수 교육 과정 연결 유지');
  yes((await api('retention_preview', { program: g.id })).count === 0, '운영 중인 기수 삭제 방지');
  await api('settings', {
    ...setting,
    program: copy,
    name: cd.program.name,
    revision: cd.program.revision,
    phase: 'finished',
    starts_at: '2020-01-01Z',
    closes_at: '2020-02-01Z',
  });
  await db.exec('reset role');
  const expired = await json(
    "insert into wonder_private.applications(program_id,member_id,version,submitted_at) values($1,$2,1,'2020-01-10Z') returning id j",
    [copy, other],
  );
  const expiredVideo = await json(
    "insert into wonder_private.videos(app_id,provider_id,state,expires_at) values($1,'0123456789abcdef0123456789abcdef','ready','2020-04-01Z') returning id j",
    [expired],
  );
  await q("insert into wonder_private.versions(app_id,version,answers,policy,video_id) values($1,1,'{}','{}',$2)", [
    expired,
    expiredVideo,
  ]);
  await as(admin);
  const expiredList = await api('retention_preview', { program: copy });
  yes(expiredList.count === 1, '종료 기수 만료 건수');
  await deny(() => api('retention_purge', { program: copy, check: 'stale' }), '오래된 만료 목록 차단');
  yes(
    (await api('retention_purge', { program: copy, check: expiredList.check })).count === 1 &&
      (await api('desk', { program: copy })).rows.length === 0,
    '지원·연결 평가 기록 삭제',
  );
  await as(null, 'service_role');
  yes(
    (await json('select public.wonder_cleanup_queue() j')).includes('0123456789abcdef0123456789abcdef'),
    '삭제 원본 공급자 정리 대기열',
  );
  await db.exec('reset role');
  const testProgram = await json(
    "insert into wonder_private.programs(slug,name,phase,policy) select 'wonder-qa-0123456789abcdef01234567','접수 검증','closed'," +
      " policy||'{\"course\":\"standalone\",\"share_preview\":false,\"email_enabled\":false,\"entry_fee\":0}'" +
      ' from wonder_private.programs where id=$1 returning id j',
    [g.id],
  );
  const testApp = await json(
    "insert into wonder_private.applications(program_id,member_id,number,version,entry_pay,draft) values($1,$2,90001,1,'confirmed','{\"name\":\"검수 지원자\"}') returning id j",
    [testProgram, other],
  );
  const removable = { program: testProgram, app: testApp };
  const testVideo = await json(
    "insert into wonder_private.videos(app_id,provider_id,state,expires_at) values($1,'storage:10000000-0000-4000-8000-000000000001','ready',now()+interval '10 days') returning id j",
    [testApp],
  );
  await q("insert into wonder_private.versions(app_id,version,answers,policy,video_id) values($1,1,'{}','{}',$2)", [testApp, testVideo]);
  await q("insert into wonder_private.reviews(app_id,version,member_id,stage,marks,notes,revision) values($1,1,$2,'video','{}','{}',1)", [testApp, reviewer]);
  const ownTest = await json('insert into wonder_private.applications(program_id,member_id) values($1,$2) returning id j', [g.id, admin]);
  await as(reviewer);
  await deny(() => api('delete_test_application', removable), '심사위원은 테스트 지원도 삭제할 수 없음');
  await as(admin);
  await deny(() => api('delete_test_application', { program: g.id, app: testApp }), '다른 기수의 지원서 삭제 방지');
  await deny(() => api('delete_test_application', { program: g.id, app: a.id }), '실제 지원서 삭제 방지');
  yes((await api('desk', { program: g.id })).rows.find((r) => r.id === ownTest).removable_test, '운영자 계정의 테스트 임시 저장 삭제 가능');
  yes((await api('delete_test_application', { program: g.id, app: ownTest })).ok, '정규 모집에서 운영자 테스트 지원만 삭제');
  yes((await api('desk', { program: testProgram })).rows[0].removable_test, '전용 검증 기수에 테스트 삭제 표시');
  await db.exec('reset role');
  await q('update wonder_private.applications set first_at=now() where id=$1', [testApp]);
  await as(admin);
  await deny(() => api('delete_test_application', removable), '발표 시각 기록이 생긴 뒤에는 삭제 차단');
  await db.exec('reset role');
  await q('update wonder_private.applications set first_at=null where id=$1', [testApp]);
  await as(admin);
  const browserTest = ['1', 'test-delete', 'test-class', 'test-score-sort'].includes(process.env.WONDER_BROWSER);
  if (!browserTest || process.env.WONDER_BROWSER === 'test-score-sort') {
    yes((await api('delete_test_application', removable)).ok, '테스트 지원 삭제');
    yes(!(await api('desk', { program: testProgram })).rows.length, '삭제한 지원이 목록에서 사라짐');
  }
  await as(null, 'service_role');
  yes((await json('select public.wonder_refresh_reminders() j')) === 0, '완주 및 종료된 과제 반복 알림 방지');
  await db.exec('reset role');
  await q(
    "update wonder_private.programs set policy=policy||jsonb_build_object('email_enabled',true,'report_deadlines',jsonb_build_array(now()-interval '1 hour')) where id=$1",
    [copy],
  );
  const currentE = await json(
    "insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on) values($1,$2,'일정 검증',current_date-2,current_date+2) returning id j",
    [essayCourse, other],
  );
  const reminding = await json(
    'insert into wonder_private.applications(program_id,member_id,enrollment_id) values($1,$2,$3) returning id j',
    [copy, other, currentE],
  );
  await q(
    "insert into academy_private.tasks(course_id,title,kind,due_at) values($1,'제출 확인','text',now()-interval '1 hour')",
    [essayCourse],
  );
  await as(null, 'service_role');
  yes(
    await json('select public.wonder_refresh_reminders() j') === 2 &&
      await json('select public.wonder_refresh_reminders() j') === 0,
    '미제출 과제와 리포트 알림 각각 한 번',
  );
  const claimed = await json('select public.wonder_mail_claim() j');
  yes(
    claimed.length === 2 && claimed.every((n) => n.training_app === reminding),
    '교육 알림 메일 발송 대기와 실제 훈련 링크',
  );
  yes(
    await json('select public.wonder_mail_valid($1,$2) j', [claimed[0].id, claimed[0].lease]),
    '발송 직전 권한 재확인',
  );
  await db.exec('reset role');
  await q('update wonder_private.programs set policy=policy||\'{"email_enabled":false}\'::jsonb where id=$1', [copy]);
  await as(null, 'service_role');
  yes(
    !await json('select public.wonder_mail_valid($1,$2) j', [claimed[0].id, claimed[0].lease]),
    '발송 설정 취소 반영',
  );
  const { checkPrivateIntake } = await import('./wonder-private-intake-tests.mjs');
  const privateIntake = await checkPrivateIntake({ db, json, q, as, api, yes, deny, admin, student, other, reviewer, source: g.id, answers });
  const context = {
    as,
    api,
    json,
    admin,
    student,
    reviewer,
    second,
    other,
    program: g.id,
    app: a.id,
    exampleMembers: ids.slice(5),
    privateIntake,
  };
  let example;
  if (['1', 'test-score-sort'].includes(process.env.WONDER_BROWSER) || process.argv.includes('--preview')) {
    const { exampleCohort } = await import('./wonder-preview-data.mjs');
    example = await exampleCohort(context);
    await as(admin);
    const exampleRow = async () => (await api('desk', { program: example.program })).rows.find((row) => row.id === example.app);
    let scoreRow = await exampleRow();
    yes(scoreRow.assigned === 3 && scoreRow.reviewed === 1 && scoreRow.video_total === 16 && scoreRow.video_maximum === 60,
      '신규 접수 세 명 공동 배정 및 1인 완료 부분 합계');
    for (const [member, score] of [[admin, 0], [second, 10]]) {
      await as(member);
      await api('review_save', { app: example.app, version: 1, stage: 'video', revision: 0,
        marks: { '답변의 구체성': score, '전달력': score }, notes: {}, done: true, recommendation: member === second ? 'hold' : 'recommend' });
    }
    await as(second);
    await api('review_save', { app: example.app, version: 1, stage: 'video', revision: 1,
      marks: { '답변의 구체성': 10, '전달력': 10 }, notes: {}, done: true });
    yes((await api('review_get', { app: example.app, stage: 'video' })).review.recommendation === 'hold',
      '추천 의견을 생략하고 저장해도 기존 보류 평가 유지');
    await as(admin);
    scoreRow = await exampleRow();
    yes(scoreRow.reviewed === 3 && scoreRow.video_total === 36 && scoreRow.video_held === 1 &&
      scoreRow.video_reviews.some((v) => v.score === 0), '세 심사위원 합산, 완료된 보류와 0점 반영');
    const totalsScope = { program: example.program };
    await as(student);
    await deny(() => api('review_totals', totalsScope), '지원자가 공개 주소로 합계 조회 불가');
    await deny(() => api('reviewer_remove', { ...totalsScope, member: reviewer }), '지원자가 심사위원을 배정 해제할 수 없음');
    await as(reviewer);
    await deny(() => api('review_first_result', { ...totalsScope, app: example.reviewApp, value: 'passed' }),
      '일반 심사위원이 합산 화면에서 선발 결과를 저장할 수 없음');
    const reviewerHome = await api('home');
    yes(reviewerHome.desks.find(({ id }) => id === example.program).joint_video_review, '공동 심사위원에게 합산 메뉴 노출');
    await deny(() => api('review_totals', { program: g.id }), '다른 기수의 합산 점수는 해당 공동 심사에서만 조회');
    await db.exec('reset role');
    await q('delete from wonder_private.assignments where app_id=$1 and member_id=$2', [example.reviewApp, reviewer]);
    await as(reviewer);
    const rows = await api('review_totals', totalsScope);
    const total = rows.find((row) => row.id === example.app);
    yes(rows.length === 3 && !rows.some((row) => row.id === example.reviewApp), '합계도 배정된 지원자만 조회');
    assert.deepEqual(rows.map(({ submission_order }) => submission_order), [1, 3, 4]);
    assert.deepEqual(total, { id: example.app, number: scoreRow.number, submission_order: 1, name: scoreRow.name, assigned: 3, reviewed: 3,
      video_total: 36, video_maximum: 60, video_extra: 0, video_held: 1 });
    const queue = await api('queue', { ...totalsScope, stage: 'video' });
    assert.deepEqual(queue.map(({ id, submission_order }) => [id, submission_order]),
      rows.map(({ id, submission_order }) => [id, submission_order]));
    yes((await api('review_get', { app: example.app, stage: 'video' })).submission_order === total.submission_order,
      '영상 심사표 번호가 합산 목록의 제출순 번호와 일치');
    await deny(() => api('review_get', { app: example.reviewApp, stage: 'video' }), '미배정 영상의 심사표 조회 차단');
    await as(admin);
    await api('assign', { app: example.reviewApp, member: reviewer });
    await db.exec('reset role');
    await q('delete from wonder_private.assignments where app_id=$1 and member_id=$2', [example.reviewApp, admin]);
    await as(admin);
    const held = { app: example.reviewApp, version: 1, stage: 'video', done: false, recommendation: 'hold', notes: {} };
    await api('review_save', { ...held, revision: 0, marks: { '답변의 구체성': 7 } });
    const heldTotal = async () => (await api('review_totals', totalsScope)).find(({ id }) => id === example.reviewApp);
    yes((await heldTotal()).video_total === null, '보류에 일부 항목만 채우면 합계에 반영하지 않음');
    await api('review_save', { ...held, revision: 1, marks: { '답변의 구체성': 7, '전달력': 0 } });
    for (const member of [admin, reviewer, second]) {
      await as(member);
      const row = await heldTotal();
      yes(row.assigned === 2 && row.reviewed === 0 && row.video_extra === 1 &&
        row.video_held === 1 && row.video_total === 7 && row.video_maximum === 60,
        '배정 밖 관리자 보류 점수를 각 심사위원에게 같은 합계로 표시');
    }
    await db.exec('reset role');
    await db.exec('begin');
    await q("update wonder_private.programs set policy=policy||'{\"video_review_panel_only\":true}'::jsonb where id=$1", [example.program]);
    await q("update wonder_private.reviewers set display_name='마스터 관리자' where program_id=$1 and member_id=$2", [example.program, admin]);
    await as(admin);
    yes((await heldTotal()).video_total === null, '명단 기준 기수의 배정 외 점수는 합산에서 제외');
    await db.exec('savepoint unassigned_review');
    await assert.rejects(() => api('review_save', { ...held, revision: 2, marks: { '답변의 구체성': 7, '전달력': 0 } }),
      { code: '42501', message: '배정된 영상 심사위원만 평가를 저장할 수 있습니다.' });
    await db.exec('rollback to savepoint unassigned_review');
    await api('assign', { app: example.reviewApp, member: admin });
    const masterDesk = await api('desk', totalsScope);
    const masterScore = masterDesk.rows.find(({ id }) => id === example.reviewApp);
    yes(masterDesk.reviewers.some(({ name, id }) => name === '마스터 관리자' && id === admin) &&
      masterScore.video_reviews.some(({ name, score, extra }) => name === '마스터 관리자' && score === 7 && !extra),
      '기수 심사위원 명단과 심사 합계에서 동일한 관리자 표시 이름 사용');
    for (const member of [admin, reviewer, second]) {
      await as(member);
      const row = await heldTotal();
      yes(row.assigned === 3 && row.video_total === 7 && row.video_extra === 0 && row.video_maximum === 60,
        '지정한 세 심사석의 배점과 기존 관리자 보류 점수 유지');
    }
    await as(admin);
    const removeMaster = { ...totalsScope, member: admin };
    yes((await api('reviewer_remove', removeMaster)).removed, '관리자 심사석 배정 해제');
    assert.equal((await api('reviewer_remove', removeMaster)).removed, false);
    await db.exec('reset role');
    await q("update wonder_private.programs set policy=policy-'video_review_panel_only' where id=$1", [example.program]);
    await as(admin);
    yes((await heldTotal()).video_total === null, '해제된 관리자의 기존 평가는 별도 관리자 점수로도 집계되지 않음');
    await db.exec('savepoint removed_review');
    await assert.rejects(() => api('review_save', { ...held, revision: 2, marks: { '답변의 구체성': 7, '전달력': 0 } }),
      { code: '42501', message: '이 기수의 심사위원 배정이 해제됐습니다.' });
    await db.exec('rollback to savepoint removed_review');
    await api('reviewer', removeMaster);
    const restored = await api('desk', totalsScope);
    yes(restored.reviewers.some((r) => r.id === admin && r.name === '마스터 관리자') &&
      (await heldTotal()).video_total === 7, '다시 배정하면 심사석 표시명과 기존 점수 복구');
    await db.exec('reset role; rollback');
    yes(await json("select count(v.uploaded_at)=4 and bool_and(v.expires_at-v.uploaded_at=interval '10 days') j" +
      " from wonder_private.videos v join wonder_private.applications a on a.id=v.app_id where a.program_id=$1",
    [example.program]), '검토 기수 영상은 업로드 확인 후 10일 보관');
    if (process.env.WONDER_BROWSER === '1') {
      const provider = '0123456789abcdef0123456789abcde0';
      const uploaded = await json(
        "insert into wonder_private.videos(app_id,provider_id,state,created_at,expires_at,uploaded_at)" +
        " values($1,$2,'ready',now()-interval '2 days',now()+interval '8 days',now()-interval '2 days') returning id j",
        [example.app, provider],
      );
      const before = await json('select expires_at::text j from wonder_private.videos where id=$1', [uploaded]);
      await as(null, 'service_role');
      await json("select public.wonder_video_update($1,$2,'ready',8) j", [uploaded, provider]);
      yes(!(await json('select public.wonder_cleanup_queue() j')).includes(provider), '업로드 완료 영상은 하루 뒤에도 보관');
      await db.exec('reset role');
      yes(await json('select expires_at::text j from wonder_private.videos where id=$1', [uploaded]) === before,
        '영상 상태를 다시 조회해도 보관 기간 미연장');
    }
  }
  if (browserTest) {
    if (example) {
      for (const member of [admin, second]) {
        await as(member);
        await api('review_save', { app: example.nextReview, version: 1, stage: 'video', revision: 0,
          marks: { '답변의 구체성': 10, '전달력': 10 }, notes: {}, done: true, recommendation: 'recommend' });
      }
      await db.exec('reset role');
      await q("update wonder_private.reviewers set display_name='마스터 관리자' where program_id=$1 and member_id=$2",
        [example.program, admin]);
      const interviewApp = await json('select id j from wonder_private.applications where program_id=$1 and member_id=$2',
        [example.program, example.passedMember]);
      const finalChoice = { program: example.program, app: interviewApp, value: 'passed', previous: null };
      await as(example.passedMember);
      await deny(() => api('review_final_result', finalChoice), '대면면접 지원자는 최종 결과를 저장할 수 없음');
      await as(reviewer);
      await deny(() => api('review_final_result', finalChoice), '일반 심사위원은 최종 결과를 저장할 수 없음');
      await db.exec('reset role');
      await q("update public.members set role='admin' where id=$1", [other]);
      await as(other);
      await deny(() => api('review_final_result', finalChoice), '이 기수의 마스터 관리자가 아닌 관리자는 빠른 저장 불가');
      await db.exec('reset role');
      await q("update public.members set role='member' where id=$1", [other]);
      await as(admin);
      await deny(() => api('review_final_result', { ...finalChoice, app: a.id }), '다른 모집의 지원자에게 결과 저장 불가');
      await deny(() => api('review_final_result', { ...finalChoice, app: example.reviewApp }), '1차 미합격자에게 결과 저장 불가');
      await deny(() => api('review_final_result', { ...finalChoice, app: example.app, value: 'failed', previous: 'passed' }),
        '발표한 결과는 대면면접 명단에서 변경 불가');
      await api('decide', { app: interviewApp, stage: 'final', value: 'passed', at: future });
      await deny(() => api('review_final_result', { ...finalChoice, value: 'failed', previous: 'passed' }),
        '예약 발표한 결과는 대면면접 명단에서 변경 불가');
      await db.exec('reset role');
      await q("update wonder_private.applications set final_result=null, final_at=null, reply_due=$2 where id=$1",
        [interviewApp, future]);
      await as(admin);
      await api('review_final_result', finalChoice);
      await deny(() => api('review_final_result', { ...finalChoice, value: 'failed' }),
        '다른 창이 먼저 저장한 최종 결과의 덮어쓰기 차단');
      const saved = (await api('desk', { program: example.program })).rows.find(({ id }) => id === interviewApp);
      yes(saved.final_result === 'passed' && saved.final_at === null && Date.parse(saved.reply_due) === Date.parse(future),
        '최종 결과는 비공개 저장되며 기존 등록 응답 기한은 유지');
      await db.exec('reset role');
      await q('update wonder_private.applications set final_result=null where id=$1', [interviewApp]);
      await q("update wonder_private.versions set answers=jsonb_set(answers,'{phone}',to_jsonb('01012345678'::text)) where app_id=$1", [example.nextReview]);
      await q("update wonder_private.applications set submitted_at=(select min(submitted_at)-interval '1 day'" +
        " from wonder_private.applications where program_id=$1) where id=$2", [example.program, example.reviewApp]);
    }
    await db.exec('reset role');
    const classProgram = await json(
      "insert into wonder_private.programs(slug,name,phase,policy)" +
        " select 'wonder-class-preview','원더몬크 1기','finished',policy from wonder_private.programs where id=$1 returning id j",
      [g.id],
    );
    const course = await json("insert into academy_private.courses(title) values('원더몬크 1기 · A반') returning id j");
    const group = await json(
      "insert into wonder_private.groups(program_id,kind,name,capacity,course_id,teacher) values($1,'class','A반',7,$2,$3) returning id j",
      [classProgram, course, reviewer],
    );
    const mission = await json(
      "insert into academy_private.tasks(course_id,title,kind,due_at) values($1,'자기소개 1분 영상','video','2023-01-04Z') returning id j",
      [course],
    );
    let classStudentApp;
    for (const [i, name] of ['정유라', '윤서린', '김지민'].entries()) {
      const enrollment = await json(
        "insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on) values($1,$2,$3,'2023-01-01','2023-01-07') returning id j",
        [course, ids[i + 5], name],
      );
      const memberApp = await json(
        "insert into wonder_private.applications(program_id,member_id,number,version,draft,entry_pay,tuition_pay,class_id,enrollment_id,final_result,final_at)" +
          " values($1,$2,$3,1,jsonb_build_object('name',$4::text),'confirmed','confirmed',$5,$6,'passed','2023-01-01Z') returning id j",
        [classProgram, ids[i + 5], 90101 + i, name, group, enrollment],
      );
      if (i === 2) classStudentApp = memberApp;
      if (i < 2) {
        const submission = await json(
          "insert into academy_private.work(task_id,enrollment_id,state) values($1,$2,'submitted') returning id j", [mission, enrollment],
        );
        await q(
          "insert into academy_private.versions(work_id,number,body,request_id,submitted_at,late) values($1,1,'검증',gen_random_uuid(),$2,$3)",
          [submission, i === 0 ? '2023-01-03Z' : '2023-01-05Z', i === 1],
        );
      }
    }
    const { browserCheck } = await import('./wonder-browser-tests.mjs');
    await browserCheck({ ...context, example, testProgram, classFixture: {
      program: classProgram, group, student: ids[7], app: classStudentApp, mission,
    } });
  }
  await db.exec('reset role');
  yes(await json(
    "select not exists(select 1 from wonder_private.reviews where app_id=$1)" +
      " and exists(select 1 from wonder_private.video_deletions where provider_id='storage:10000000-0000-4000-8000-000000000001')" +
      " and exists(select 1 from wonder_private.events where program_id=$2 and actor=$3 and action='delete_test_application' and detail->>'number'='90001')" +
      ' and exists(select 1 from public.members where id=$4) j',
    [testApp, testProgram, admin, other],
  ), '연결 평가 삭제·파일 정리 예약·삭제 이력·회원 계정 유지');
  const { checkIntake } = await import('./wonder-intake-tests.mjs');
  await checkIntake({ db, q, as, api, admin, reviewer, second, setting, answers });
  await db.exec('reset role');
  await db.exec(await fs.readFile('supabase/migrations/20261216113729_wonder_week_plan.sql', 'utf8'));
  const { installCredit, checkCredit } = await import('./wonder-credit-tests.mjs');
  await installCredit(db);
  await db.exec(await fs.readFile('supabase/migrations/20261222131727_wonder_intro_peer.sql','utf8'));
  await db.exec(await fs.readFile('supabase/migrations/20261222134302_wonder_fullbody_video.sql','utf8'));
  await db.exec(await fs.readFile('supabase/migrations/20261222140618_wonder_video_replies.sql','utf8'));
  await db.exec(await fs.readFile('supabase/migrations/20261222141814_wonder_daily_video_autoshare.sql','utf8'));
  const { checkDailyFeed } = await import('./wonder-feed-tests.mjs');
  if (process.argv.includes('--preview')) await checkDailyFeed({ db, json, q, as, ids, yes, deny });
  const { checkWeekPlan } = await import('./wonder-week-plan-tests.mjs');
  await checkWeekPlan({ db, json, as, ids, yes, deny });
  const { checkWeekRelease } = await import('./wonder-week-release-tests.mjs');
  await checkWeekRelease({ db, json, as, api, ids, yes, deny });
  await checkCredit({ db, json, as, api, ids, yes, deny });
  if (!process.argv.includes('--preview')) {
    const { checkPlacement } = await import('./wonder-placement-tests.mjs');
    await checkPlacement({ db, q, json, as, ids, yes, deny, pol });
    await db.exec('reset role');
    await db.exec(await fs.readFile('supabase/migrations/20261222142835_wonder_teacher_feed.sql','utf8'));
    await checkDailyFeed({ db, json, q, as, ids, yes, deny, teacherChecks:true });
    const { checkQR } = await import('./wonder-qr-tests.mjs');
    await checkQR({ db, as, ids, q, json, yes, deny, api });
    await db.exec(await fs.readFile('supabase/migrations/20261222115007_wonder_weekly_mission_deadlines.sql','utf8'));
    const { checkWeeklyMission } = await import('./wonder-weekly-mission-tests.mjs');
    await checkWeeklyMission({ db, as, ids, q, json, yes, deny, api });
    const { checkTuition } = await import('./wonder-class-tuition-tests.mjs');
    await checkTuition({ db, as, ids, q, json, yes, deny });
    const { checkIssues } = await import('./wonder-issue-tests.mjs');
    await checkIssues({ db, as, ids, q, json, yes, deny });
    await db.exec('reset role');
    await db.exec(await fs.readFile('supabase/migrations/20261223105732_wonder_admin_practice.sql','utf8'));
    const { checkPractice } = await import('./wonder-practice-tests.mjs');
    await checkPractice({ db, as, api, json, q, ids, yes, deny });
    const { checkAdvanced } = await import('./wonder-advanced-tests.mjs');
    await checkAdvanced({ db, json, q, as, ids, yes, deny });
  }
  console.log('원더몬크 운영 흐름·권한 검증 통과 (' + checks + '개 판정)');
  if (process.argv.includes('--preview')) {
    const { servePreview } = await import('./wonder-preview.mjs');
    await servePreview({ ...context, example });
  }
} catch (e) {
  console.error(e.stack || e.message, e.detail || '', e.where || '', e.position || '');
  process.exitCode = 1;
} finally {
  await db.close();
}
