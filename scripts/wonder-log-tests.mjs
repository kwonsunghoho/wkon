import { PGlite } from '@electric-sql/pglite';
import { chromium } from 'playwright-core';
import { WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, extname } from 'node:path';
import assert from 'node:assert/strict';
process.on('uncaughtException', (e) => {
  console.error(e.message, e.stack?.slice(0, 600));
  process.exit(1);
});
const root = process.env.WL_REPO || process.cwd();
const read = (path) => readFile(join(root, path), 'utf8');
const migration = (name) => read('supabase/migrations/' + name);
const db = new PGlite();
const query = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await query(sql, params))[0]?.value;
const [admin, student, peer, first, second, outsider, courseA, classA, enrollment, peerEnrollment, app, peerApp] =
  Array.from({ length: 12 }, randomUUID);
const existing = await read('scripts/wonder-sojae-tests.mjs');
const start = existing.indexOf('create role anon;'),
  end = existing.indexOf('create publication supabase_realtime;', start);
assert(start > 0 && end > start);
await db.exec(existing.slice(start, end) + 'create publication supabase_realtime;');
for (const [i, id] of [student, peer, first, second, outsider, admin].entries())
  await query('insert into public.members(id,name,email,role,agreed_at) values($1,$2,$3,$4,now())', [
    id,
    ['김하린', '이서윤', '유리쌤', '새암쌤', '다른 선생님', '관리자'][i],
    i + '@example.invalid',
    id === admin ? 'admin' : 'member',
  ]);
for (const name of [
  '20260730150000_answer_program.sql',
  '20261013064830_academy_coursework.sql',
  '20261203152702_wonder_programs.sql',
  '20261204073140_wonder_intake_selection.sql',
  '20261204075737_wonder_course_visibility.sql',
  '20261204085855_wonder_simple_intake.sql',
  '20261204121730_wonder_private_video_storage.sql',
  '20261204163156_wonder_test_application_delete.sql',
  '20261205102809_wonder_class_sessions.sql',
])
  await db.exec((await migration(name)).replace(/^create extension if not exists pgcrypto;$/m, ''));
await db.exec(await readFile('supabase/migrations/20261216120200_wonder_log_pilot.sql', 'utf8'));
const program = await one("select id value from wonder_private.programs where slug='wonder-1'");
await query("update wonder_private.programs set slug='wonder-attendance-verification' where id=$1",[program]);
await query("insert into academy_private.courses(id,title) values($1,'테스트 A반')", [courseA]);
await query(
  "insert into wonder_private.groups(id,program_id,kind,name,capacity,course_id) values ($1,$2,'class','A반',20,$3)",
  [classA, program, courseA],
);
await query(
  `insert into academy_private.enrollments(id,course_id,member_id,display_name,starts_on)
  values ($1,$3,$4,'김하린',current_date+1),($2,$3,$5,'이서윤',current_date+1)`,
  [enrollment, peerEnrollment, courseA, student, peer],
);
await query(
  `insert into wonder_private.applications(id,program_id,member_id,class_id,enrollment_id)
  values ($1,$3,$4,$6,$7),($2,$3,$5,$6,$8)`,
  [app, peerApp, program, student, peer, classA, enrollment, peerEnrollment],
);
assert(process.env.WL_SCHEMA, 'WL_SCHEMA에 비공개 검증 양식 경로를 지정하세요.');
const schema = JSON.parse(await readFile(process.env.WL_SCHEMA, 'utf8'));
await query('insert into wonder_private.log_template values($1,$2)', [program, JSON.stringify(schema)]);
async function rpc(user, act, p) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user]);
    await tx.exec('set local role authenticated');
    return (await tx.query('select public.wonder_log($1,$2::jsonb) value', [act, JSON.stringify(p)])).rows[0].value;
  });
}
await query('insert into wonder_private.log_pilot values ($1,$2,$3)',[app,classA,student]);
await query('insert into wonder_private.log_teachers(group_id,person) values($1,$2),($1,$3)',[classA,first,second]);
assert.deepEqual(await rpc(peer,'list'),[]);
assert.deepEqual(await rpc(admin,'list'),[]);
assert.equal((await rpc(student,'entry',{app})).enabled,true);
assert.equal((await rpc(peer,'entry',{app:peerApp})).enabled,false);
await assert.rejects(rpc(admin,'assign',{group:classA,email:'4@example.invalid'}),{code:'42501'});
await assert.rejects(rpc(peer,'open',{app:peerApp,session:randomUUID()}),{code:'42501'});
await query('insert into wonder_private.log_pilot values ($1,$2,$3)',[peerApp,classA,peer]);
for (const user of [peer, outsider, admin])
  await assert.rejects(rpc(user, 'open', { app, session: randomUUID() }), { code: '42501' });
console.log('DB 권한 확인 · 같은 반 친구, 미배정 강사, 관리자 차단');
// 실제 반 배정 함수와 동일한 수강 경로로 1기 권한 전환을 확인한다.
await db.exec(`alter table public.members add column is_owner boolean not null default false;
create table wonder_private.sojae_teachers(class_id uuid,slot smallint,member_id uuid,primary key(class_id,slot),unique(class_id,member_id));`);
await query('update public.members set is_owner=true where id=$1',[admin]);
const [official, groupA, groupB, pupil, book] = Array.from({length:5},randomUUID);
await query("insert into public.members(id,name,role,agreed_at) values($1,'수강생','member',now())",[pupil]);
await query(`insert into wonder_private.programs(id,slug,name,policy)
 values($1,'wonder-1','원더몬크 1기',jsonb_build_object('training_start',current_date+7,'weeks',6))`,[official]);
