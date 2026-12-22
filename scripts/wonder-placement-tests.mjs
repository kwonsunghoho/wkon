import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

export async function checkPlacement({ db, q, json, as, ids, yes, deny, pol }) {
  await db.exec('reset role');
  const program = randomUUID(),
    [admin, student, other, extra] = ids;
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
  await q("update wonder_private.programs set slug='wonder-previous' where slug='wonder-1'");
  await q("insert into wonder_private.programs(id,slug,name,policy) values($1,'wonder-1','편성 검증',$2)", [
    program,
    pol,
  ]);
  const groups = await q(
    "insert into wonder_private.groups(program_id,kind,name,capacity) select $1,'class',s||'반',0 from generate_series(1,4) s returning id",
    [program],
  );
  const group = groups[0].id;
  const add = (id, user, name, result) =>
    q(
      `insert into wonder_private.applications(id,program_id,member_id,draft,version,first_result,final_result)
    values($1,$2,$3,jsonb_build_object('name',$4::text),1,'passed',$5)`,
      [id, program, user, name, result],
    );
  await add(a, student, '이하늘', 'passed');
  await add(b, other, '김하늘', 'passed');
  await add(c, extra, '강하늘', 'failed');
  const log = await readFile('supabase/migrations/20261216130500_wonder_log_first_class.sql', 'utf8');
  await db.exec(
    log.slice(
      log.indexOf('create table wonder_private.log_classes'),
      log.indexOf('create table wonder_private.log_permissions'),
    ),
  );
  await db.exec(await readFile('supabase/migrations/20261222055200_wonder_placement.sql', 'utf8'));
  await db.exec(await readFile('supabase/migrations/20261222060500_wonder_placement_availability.sql', 'utf8'));
  const day = '수업 희망 요일 : 화요일  or 토요일 중 택1 (복수 선택가능합니다)';
  await q(
    `with video as (insert into wonder_private.videos(app_id,expires_at) values($1,now()) returning id)
    insert into wonder_private.versions(app_id,version,answers,policy,video_id)
    select $1,1,$2,'{}',id from video`,
    [a, { extra: { [day]: '토요일', 기타: '비공개 답변' } }],
  );
  const call = (action = 'load', items, target = group) =>
    json('select public.wonder_placement($1) j', [JSON.stringify({ program, action, items, group: target })]);
  const pair = [{ id: a }, { id: b }],
    planned = pair.map((item) => ({ ...item, planned: group }));
  await as(student);
  await deny(() => call(), '학생 가배정 조회 차단');
  await deny(() => call('plan', pair), '학생 가배정 저장 차단');
  await deny(() => q('select * from wonder_private.placements'), '원본 비공개');
  await as(admin);
  const initial = await call();
  yes(
    initial.placements[a].preferred_day === '토요일' &&
      initial.placements[b].preferred_day === null &&
      !JSON.stringify(initial).includes('비공개 답변'),
    '제출본의 희망 요일만 표시하고 미기재와 구분',
  );
  yes(
    initial.placements[b].seq === 1 && initial.placements[a].seq === 2 && !initial.placements[c],
    '최종 합격자만 가나다순',
  );
  await deny(() => call('plan', pair, groups[3].id), '4반 제외');
  await deny(() => call('plan', [{ id: a }, { id: a }]), '중복 차단');
  await deny(() => call('plan', [{ id: a }, { id: c }]), '불합격자 혼입 차단');
  yes((await call('plan', pair)).count === 2, '발표 전·정원 미정 가배정');
  await db.exec('reset role');
  await assert.rejects(q('update wonder_private.groups set capacity=1 where id=$1', [group]), /가배정/);
  await as(admin);
  await deny(() => call('plan', pair, groups[1].id), '다른 관리자의 변경 보호');
  await deny(() => call('confirm', planned), '정원 미정 확정 차단');
  await call('clear', planned);
  await db.exec('reset role');
  await q("update wonder_private.applications set final_result='passed' where id=$1", [c]);
  await q('update wonder_private.groups set capacity=1 where id=$1', [group]);
  await as(admin);
  const after = await call();
  yes(
    after.placements[b].seq === 1 && after.placements[c].seq === 3 && !after.placements[b].planned,
    '가배정 해제·추가 합격은 끝번호',
  );
  await deny(() => call('plan', pair), '정원 초과 방지');
  await db.exec('reset role');
  await q('update wonder_private.groups set capacity=2 where id=$1', [group]);
  await q(
    "update wonder_private.applications set final_at=now(),reply='accepted',tuition_pay='confirmed' where id=$1",
    [[a, b].sort()[0]],
  );
  await as(admin);
  await call('plan', pair);
  await assert.rejects(call('confirm', planned), /합격 발표/);
  yes(
    (await call()).rows.every((r) => !r.class_id && !r.enrollment_id),
    '일부만 수강 등록하지 않음',
  );
  await db.exec('reset role');
  await q(
    "update wonder_private.applications set final_at=now(),reply='accepted',tuition_pay='confirmed' where id=$1",
    [[a, b].sort()[1]],
  );
  await db.exec((await readFile('supabase/migrations/20261222062500_wonder_direct_join.sql', 'utf8')).replaceAll('\r\n','\n'));
  const api = (act, p) => json('select public.wonder_api($1,$2) j', [act, JSON.stringify(p)]);
  const teachers = [randomUUID(), randomUUID(), randomUUID()];
  const [first, second, third] = teachers;
  for (const id of teachers) {
    await q("insert into public.members(id,name,role,verified_at,agreed_at) values($1,'담당자','member',now(),now())", [
      id,
    ]);
    await q('insert into wonder_private.reviewers(program_id,member_id) values($1,$2)', [program, id]);
  }
  const fourth = randomUUID();
  await db.exec('create schema monc_access; create table monc_access.teachers(member_id uuid primary key,name text)');
  await q("insert into public.members(id,name,role,verified_at,agreed_at) values($1,'강사','member',now(),now())", [
    fourth,
  ]);
  await q("insert into monc_access.teachers values($1,'강사'),($2,'겸임')", [fourth, first]);
  await q('update wonder_private.groups set teacher=$1 where id=$2', [first, group]);
  await db.exec(await readFile('supabase/migrations/20261222083500_wonder_class_teachers.sql', 'utf8'));
  const form = { program, id: group, name: '1반', capacity: 2, kind: 'class' };
  const save = (previous_teachers, teachers) => api('group', { ...form, previous_teachers, teachers });
  const assigned = async () =>
    (await call()).groups
      .find((x) => x.id === group)
      .teachers.map((t) => t.id)
      .sort();
  await as(admin);
  assert.deepEqual(await assigned(), [first]);
  assert.deepEqual(
    (await call()).class_instructors.map((r) => r.id),
    [fourth],
  );
  await deny(() => save([first], [first, student]), '기수 미등록 담당자 차단');
  await deny(() => save([first], [first, first]), '중복 담당자 차단');
  await save([first], [first, second]);
  await deny(() => save([first], [third]), '동시 수정 차단');
  await deny(() => api('group', { ...form, teacher: first }), '이전 화면의 복수 배정 덮어쓰기 차단');
  assert.deepEqual(await assigned(), [first, second].sort());
  await call('confirm', planned);
  const done = await call();
  yes(
    done.rows.filter((r) => r.class_id === group && r.enrollment_id).length === 2 && !done.placements[a].planned,
    '수강 등록·가배정 정리',
  );
  await deny(() => call('confirm', planned), '이중 확정 차단');

  const staff = async () => {
    await db.exec('reset role');
    return (
      await q(
        'select member_id from academy_private.staff s join wonder_private.groups g on g.course_id=s.course_id where g.id=$1',
        [group],
      )
    )
      .map((r) => r.member_id)
      .sort();
  };
  assert.deepEqual(await staff(), [first, second].sort());
  const feed = () => json("select public.wonder_feed('desk',$1) j", [{ class: group }]);
  for (const id of [first, second]) {
    await as(id);
    yes((await api('students', { program })).length === 2, '담당 학생 확인');
    yes((await api('training', { app: a })).can_teach, '공동 담당 기록 권한');
    yes((await api('training_classes', { program })).length === 1, '담당 반만 표시');
    await api('training_class', { program, class: group });
    await feed();
    await deny(() => api('training_class', { program, class: groups[1].id }), '다른 반 차단');
    await deny(() => save([first, second], []), '관리자만 담당자 수정');
    await deny(() => q('select * from wonder_private.class_teachers'), '담당자 원본 비공개');
  }
  await api('guidance', { app: a, note: '공동 지도', previous: '' });
  await as(first);
  yes((await api('training', { app: a })).guidance === '공동 지도', '공동 지도 기록 반영');
  await as(admin);
  await save([second, first], teachers);
  assert.deepEqual(await staff(), [...teachers].sort());
  await as(admin);
  const all = [...teachers, fourth];
  await save(teachers, all);
  assert.deepEqual(await assigned(), [...all].sort());
  assert.deepEqual(await staff(), [...all].sort());
  await as(fourth);
  yes(
    (await api('home', {})).desks.some((x) => x.id === program),
    '심사위원이 아닌 공동 담당자 운영 화면 진입',
  );
  yes((await api('training', { app: a })).can_teach, '네 번째 강사도 담당 학생 지도');
  await as(admin);
  yes(!(await call()).reviewers.some((x) => x.id === fourth), '수업 담당자에게 심사 권한 추가 안 함');
  await save(all, [third]);
  assert.deepEqual(await staff(), [third]);
  await as(fourth);
  await deny(() => api('training', { app: a }), '담당 해제 후 기록 차단');
  await deny(feed, '담당 해제 후 피드 차단');
  await as(admin);
  await save([third], []);
  assert.deepEqual(await staff(), []);
  await q(
    'insert into academy_private.staff(course_id,member_id) select course_id,$1 from wonder_private.groups where id=$2',
    [third, group],
  );
  await as(admin);
  await save([], [third, second]);
  await save([third, second], []);
  assert.deepEqual(await staff(), [third]);
  await as(admin);
  const slot = { program, name: '면접', capacity: 3, kind: 'slot', teacher: first };
  await api('group', slot);
  yes(
    (await call()).groups.some((x) => x.kind === 'slot' && x.teacher === first),
    '면접 시간 단일 담당 유지',
  );

  await db.exec('reset role');
  const [fresh, draft, outsider, expired] = ids.slice(4);
  const join = (act = 'status', ticket = null) => json('select public.wonder_direct_join($1,$2) j', [act, ticket]);
  await q("update wonder_private.programs set phase='closed',policy=policy-'seats' where id=$1", [program]);
  await q('update wonder_private.groups set capacity=3 where id=$1', [group]);
  await q(
    `insert into wonder_private.applications(program_id,member_id,draft)
    values($1,$2,'{"availability":"평일 오후"}')`,
    [program, draft],
  );
  for (const id of [fresh, draft, expired, student]) {
    await q(
      'insert into wonder_private.direct_invites(program_id,member_id,expires_at) values($1,$2,now()+$3::interval)',
      [program, id, id === expired ? '-1 hour' : '1 day'],
    );
  }
  await as(null, 'anon');
  await deny(() => join(), '익명 초대 차단');
  await as(fresh);
  const invite = await join();
  yes(invite.state === 'invited' && invite.ticket, '초대 대상만 본인 초대 확인');
  await deny(() => q('select * from wonder_private.direct_invites'), '초대 명단 비공개');
  await deny(() => join('accept', randomUUID()), '다른 초대로 수락 불가');
  await as(outsider);
  yes((await join('accept', invite.ticket)).state === 'unavailable', '전달받은 비대상자 차단');
  await as(student);
  yes((await join()).state === 'unavailable', '기존 지원자 전형 보존');
  await as(expired);
  yes((await join()).state === 'unavailable', '만료 차단');
  await as(draft);
  await deny(() => join('accept', invite.ticket), '계정 전환 후 재확인');
  const accepted = await join('accept', (await join()).ticket);
  yes(accepted.state === 'joined' && accepted.seq === 4, '작성 중 기록으로 수락');
  await as(fresh);
  const freshResult = await join('accept', invite.ticket);
  assert.deepEqual(await join('accept', invite.ticket), freshResult);
  yes(freshResult.seq === 5 && (await api('start', { program })).direct, '직접 합류와 내 원더몬크 재진입');
  await deny(() => api('draft', { program, revision: 1, answers: {} }), '합류 후 지원서 덮어쓰기 차단');
  await as(admin);
  const direct = (await call()).rows.filter((r) => r.direct_joined_at);
  yes(
    direct.length === 2 &&
      direct.every(
        (r) =>
          !r.number &&
          !r.version &&
          !r.first_result &&
          r.reply === 'accepted' &&
          r.tuition_pay === 'pending' &&
          !r.enrollment_id,
      ) &&
      direct.some((r) => r.availability === '평일 오후'),
    '영상·심사·결제·수강 미생성, 임시저장 보존',
  );
  const item = [{ id: freshResult.app }];
  await call('plan', item);
  await assert.rejects(call('confirm', [{ ...item[0], planned: group }]), /수강료/);
  await deny(
    () => api('payment', { kind: 'entry', app: freshResult.app, value: 'confirmed' }),
    '신청비 확인 대상 제외',
  );
  await api('payment', { kind: 'tuition', app: freshResult.app, value: 'confirmed' });
  await call('confirm', [{ ...item[0], planned: group }]);
  await as(fresh);
  yes(
    (await join()).state === 'enrolled' && (await api('training', { app: freshResult.app })).receipt.enrolled,
    '관리자 배정 후 훈련 기록 연결',
  );
  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261222095500_wonder_enrolled_class.sql', 'utf8'));
  await q("update wonder_private.applications set final_at=null,reply=null,tuition_pay='pending' where id=$1", [a]);
  await as(student);
  const receipt = (await api('training', { app: a })).receipt;
  yes(receipt.enrolled && receipt.class === '1반' && !receipt.reply && !receipt.final_result, '관리자 확정 시 발표와 독립된 반 조회');
}
