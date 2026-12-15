import assert from 'node:assert/strict';

export async function checkPrivateIntake({ db, json, q, as, api, yes, deny, admin, student, other, reviewer, source, answers }) {
  await as(admin);
  const slug = 'wonder-private-intake-fixture';
  const program = await api('clone', { program: source, name: '원더몬크 검증', slug });
  await db.exec('reset role');
  await q("update wonder_private.programs set phase='closed',starts_at=now()-interval '2 days'," +
    " closes_at=now()-interval '1 day' where id=$1", [program]);
  const newInvite = () => json("insert into wonder_private.intake_invites(program_id,closes_at)" +
    " values($1,now()+interval '1 day') returning id j", [program]);
  const invite = await newInvite();
  const request = { program, invite };
  const intake = async (name = slug, token = invite) => json('select public.wonder_invite_catalog($1,$2) j', [name, token]);
  const publicIntake = async () => (await json('select public.wonder_catalog($1) j', [slug]))[0];

  await as(null, 'anon');
  const [announcement] = await intake();
  yes(announcement.open && announcement.id === program && announcement.name.endsWith(' 추가 지원'),
    '비공개 모집 링크로만 추가 접수 상태 열림');
  yes(!(await publicIntake()).open && !(await json("select public.wonder_catalog('') j"))
    .some((item) => item.slug === slug && item.open), '공개 모집 공고 및 목록의 마감 상태 유지');
  assert.deepEqual(await intake('wonder-1'), []);
  await deny(() => api('start_intake_invite', request), '추가 지원도 로그인 필요');
  await deny(() => q('select * from wonder_private.intake_invites'), '익명에게 초대 목록 미공개');
  await as(other);
  assert.deepEqual(await intake(slug, other), []);
  await deny(() => api('start_intake_invite', { ...request, invite: other }), '잘못된 초대 링크로 접수 불가');
  await deny(() => api('start_intake_invite', { ...request, program: source }), '다른 기수에 초대 코드 재사용 불가');
  assert.equal(await api('start', { program }), null);

  await as(student);
  const app = await api('start_intake_invite', request);
  yes(app.id === (await api('start_intake_invite', request)).id && app.id === (await api('start', { program })).id,
    '초대와 내 지원 현황에서 기수당 지원서 한 건만 사용');
  assert.equal((await publicIntake()).open, false);
  const draft = await api('draft', { program, revision: app.revision, answers });
  const movie = await api('video_reserve', { app: app.id, method: 'youtube', youtube_id: '123456789ab' });
  yes(!!(await api('video_reserve', { app: app.id, method: 'file', bytes: 4096 })).id, '초대 회원도 직접 업로드 예약 가능');
  await as(null, 'service_role');
  await q("select public.wonder_video_update($1,null,'ready',null)", [movie.id]);
  await as(student);
  const receipt = await api('submit', {
    program, video: movie.id, revision: draft.revision, expected_version: 0, consent: true, answers,
  });
  await as(admin);
  const test = await api('start_intake_invite', request);
  const list = await api('desk', { program });
  yes(receipt.number && list.rows.find((row) => row.id === app.id)?.number === receipt.number,
    '추가 지원 접수증 발급 및 같은 기수 관리자 명단 연결');
  yes(list.rows.find((row) => row.id === test.id)?.removable_test && !list.rows.find((row) => row.id === app.id)?.removable_test,
    '관리자 테스트 지원서만 기존 테스트 삭제 기능 사용');
  await api('delete_test_application', { program, app: test.id });

  await as(reviewer);
  const unfinished = await api('start_intake_invite', request);
  await db.exec('reset role');
  await q("update wonder_private.intake_invites set starts_at=now()-interval '2 minutes'," +
    " closes_at=now()-interval '1 minute' where id=$1", [invite]);
  await as(reviewer);
  assert.deepEqual(await intake(), []);
  await deny(() => api('draft', { program, revision: unfinished.revision, answers }), '초대 기한 후 초안 저장 차단');
  await deny(() => api('video_reserve', { app: unfinished.id, method: 'file', bytes: 4096 }), '초대 기한 후 영상 예약 차단');
  await deny(() => api('submit', { program, video: movie.id, revision: unfinished.revision, expected_version: 0, consent: true, answers }),
    '초대 기한 후 최종 제출 차단');
  await db.exec('reset role');
  return { slug, program, invite: await newInvite() };
}