await query(`insert into wonder_private.groups(id,program_id,kind,name,capacity)
 values ($1,$3,'class','1반',20),($2,$3,'class','2반',20)`,[groupA,groupB,official]);
await query(`insert into wonder_private.sojae_teachers values ($1,1,$2),($1,2,$3),($1,3,$4),($5,1,$6)`,
 [groupA,first,second,admin,groupB,outsider]);
const groupC=randomUUID(), excluded=randomUUID();
await query(`insert into wonder_private.groups(id,program_id,kind,name,capacity)
 values ($1,$3,'class','3반',20),($2,$3,'class','4반',20)`,[groupC,excluded,official]);
await query('insert into wonder_private.sojae_teachers values ($1,1,$2),($3,1,$2)',[groupC,first,excluded]);
await db.exec(await readFile('supabase/migrations/20261216130500_wonder_log_first_class.sql','utf8'));
await db.exec(await readFile('supabase/migrations/20261216132000_wonder_log_teacher_home.sql','utf8'));
const initialRead = await migration('20261230121500_wonder_log_initial_read.sql');
await db.exec(initialRead);
await db.exec(initialRead);
const canEnterFromHome = user => rpc(user,'teacher_home',{});
assert.equal(await canEnterFromHome(first),true);
assert.equal(await canEnterFromHome(pupil),false);
assert.equal(await canEnterFromHome(student),false);
assert.equal(await canEnterFromHome(peer),false);
await rpc(admin,'set_teacher',{group:groupA,person:admin,allow:false});
assert.equal(await canEnterFromHome(admin),false);
await rpc(admin,'set_teacher',{group:groupA,person:admin,allow:true});
assert.equal(await canEnterFromHome(admin),true);
await rpc(admin,'set_teacher',{group:groupA,person:second,allow:false});
assert.equal(await canEnterFromHome(second),false);
await rpc(admin,'set_teacher',{group:groupA,person:second,allow:true});
assert.equal(await canEnterFromHome(second),true);
await rpc(admin,'set_teacher',{group:groupC,person:outsider,allow:true});
await rpc(admin,'set_teacher',{group:groupB,person:outsider,allow:false});
assert.equal(await canEnterFromHome(outsider),true);
await rpc(admin,'set_teacher',{group:groupC,person:outsider,allow:false});
assert.equal(await canEnterFromHome(outsider),false);
await rpc(admin,'set_teacher',{group:groupB,person:outsider,allow:true});
console.log('홈 권한 확인 · 학생 0명, 일반 회원, 오너, 검증반, 추가 선생님과 마지막 반 회수');
assert.deepEqual((await rpc(admin,'staff')).map(g => g.name),['1반','2반','3반']);
await assert.rejects(rpc(admin,'set_teacher',{group:excluded,person:first,allow:true}),{code:'42501'});
await query(`insert into wonder_private.applications(id,program_id,member_id,version,draft)
 values($1,$2,$3,1,'{"name":"수강생"}')`,[book,official,pupil]);
const granted=(person)=>rpc(person,'entry',{app:book}).then(d=>d.enabled);
const access=(person,allow)=>rpc(admin,'set_teacher',{group:groupA,person,allow});
const assign=async group=>db.transaction(async tx=>{
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[admin]);
  await tx.query("select wonder_private.decision('place_class',$1::jsonb,$2)",[JSON.stringify({app:book,group}),admin]);
});
const officialArgs={app:book,session:randomUUID()};
assert.equal(await granted(pupil),false);
await query(`update wonder_private.applications set first_result='passed',final_result='passed',final_at=now(),reply='accepted',tuition_pay='confirmed' where id=$1`,[book]);
assert.equal(await granted(pupil),false);
await assert.rejects(rpc(pupil,'open',officialArgs),{code:'42501'});
await assign(excluded);
assert.equal(await granted(pupil),false);
assert.equal(await granted(first),false);
await assert.rejects(rpc(first,'open',officialArgs),{code:'42501'});
await assign(groupC);
assert.equal(await granted(pupil),true);
assert.equal(await granted(first),true);
console.log('확정 1·2·3반만 관리, 4반 학생·강사·추가 배정 차단');
await db.exec(await readFile('supabase/migrations/20261222095700_wonder_log_admin_enrolled.sql','utf8'));
await query("update wonder_private.applications set final_at=null,reply=null,tuition_pay='pending' where id=$1",[book]);
assert.equal(await granted(pupil),false);
await query(`insert into wonder_private.events(program_id,app_id,action,detail)
 select program_id,id,'admin_confirm_class',jsonb_build_object('group',class_id,'enrollment',enrollment_id,'source','owner_requested_planned_roster')
 from wonder_private.applications where id=$1`,[book]);
