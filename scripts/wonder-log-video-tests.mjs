import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// 원더로그의 실제 반 배정과 권한 전환을 사용하고, 저장소 요청만 로컬에서 재현한다.
export async function testVideo({ db, migration, book, pupil, first, second, outsider, peer, admin, access }) {
  await db.exec(`
    create function storage.allow_only_operation(text) returns boolean language sql stable
      as $$select current_setting('storage.operation',true)=$1$$;
    alter table storage.objects add column owner_id text;
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to authenticated,anon;
  `);
  await db.exec(await migration('20261230130000_wonder_log_video.sql'));
  const bucket = 'wonder-log-videos', file = { bytes: 1250000, mime: 'video/mp4' };
  assert.equal((await db.query('select public from storage.buckets where id=$1', [bucket])).rows[0]?.public, false);

  function request(user, operation, sql, values) {
    return db.transaction(async tx => {
      await tx.query(`select set_config('request.jwt.claim.sub',$1,true),
                            set_config('storage.operation',$2,true)`, [user || '', operation]);
      await tx.exec(user ? 'set local role authenticated' : 'set local role anon');
      return tx.query(sql, values);
    });
  }
  const call = async (user, act, data) => (await request(user, '',
    'select public.wonder_log_video($1,$2::jsonb) value',
    [act, JSON.stringify({ app: book, ...data })])).rows[0].value;
  const upload = (user, path, operation = 'storage.object.upload', meta = file) => request(user, operation,
    'insert into storage.objects(bucket_id,name,owner_id,metadata) values($1,$2,$3,$4::jsonb)',
    [bucket, path, user, JSON.stringify({ size: meta.bytes, mimetype: meta.mime })]);
  const visible = async (user, path, operation = 'storage.object.get_authenticated') =>
    (await request(user, operation, 'select name from storage.objects where bucket_id=$1 and name=$2',
      [bucket, path])).rows.length;
  const remove = async (user, path) => (await request(user, 'storage.object.delete_many',
    'delete from storage.objects where bucket_id=$1 and name=$2', [bucket, path])).affectedRows;
  const denied = promise => assert.rejects(promise, { code: '42501' });
  async function blocked(user, path) {
    await denied(call(user, 'get'));
    assert.equal(await visible(user, path), 0);
  }

  assert.deepEqual(await call(pupil, 'get'), { video: null, original: null });
  const originalID = randomUUID();
  await db.query(`insert into wonder_private.videos(id,app_id,provider_id,state,uploaded_at,expires_at)
    values($1,$2,'storage:'||$1::uuid::text,'ready',now(),now()+interval '1 day')`, [originalID,book]);
  await db.query('update wonder_private.applications set video_id=$1 where id=$2', [originalID,book]);
  assert.equal((await call(pupil,'get')).original,null);
  await db.query("insert into storage.objects(bucket_id,name) values ('wonder-applications',$1)", [originalID+'.mp4']);
  assert.equal((await call(pupil,'get')).original.id,originalID);
  assert.equal((await call(first,'get')).original,null);
  await db.query("update wonder_private.videos set expires_at=now()-interval '1 day' where id=$1", [originalID]);
  assert.equal((await call(pupil,'get')).original,null);
  await denied(call(first, 'prepare', file));
  await denied(call(peer, 'prepare', file));
  for (const invalid of [{ bytes: 52428801 }, { bytes: 0 }, { mime: 'text/html' }])
    await assert.rejects(call(pupil, 'prepare', { ...file, ...invalid }), { code: '22023' });
  const initial = await call(pupil, 'prepare', file);
  assert.ok(initial.id && initial.path);
  await assert.rejects(call(pupil, 'commit', { id: initial.id }), { code: '22023' });
  await denied(upload(pupil, initial.path.replace(initial.id, randomUUID())));
  await denied(upload(first, initial.path));
  await denied(upload(peer, initial.path));
  await upload(pupil, initial.path);
  for (const user of [pupil, first]) {
    assert.equal((await call(user, 'get')).video, null);
    assert.equal(await visible(user, initial.path), 0);
  }
  await denied(call(first, 'commit', { id: initial.id }));
  const { video, original } = await call(pupil, 'commit', { id: initial.id });
  assert.equal(original, null);
  assert.ok(Number.isFinite(Date.parse(video.at)));
  assert.deepEqual(video, { id: initial.id, path: initial.path, ...file, at: video.at });
  for (const user of [pupil, first, second, admin]) {
    assert.deepEqual((await call(user, 'get')).video, video);
    assert.equal(await visible(user, video.path), 1);
    assert.equal(await visible(user, video.path, 'storage.object.sign'), 0);
    assert.equal(await visible(user, video.path, 'storage.object.list'), 0);
    assert.equal(await remove(user, video.path), 0);
  }
  for (const user of [null, peer, outsider]) await blocked(user, video.path);
  for (const user of [admin, second]) {
    await access(user, false);
    await blocked(user, video.path);
    await access(user, true);
    assert.equal(await visible(user, video.path), 1);
  }

  const superseded = await call(pupil, 'prepare', file);
  const next = await call(pupil, 'prepare', file);
  await denied(upload(pupil, superseded.path));
  assert.notEqual(next.path, video.path);
  await upload(pupil, next.path);
  for (const user of [pupil, first]) {
    assert.deepEqual((await call(user, 'get')).video, video);
    assert.equal(await visible(user, video.path), 1);
    assert.equal(await visible(user, next.path), 0);
  }
  const replacement = await call(pupil, 'commit', { id: next.id });
  assert.equal(replacement.video.id, next.id);
  assert.deepEqual(replacement.cleanup, [video.path]);
  assert.deepEqual(await call(pupil, 'commit', { id: next.id }), replacement);
  for (const user of [pupil, first]) {
    assert.equal(await visible(user, video.path), 0);
    assert.equal(await visible(user, next.path), 1);
  }
  assert.equal(await remove(first, video.path), 0);
  assert.equal(await remove(pupil, video.path), 1);
  await access(first, false);
  await blocked(first, next.path);
  await access(first, true);
  assert.equal(await visible(first, next.path), 1);
  console.log('원더로그 사전 영상 · 본인과 담당자만 재생, 미확정·서명·타인 차단, 권한 회수와 교체 후 정리 확인');
  return { call, upload, visible, remove };
}
