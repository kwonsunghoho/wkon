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
  await as(admin);
  await call('confirm', planned);
  const done = await call();
  yes(
    done.rows.filter((r) => r.class_id === group && r.enrollment_id).length === 2 && !done.placements[a].planned,
    '수강 등록·가배정 정리',
  );
  await deny(() => call('confirm', planned), '이중 확정 차단');
}