assert.equal(await granted(pupil),true);
assert.equal(await granted(first),true);
assert.equal(await granted(outsider),false);
assert.equal(await granted(peer),false);
await query("update wonder_private.applications set tuition_pay='returned' where id=$1",[book]);
assert.equal(await granted(pupil),false);
await query("update wonder_private.applications set final_at=now(),reply='accepted',tuition_pay='confirmed' where id=$1",[book]);
console.log('관리자 확정 수강생·담당자 허용, 타인·환불 차단');
await assign(groupA);
assert.equal((await rpc(pupil,'list')).length,1);
assert.equal(await canEnterFromHome(pupil),false);
assert.equal((await rpc(pupil,'entry',{app:book})).trial,false);
assert.equal((await rpc(pupil,'open',officialArgs)).editable,true);
for (const id of [first,second,admin]) assert.equal((await rpc(id,'open',{app:book,session:randomUUID()})).teacher,true);
assert.equal(await granted(outsider),false);
assert.equal((await rpc(admin,'staff'))[0].people.length,3);
await assert.rejects(rpc(first,'set_teacher',{group:groupA,person:outsider,allow:true}),{code:'42501'});
await assert.rejects(rpc(admin,'set_teacher',{group:classA,person:outsider,allow:true}),{code:'42501'});
await assert.rejects(access(pupil,true),{code:'22023'});
assert.equal((await rpc(admin,'find_teacher',{group:groupA,email:'4@example.invalid'})).id,outsider);
await access(outsider,true);
assert.equal(await granted(outsider),true);
await access(outsider,false);
assert.equal(await granted(outsider),false);
await access(second,false);
assert.equal(await granted(second),false);
await assert.rejects(rpc(second,'sync',officialArgs),{code:'42501'});
await access(second,true);
assert.equal(await granted(second),true);
const mediaDB = await (await import('./wonder-log-video-tests.mjs')).testVideo({db,migration,book,pupil,first,second,outsider,peer,admin,access});
// 별도 트랜잭션에서만 수업 중 변동 이력을 재현하고 실제 화면 검사용 기록은 비워 둔다.
const discard = new Error('test rollback');
await db.transaction(async tx => {
  await tx.query(`insert into wonder_private.log_changes(app,n,token,field,delta,actor,kind)
    select $1,i,gen_random_uuid(),'w2.q1.draft',repeat('A',48),case when i%2=0 then $2::uuid else $3::uuid end,'edit'
    from generate_series(1,2060) i`,[book,admin,pupil]);
  await tx.query('update wonder_private.log_books set revision=2060 where app=$1',[book]);
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [pupil]);
  const readPage = async (after,initial) => (await tx.query(
    "select public.wonder_log('sync',$1::jsonb) value",
    [JSON.stringify({...officialArgs,after,initial})])).rows[0].value.changes;
  const oldPage = await readPage(0,false);
  const all = await readPage(0,true);
  assert.equal(oldPage.length,250);
  assert.equal(all.length,2060);
  assert.deepEqual(all.slice(0,250),oldPage);
  assert.equal(all[1].author,'몬크');
  assert.equal(all.at(-1).n,2060);
  await tx.query("update wonder_private.log_changes set delta=repeat('A',500000) where app=$1 and n<=3",[book]);
  const large = await readPage(0,true);
  assert.equal(large.length,2);
  while (large.at(-1).n < 2060) {
    const rest = await readPage(large.at(-1).n,true);
    assert.equal(rest[0].n,large.at(-1).n + 1);
    large.push(...rest);
  }
  assert.deepEqual(large.map(c=>c.n),all.map(c=>c.n));
  throw discard;
}).catch(error => { if (error!==discard) throw error; });
console.log('초기 이력 2,060건 한 번에 조회, 작성자와 순서 유지, 대용량 분할·이어 읽기');
await assign(groupB);
assert.equal(await granted(first),false);
assert.equal(await granted(outsider),true);
assert.equal((await rpc(pupil,'open',officialArgs)).book.grp,groupB);
assert.equal(await one("select count(*)::int value from wonder_private.log_books where app=$1",[book]),1);
await query("update academy_private.enrollments set status='completed' where member_id=$1",[pupil]);
assert.equal((await rpc(pupil,'open',officialArgs)).editable,false);
assert.equal(await granted(outsider),false);
console.log('1기 가입 전 차단, 반 배정, 세 강사, 오너 지정·회수, 반 이동, 수료 확인');
const cookies = new Map(),
  getUser = (req) => cookies.get(req.headers.cookie?.split('wl=')[1]);
