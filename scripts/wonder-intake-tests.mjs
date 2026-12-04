import assert from 'node:assert/strict';

// 실제 접수·배정·평가 함수를 사용한다. 영상 변환 완료 응답과 회원은 메모리 DB에서만 만든다.
export async function checkIntake({ db, q, as, api, admin, reviewer, second, setting, answers }) {
  await as(admin);
  const program = await api('clone', { program: setting.program, name: '규모 검증', slug: 'intake-200' });
  const { program: copied, groups } = await api('desk', { program });
  assert.equal(copied.policy.share_preview, undefined);
  for (const group of groups) {
    await api('group', { program, id: group.id, kind: 'class', name: group.name, capacity: 0 });
  }
  const policy = { ...setting.policy, share_preview: false, seats: null };
  let revision = copied.revision;
  async function setSeats(seats) {
    await api('settings', { ...setting, program, name: copied.name, policy: { ...policy, seats }, revision });
    revision++;
  }
  await setSeats(null);
  for (const member of [reviewer, second]) await api('reviewer', { program, member });
  await db.exec('reset role');
  const applicants = await q("insert into public.members(id,name,role,agreed_at) " +
    "select gen_random_uuid(),'검증 지원자 '||n,'member',now() from generate_series(1,200) n returning id,name");
  const videos = new Map(), numbers = new Set();
  for (const [i, member] of applicants.entries()) {
    await as(member.id);
    const app = await api('start', { program });
    const video = await api('video_reserve', { app: app.id, method: 'file', bytes: 4096 });
    await as(null, 'service_role');
    await q("select public.wonder_video_update($1,$2,'ready',10)", [video.id, i.toString(16).padStart(32, '0')]);
    await as(member.id);
    const receipt = await api('submit', { program, video: video.id, expected_version: 0, revision: app.revision,
      consent: true, answers: { ...answers, name: member.name } });
    videos.set(app.id, video.id);
    numbers.add(receipt.number);
    await as(admin);
    await api('payment', { app: app.id, kind: 'entry', value: 'confirmed' });
    if (i === 0) await setSeats(1);
  }
  assert.equal(numbers.size, 200);
  assert.equal((await api('distribute', { program })).count, 200);
  const reviewed = new Set();
  for (const member of [reviewer, second]) {
    await as(member);
    const queue = await api('queue', { program, stage: 'video' });
    assert.equal(queue.length, 100);
    for (const entry of queue) {
      const record = await api('review_get', { app: entry.id, stage: 'video' });
      assert.equal(record.video.id, videos.get(entry.id));
      await api('review_save', { app: entry.id, stage: 'video', version: record.version, revision: 0,
        marks: { '전달력': 8 }, recommendation: 'recommend', notes: {}, done: true });
      reviewed.add(entry.id);
    }
  }
  assert.equal(reviewed.size, 200);
  await as(admin);
  const rows = (await api('desk', { program })).rows;
  assert.equal(rows.filter((r) => r.reviewed === 1 && !r.class_id).length, 200);
  await setSeats(2);
  const decide = (app, stage) => api('decide', { app, stage, value: 'passed', at: setting.starts_at });
  for (const row of rows.slice(0, 3)) await decide(row.id, 'first');
  for (const row of rows.slice(0, 2)) await decide(row.id, 'final');
  await assert.rejects(decide(rows[2].id, 'final'), /선발 정원을 초과/);
  await assert.rejects(setSeats(1), /이미 선발한 인원/);
  console.log('테스트 지원자 200명 접수 · 고유 영상 연결 · 강사 2명 100명씩 심사 완료 · 심사 후 최종 정원 적용 확인');
}