// 실제 권한과 첨부 RPC를 실행하며 영상 바이트만 로컬 테스트 서버가 보관한다.
const videoTickets = new Map(), videoFiles = new Map(), videoDownloads = new Set();
let currentVideo = null;
async function mockVideoRpc(user, { act, p }) {
  const data = await mediaDB.call(user, act, p);
  if (act === 'prepare') {
    assert.match(p.mime, /^video\/(mp4|webm)$/);
    assert(Number.isSafeInteger(p.bytes) && p.bytes > 0 && p.bytes <= 50 * 1024 * 1024);
    const { id, path } = data;
    videoTickets.set(path, { id, path, mime: p.mime, bytes: p.bytes });
    return data;
  }
  if (act === 'commit') {
    const ticket = [...videoTickets.values()].find(item => item.id === p.id);
    assert(ticket && videoFiles.has(ticket.path));
    currentVideo = data.video;
  }
  return data;
}
const host = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname.slice(1);
  const user = getUser(req);
  try {
    if (!user) {
      res.writeHead(403).end();
      return;
    }
    if (path.startsWith('wl-file/')) {
      const key = decodeURIComponent(path.slice('wl-file/'.length));
      const ticket = videoTickets.get(key);
      if (!ticket || !(await canSee(user, app))) return res.writeHead(403).end();
      if (req.method === 'GET') {
        if (!(await mediaDB.visible(user,key)) || !videoFiles.has(key)) return res.writeHead(403).end();
        videoDownloads.add(user);
        res.writeHead(200, { 'Content-Type': ticket.mime, 'Cache-Control': 'no-store' });
        return res.end(videoFiles.get(key));
      }
      if (user !== student) return res.writeHead(403).end();
      if (req.method === 'DELETE') {
        assert.equal(await mediaDB.remove(user,key),1);
        videoFiles.delete(key);
      } else {
        assert.equal(req.method, 'POST');
        assert(!videoFiles.has(key));
        assert.equal(req.headers['content-type'], ticket.mime);
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const bytes = Buffer.concat(chunks);
        assert.equal(bytes.length, ticket.bytes);
        await mediaDB.upload(user,key,undefined,ticket);
        videoFiles.set(key, bytes);
      }
      return res.end(JSON.stringify({ data: { path: key }, error: null }));
    }
    if (path === 'call' || path === 'wl-video') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const { act, p } = JSON.parse(raw);
      if (path === 'wl-video') {
        const data = await mockVideoRpc(user, { act, p });
        return res.end(JSON.stringify({ data, error: null }));
      }
      const data = await rpc(user, act, p);
      res.end(JSON.stringify({ data }));
      if (p.pos !== undefined || p.changes?.length || act === 'topic') {
        for (const ws of sockets.clients)
          if (ws.book === p.app && ws.readyState === 1 && (await canSee(ws.user, ws.book))) ws.send('changed');
      }
      return;
    }
    if (path === 'mock.js') {
      res.end(`window.MONC={requireSession:async()=>true,requireConsent:async()=>true,sb:{
     rpc:async(name,args)=>{
       if(name!=='wonder_log' && name!=='wonder_log_video')throw Error(name);
       return (await fetch(name==='wonder_log'?'/call':'/wl-video',{method:'POST',body:JSON.stringify(args)})).json()},
     storage:{from(bucket){
       if(bucket!=='wonder-log-videos')throw Error(bucket);
       const file=async(path,method,body)=>{
         const r=await fetch('/wl-file/'+encodeURIComponent(path),{method,body});
         if(!r.ok)return {data:null,error:{message:'file access denied'}};
         return method==='GET'?{data:await r.blob(),error:null}:r.json();
       };
       return {
         upload:(path,blob,options)=>file(path,'POST',blob),
         download:path=>file(path,'GET'),
         remove:async paths=>{
           const results=await Promise.all(paths.map(path=>file(path,'DELETE')));
           return results.find(r=>r.error)||{data:results.map(r=>r.data),error:null};
         }
       };
     }},
     channel(name){const x={on(kind,rule,cb){x.cb=cb;x.id=rule.filter.split('eq.')[1];return x},subscribe(status){
       x.ws=new WebSocket('ws://'+location.host+'/'+x.id);x.ws.onmessage=()=>x.cb();x.ws.onopen=()=>status?.('SUBSCRIBED');x.ws.onclose=()=>status?.('CLOSED');return x}};return x},
     removeChannel:x=>x.ws?.close()
   }}`);
      return;
    }
    if (
      !/^(wonder-log[\w.-]*|wonder-video-file\.js|vendor\/wonder-video-codecs\.mjs|nav\.(js|css)|(?:tokens|course-font|monc-type|member-ui)\.css|vendor\/wonder-log[\w.-]*|fonts\/(?:suit|classroom)\/[\w.-]+|images\/[\w/.-]+)$/.test(
        path,
      ) ||
      path.includes('..')
    ) {
      res.writeHead(404).end();
      return;
    }
    let file = await readFile(path).catch(() => readFile(join(root, path)));
    if (path.endsWith('.html'))
      file = file
        .toString()
        .replace(
          /<script[^>]*src="(?:https:[^"]+|supabase-config.js|inapp.js[^"]*)"[^>]*><\/script>/g,
          '',
        )
        .replace('<head>', '<head><script src="/mock.js"></script>');
    res.setHeader(
      'Content-Type',
      {
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.css': 'text/css',
        '.woff2': 'font/woff2',
        '.png': 'image/png',
      }[extname(path)] || 'text/html; charset=utf-8',
    );
    res.end(file);
  } catch (e) {
    console.error(path, e.code, e.message);
    res.end(JSON.stringify({ error: { code: e.code, message: e.message } }));
  }
});
const canSee = (uid, book) =>
  db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    await tx.exec('set local role authenticated');
    return !!(await tx.query('select app from public.wonder_log_updates where app=$1', [book])).rows.length;
  });
const sockets = new WebSocketServer({ server: host });
sockets.on('connection', (ws, req) => {
  ws.user = getUser(req);
  ws.book = req.url.slice(1);
  if (!ws.user) ws.close();
});
await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + host.address().port;
const browsers = [],
  errors = [],
  blocked = [];
let next;
async function launch(id, width = 1280, query = '?app=' + app + '#w2.q2') {
  const browser = await chromium.launch({
    executablePath: process.env.WONDER_CHROME || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--disable-background-networking', '--disable-features=msEdgeSidebarV2'],
  });
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width, height: 870 }, locale: 'ko-KR' });
  const value = randomUUID();
  cookies.set(value, id);
  await context.addCookies([{ name: 'wl', value, url: base, httpOnly: true }]);
  await context.route('**/*', (route) => {
    if (
      route
        .request()
        .url()
        .startsWith(base + '/')
    )
      return route.continue();
    blocked.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.on('response', (r) => {
    if (r.status() === 404) errors.push('404 ' + new URL(r.url()).pathname);
  });
  page.setDefaultTimeout(7000);
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text());
  });
  await page.goto(base + '/wonder-log.html' + query);
  return page;
}
const edit = (page, key = 'w2.q2.final') => page.locator('[data-field="' + key + '"] .ql-editor');
async function wait(page, text, key = 'w2.q2.final') {
  try {
    await page.waitForFunction(
      ({ text, key }) => document.querySelector('[data-field="' + key + '"] .ql-editor')?.textContent === text,
      { text, key },
    );
  } catch (e) {
    console.error('불일치', text, await edit(page, key).textContent());
    throw e;
  }
}
const saved = (page) =>
  page
    .locator('#save')
    .getByText('저장됨', { exact: true })
    .or(page.locator('#save:text-is("저장됨")'))
    .first()
    .waitFor();
try {
  const owner = await launch(admin, 375, '?manage=1');
  owner.on('dialog', d => d.accept());
  await owner.locator('.staff-row').first().waitFor();
  await owner.evaluate(() => document.fonts.ready);
  await owner.screenshot({path:'owner375.png'});
  for (const width of [375,768,1280]) {
    await owner.setViewportSize({width,height:870});
    assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth),width);
  }
  await owner.locator('#invite input').fill('4@example.invalid');
  await owner.getByText('회원 확인',{exact:true}).click();
  await owner.locator('.staff-row').nth(3).waitFor();
  await owner.locator('.staff-row').nth(3).getByText('권한 회수').click();
  await owner.locator('.staff-row').nth(3).waitFor({state:'detached'});
  await owner.locator('.staff-row').first().getByText('권한 회수').click();
  await owner.getByText('다시 허용').click();
  await owner.getByText('다시 허용').waitFor({state:'detached'});
  await owner.locator('#group').selectOption(groupB);
  assert.equal(await owner.locator('.staff-row').count(),1);
  assert.equal(await owner.locator('#staff a').first().getAttribute('href'), 'wonder-desk.html');
  await owner.locator('#group').selectOption(groupA);
  await owner.evaluate(() => {
    const call = MONC.sb.rpc;
    MONC.sb.rpc = (name,args) => args.act === 'staff' ? Promise.resolve({error:{code:'offline'}}) : call(name,args);
  });
  await owner.locator('.staff-row').first().getByText('권한 회수').click();
  await owner.locator('#result button').waitFor();
  assert.match(await owner.locator('#result').innerText(), /권한은 변경/);
  assert(await owner.locator('#group').isDisabled());
  assert.equal(await owner.locator('.staff-row').count(), 0);
  await owner.locator('#result button').click();
  await owner.locator('#group').selectOption(groupA);
  await owner.getByText('다시 허용').click();
  await owner.getByText('다시 허용').waitFor({state:'detached'});
  await owner.close();
  console.log('오너 권한 화면 · 추가, 회수, 복원, 반 전환 통과');
  await assign(groupA);
  const [realStudent,realTeacher] = await Promise.all([launch(pupil,375,''),launch(first,1280,'')]);
  await realTeacher.locator('.person').click();
  await edit(realStudent).waitFor();
  await edit(realTeacher).waitFor();
  await edit(realStudent).fill('첫 수업 준비');
  await wait(realTeacher,'첫 수업 준비');
  await edit(realTeacher).fill('함께 고친 문장');
  await wait(realStudent,'함께 고친 문장');
  await access(first,false);
  await realTeacher.getByText(/열람 권한이 변경/).waitFor();
  await access(first,true);
  // 250개씩 내려오는 기록과 변경 한 건당 저장 한도를 함께 점검한다.
  await realStudent.locator('[data-check]').first().evaluate(el => {
    for (let i = 0; i < 251; i++) el.click();
  });
  await saved(realStudent);
  const oversized = '가'.repeat(130000) + '끝';
  await edit(realStudent, 'w2.q1.draft').fill(oversized);
  await saved(realStudent);
  assert.equal(await one('select count(*)::int value from wonder_private.log_changes where app=$1 and field=$2', [book, 'w2.q1.draft']), 2);
  await realStudent.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {get() {throw new DOMException('disabled', 'SecurityError');}});
  });
  await realStudent.reload();
  await edit(realStudent).waitFor();
  assert(await realStudent.locator('[data-check]').first().isChecked());
  assert(await edit(realStudent, 'w2.q1.draft').evaluate((el, s) => el.textContent === s, oversized));
  await edit(realStudent).fill('기기 저장 차단 후 작성');
  await saved(realStudent);
  await realStudent.reload();
  await wait(realStudent, '기기 저장 차단 후 작성');
  console.log('250건 넘는 이력 · 대용량 분할 저장 · 기기 저장 차단 후 편집과 재접속');
  await Promise.all([realStudent.close(), realTeacher.close()]);
  console.log('1기 직접 접속 및 담당 학생 선택 · 양방향 반영과 열려 있는 창의 권한 회수 확인');
  const [a, t] = await Promise.all([launch(student, 375), launch(first)]);
  const both = [a, t];
  await Promise.all(both.map((p) => edit(p).waitFor()));
  assert.equal(await one('select count(*)::int value from wonder_private.log_books where app=$1',[app]), 1);
  console.log('학생·강사 개별 브라우저, 동시 최초 개설 1권');
  await edit(a).click();
  await a.keyboard.insertText('걷고 마음을 정리합니다.');
  await wait(t, '걷고 마음을 정리합니다.');
  await edit(t).click();
  await t.keyboard.press('Control+Home');
  await edit(a).click();
  await a.keyboard.press('Control+End');
  const started = Date.now();
  await Promise.all([t.keyboard.insertText('천천히 '), a.keyboard.insertText(' 다시 집중합니다.')]);
  const phrase = '천천히 걷고 마음을 정리합니다. 다시 집중합니다.';
  await Promise.all(both.map((p) => wait(p, phrase)));
  console.log('양방향 한글 병합', Date.now() - started, 'ms', phrase);
  await t.keyboard.press('Control+z');
  const undone = '걷고 마음을 정리합니다. 다시 집중합니다.';
  await Promise.all(both.map((p) => wait(p, undone)));
  console.log('강사 실행 취소 후 학생 문장 유지');
  await a.context().setOffline(true);
  await edit(a).click();
  await a.keyboard.press('Control+End');
  await a.keyboard.insertText(' 한 걸음 더.');
  await edit(t).click();
  await t.keyboard.press('Control+Home');
  await t.keyboard.insertText('매일 ');
  await saved(t);
  await a.context().setOffline(false);
  const last = '매일 ' + undone + ' 한 걸음 더.';
  await Promise.all(both.map((p) => wait(p, last)));
  await Promise.all(both.map(saved));
  console.log('연결 끊김 중 양쪽 수정 후 병합', last);
  await Promise.all(both.map((p) => p.close()));
  const [a2, t2] = await Promise.all(
    both.map(async (p, i) => {
      const x = await p.context().newPage();
      x.setDefaultTimeout(7000);
      x.on('pageerror', (e) => {
        console.error(e);
        errors.push(e.message);
      });
      await x.goto(base + '/wonder-log.html?app=' + app + '#w2.q2');
      await wait(x, last);
      return x;
    }),
  );
  console.log(
    '두 창 종료 후 다시 열기 일치 · DB 저장',
    await one('select revision::int value from wonder_private.log_books where app=$1',[app]),
  );
  const ime = await a2.context().newCDPSession(a2);
  await a2.waitForFunction(() => document.getElementById('peers').textContent === '유리쌤');
  await t2.waitForFunction(() => document.getElementById('peers').textContent === '김하린');
  console.log('재접속 시 본인 중복 없이 상대방만 표시');
  const compose = async (text) =>
    ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await edit(a2).click();
  await a2.keyboard.press('Control+End');
  await compose(' ㄱ');
  await compose(' 가');
  await edit(t2).click();
  await t2.keyboard.press('Control+Home');
  await t2.keyboard.insertText('아침에 ');
  await saved(t2);
  await t2.waitForTimeout(210);
  await compose(' 가을');
  await ime.send('Input.insertText', { text: ' 가을' });
  const final = '아침에 ' + last + ' 가을';
  await Promise.all([a2, t2].map((p) => wait(p, final)));
  console.log('한글 조합 중 교사 문장 삽입 통과');
  await a2.locator('.ql-cursor').first().waitFor({ state: 'attached' });
  console.log('다른 편집자 커서 수신 확인');
  assert.equal(await a2.locator('.wl-switch').count(),0);
  await t2.getByRole('button',{name:/학생 선택/}).click();
  assert.equal(await t2.locator('[data-student]').count(),2);
  await t2.locator('[data-student="'+app+'"]').click();
  assert.equal(await t2.locator('#panel').isVisible(),false);
  await t2.getByRole('button',{name:'다음 학생'}).click();
  await t2.waitForURL('**/*app=' + peerApp + '#w2.q2');
  await wait(t2, '');
  await edit(t2).click();
  await t2.keyboard.insertText('두 번째 학생의 답변');
  await t2.getByRole('button',{name:/학생 선택/}).click();
  await t2.locator('[data-student="'+app+'"]').click();
  await t2.waitForURL('**/*app=' + app + '#w2.q2');
  await wait(t2, final);
  await wait(a2, final);
  await t2.getByRole('button',{name:'이전 학생'}).click();
  await t2.waitForURL('**/*app=' + peerApp + '#w2.q2');
  await wait(t2,'두 번째 학생의 답변');
  await t2.getByRole('button',{name:'다음 학생'}).click();
  await t2.waitForURL('**/*app=' + app + '#w2.q2');
  await wait(t2,final);
  console.log('학생 선택·이전·다음 학생 전환과 문항 유지 및 기록 분리 확인');
  await a2.evaluate(() => document.activeElement.blur());
  const toQ = async (p, key) =>
    p.locator('[id="' + key + '"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  for (const w of [320, 375, 768, 1280]) {
    const page = w === 375 ? a2 : t2;
    await page.setViewportSize({ width: w, height: 870 });
    await edit(page).click();
    await page.locator('#format').waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('[data-action="privacy"]').click();
    await page.locator('#panel [data-action="close"]').click();
    assert.deepEqual(await page.locator('[data-action="go"]').evaluateAll(links =>
      links.filter(b => !document.getElementById(b.dataset.to)).map(b => b.dataset.to)), []);
    await toQ(page, 'w2.q2');
    await page.waitForTimeout(200);
    assert.equal(
      await page.evaluate(async () => {
        const font = await document.fonts.load('700 16px ' + getComputedStyle(document.querySelector('#app')).fontFamily, '면접 연습');
        return (
          font.some(f => f.status === 'loaded' && /MONC Home|Pretendard/.test(f.family)) &&
          Array.from(document.querySelectorAll('#app *, #panel *'))
            .filter((el) => el.offsetWidth && el.innerText)
            .every((el) => /MONC Home|Pretendard/.test(getComputedStyle(el).fontFamily))
        );
      }),
      true,
    );
    const metrics = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      sections: document.querySelectorAll('#main #app #book section').length,
      fields: document.querySelectorAll('[data-field]').length,
      questions: document.querySelectorAll('.pair').length,
    }));
    console.log('화면 검수', metrics);
    assert.equal(metrics.width, metrics.scroll);
    assert.equal(metrics.sections, 13);
    assert.equal(metrics.questions, 6);
    await page.screenshot({ path: 'wonder-log-' + w + '.png' });
  }
  const write = async (p, k, s) => {
    await edit(p, k).click();
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText(s);
    await saved(p);
  };
  await write(a2, 'w2.q1.draft', '저는 함께 일하는 기쁨을 압니다.');
  await wait(t2, '저는 함께 일하는 기쁨을 압니다.', 'w2.q1.draft');
  const copy = (p) => p.locator('[data-action="copy"][data-key="w2.q1"]').evaluate((el) => el.click());
  await Promise.all([copy(a2), copy(t2)]);
  for (const p of [a2, t2]) await wait(p, '저는 함께 일하는 기쁨을 압니다.', 'w2.q1.final');
  console.log('시작 동시 클릭 중복 없이 한 번만 복사');
  await write(t2, 'w2.q1.final', ' 함께 성장합니다.');
  await wait(a2, '저는 함께 일하는 기쁨을 압니다. 함께 성장합니다.', 'w2.q1.final');
  await wait(a2, '저는 함께 일하는 기쁨을 압니다.', 'w2.q1.draft');
  await a2.getByText('내 답변 모아보기').click();
  assert.match(await a2.locator('#panel').innerText(), /함께 성장합니다/);
  await a2.keyboard.press('Escape');
  console.log('초안 보존 · 수정본만 복습');
  const click = async (page, sel) =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => el.click());
  const input = async (page, action, value) => {
    await click(page, '[data-action="' + action + '"]');
    await page.locator('#entry input').fill(value);
    await page.locator('#entry button').click();
    await page.locator('#entry').waitFor({ state: 'hidden' });
    await saved(page);
  };
  await write(a2, 'pre.past.first.f0', '2026');
  await write(a2, 'pre.past.first.f1', '가상 항공사');
  await write(a2, 'pre.video.f1', '기존 내용');
  if (process.env.WL_VIDEO) {
    const picker = a2.locator('input#logVideoFile[type=file]');
    await picker.waitFor({ state: 'attached' });
    await a2.locator('#logVideoPick:enabled').waitFor();
    await a2.locator('#notice').waitFor({ state: 'hidden' });
    await a2.locator('#logVideo').evaluate(el => el.scrollIntoView({block: 'center', behavior:'instant'}));
    await a2.screenshot({path:'wl-before375.png'});
    await picker.setInputFiles({ name: 'invalid.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not video') });
    await a2.locator('#logVideoStatus').filter({ hasText: /재생할 수 없|선택해|지원하지 않|실패|못했/ }).waitFor();
    assert.equal(videoTickets.size, 0, '잘못된 영상은 업로드를 시작하지 않아야 합니다.');
    await picker.setInputFiles(process.env.WL_VIDEO);
    await a2.locator('#logVideoPlay').waitFor({ timeout: 120000 });
    assert(currentVideo && videoFiles.has(currentVideo.path));
    assert(currentVideo.bytes < (await readFile(process.env.WL_VIDEO)).byteLength, '고화질 검증 영상을 압축해야 합니다.');
    assert.equal(videoFiles.size, 1);
    await saved(a2);
    await t2.locator('#logVideoPlay').waitFor({ timeout: 15000 });
    assert.equal(await t2.locator('#logVideoFile, #logVideo input[type=file]').count(), 0);
    assert.equal(a2.viewportSize().width, 375);
    await a2.locator('#logVideo').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await a2.screenshot({ path: 'wl-video375.png' });
    for (const page of [a2, t2]) {
      await page.locator('#logVideoPlay').click();
      await page.locator('video#play').waitFor();
      await page.waitForFunction(() => {
        const v = document.getElementById('play');
        return v.currentSrc.startsWith('blob:') && !v.error && v.videoWidth > 0 && v.currentTime > 0;
      }, undefined, { timeout: 15000 });
      await page.locator('#play').evaluate(v => v.pause());
      assert(await page.locator('#logVideo').evaluate(el =>
        document.documentElement.scrollWidth <= innerWidth && el.scrollWidth <= el.clientWidth));
    }
    assert.deepEqual(videoDownloads, new Set([student, first]));
    await wait(t2, '기존 내용', 'pre.video.f1');
    console.log('직전 지원 영상 · 잘못된 파일 차단, 375px 업로드, 학생과 담당 강사 재생 및 강사 업로드 버튼 미표시 확인');
  }
  await click(a2, '[data-action="reuse"]');
  await a2.locator('[data-action="use"]').first().click();
  assert.equal(await edit(a2, 'pre.video.f0').textContent(), '2026');
  await wait(t2, '2026', 'pre.video.f0');
  await wait(t2, '기존 내용', 'pre.video.f1');
  await click(a2, '[data-action="reuse"]');
  await a2.locator('[data-action="use"]').first().click();
  assert.match(await a2.locator('#notice').innerText(), /불러올 지원 이력이 없어요/);
  await edit(a2, 'w2.q3.draft').click();
  await a2.getByText('변경 이력').click();
  assert.equal(await a2.locator('#pick').inputValue(), 'pre.video.f0');
  assert(await a2.locator('#panel .history').count() > 0);
  console.log('지원 이력 즉시 반영 · 기존 값 보존 · 빈 항목에서 변경 이력');
  await a2.selectOption('#pick', 'w2.q1.final');
  await a2.locator('[data-action="preview"]').last().click();
  a2.once('dialog', (dialog) => dialog.accept());
  await a2.locator('[data-action="restore"]').click();
  await wait(t2, '저는 함께 일하는 기쁨을 압니다.', 'w2.q1.final');
  await wait(t2, final);
  console.log('이전 버전 미리보기와 문항별 복원');
  await click(t2, '[data-action="topic"]');
  await t2.locator('#entry input').fill('   ');
  await t2.locator('#entry button').click();
  assert.match(await t2.locator('#panel [role="status"]').innerText(), /입력/);
  await t2.evaluate(() => {
    const call = MONC.sb.rpc;
    MONC.sb.rpc = (name,args) => {
      if (args.act !== 'topic') return call(name,args);
      MONC.sb.rpc = call;
      return Promise.resolve({error:{code:'offline'}});
    };
  });
  await t2.locator('#entry input').fill('테스트 주제');
  await t2.locator('#entry button').click();
  await t2.locator('#panel [role="status"]').filter({hasText:/연결/}).waitFor();
  await t2.keyboard.press('Escape');
  await input(t2, 'ask', '면접에서 가장 중요한 점은?');
  await edit(a2, 'w2.extra1.draft').waitFor();
  await write(a2, 'w2.extra1.draft', '미소입니다.');
  await click(t2, '[data-key="w2.extra1"][data-action="skip"]');
  await a2.locator('[id="w2.extra1"].excluded').waitFor();
  await wait(a2, '미소입니다.', 'w2.extra1.draft');
  console.log('선생님 추가 질문 · 제외 후 기록 유지');
  await input(a2, 'name', '첫 항공사');
  await write(a2, 'o5.initial.why.f0', '첫 선택 이유');
  await write(a2, 'o5.initial.q1.f0', '첫 항공사 답변');
  await input(a2, 'other', '둘째 항공사');
  await a2.locator('.airline.past [data-past-reason]').getByText('첫 선택 이유').waitFor();
  await click(a2, '[id="o5.initial.q5"] [data-to="o3.q5"]');
  await click(a2, '[id="o3.q5"] [data-to="o5.airlines"]');
  await a2.waitForFunction(() => {
    const top = document.getElementById('o5.initial.q5').getBoundingClientRect().top;
    return top >= 0 && top < innerHeight;
  });
  console.log('이전 회사 선택 이유와 비교하던 문항으로 복귀');
  await t2
    .locator('.airline:not(.past) > strong')
    .getByText('둘째 항공사')
    .or(t2.locator('.airline:not(.past) > strong:text-is("둘째 항공사")'))
    .first()
    .waitFor();
  const id = await a2.locator('.airline:not(.past)').first().getAttribute('id');
  await wait(t2, '', id + '.q1.f0');
  await write(t2, id + '.q1.f0', '둘째 답변');
  await input(a2, 'other', '첫 항공사');
  await wait(a2, '첫 항공사 답변', 'o5.initial.q1.f0');
  await wait(a2, '둘째 답변', id + '.q1.f0');
  for (let x = 1; x <= 6; x++) {
    await write(a2, 'o3.q' + x + '.f0', '대한항공 ' + x);
    if (x > 1) await write(t2, 'o5.initial.q' + x + '.f0', 'LCC ' + x);
  }
  await write(a2, 'o6.note.f0', '마지막 수업');
  await input(t2, 'topic', '서비스 상황 면접');
  await a2.locator('#topic:text-is("서비스 상황 면접")').waitFor();
  await a2.reload();
  for (let x = 1; x <= 6; x++) {
    await wait(a2, '대한항공 ' + x, 'o3.q' + x + '.f0');
    await wait(a2, x === 1 ? '첫 항공사 답변' : 'LCC ' + x, 'o5.initial.q' + x + '.f0');
  }
  await wait(a2, '마지막 수업', 'o6.note.f0');
  console.log('기업분석 12개 재접속, 회사 교체·복귀, 반 주제 변경과 메모 분리');
  const long = '한 문단의 호흡을 다듬으며 다음 서비스 상황에 어떻게 응대할지 연습합니다. '.repeat(60);
  await write(a2, 'w3.q1.draft', long);
  await wait(t2, long, 'w3.q1.draft');
  const scroll = await edit(a2, 'w3.q1.draft').evaluate((el) => [el.clientHeight, el.scrollHeight]);
  assert(scroll[0] >= scroll[1] - 2);
  await a2.context().setOffline(true);
  await edit(a2, 'w3.q2.note').click();
  await a2.keyboard.insertText('다시 연결할 때까지 보존');
  await a2.waitForTimeout(240);
  await a2.close();
  await write(t2, 'w3.q2.note', '함께 수정');
  await a2.context().setOffline(false);
  const recovered = await a2.context().newPage();
  recovered.setDefaultTimeout(8000);
  await recovered.goto(base + '/wonder-log.html?app=' + app + '#w3.q2');
  await edit(recovered, 'w3.q2.note').waitFor();
  await saved(recovered);
  if (process.env.WL_VIDEO) await recovered.locator('#logVideoPlay').waitFor();
  const loaded = await edit(recovered, 'w3.q2.note').textContent();
  assert.match(loaded, /다시 연결할 때까지 보존/);
  assert.match(loaded, /함께 수정/);
  await wait(t2, loaded, 'w3.q2.note');
  console.log('긴 본문 자동 높이와 오프라인 창 종료 후 재접속 복구 확인');
  await query('delete from wonder_private.log_teachers where group_id=$1 and person=$2',[classA,first]);
  await t2.getByText('열람 권한이 변경되었어요.', { exact: false }).waitFor();
  await assert.rejects(rpc(first, 'sync', { app, session: randomUUID() }), { code: '42501' });
  assert.equal(await canSee(first, app), false);
  assert.equal(await canSee(peer, app), false);
  await rpc(second, 'open', { app, session: randomUUID() });
  await query("update academy_private.enrollments set status='completed' where id=$1", [enrollment]);
  await recovered.reload();
  await wait(recovered, final);
  assert.equal(await edit(recovered).getAttribute('contenteditable'), 'false');
  await assert.rejects(rpc(second, 'open', { app, session: randomUUID() }), { code: '42501' });
  console.log('배정 변경 후 연결 종료·타 강사 유지 · 종강 후 본인 읽기 전용');
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  console.log('PASS · 운영 사이트 네트워크 요청 없음');
} finally {
  await Promise.all(browsers.map((b) => b.close()));
  sockets.close();
  host.close();
  await db.close();
}
