// 실제 온라인 강의 함수에서 영합각 심화의 관리자 미리보기·수강생 재생·정리 경계를 검사한다.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const {stripTypeScriptTypes}=require('node:module')
const source=stripTypeScriptTypes(fs.readFileSync('supabase/functions/online-course/index.ts','utf8').replace(/^import .*?\r?\n/m,''))
const course='expression-advanced',lessonId='00000000-0000-4000-8000-000000000001',fileId='00000000-0000-4000-8000-000000000002'
const folder=course+'/'+lessonId+'/video/',original=folder+fileId+'.mp4',web=folder+fileId+'.web-720p.mp4'
const material=course+'/'+lessonId+'/material/guide.pdf'
async function check(mode,o={}){
 const admin=mode.startsWith('admin-'),download=mode.endsWith('material'),id=o.course||course
 const lesson={id:lessonId,course_id:id,video_path:o.path||original,material_path:material,published:true}
 const enrollment={id:'enrollment',member_id:'member',course_id:id,started_at:'2026-01-01',expires_at:o.expiring?new Date(Date.now()+30000).toISOString():null}
 const tables={members:[{id:'member',role:admin&&!o.nonAdmin?'admin':'member',agreed_at:'yes',terms_version:'2026-10-05'}],
  online_courses:[{id,revision:1}],online_enrollments:[enrollment],online_lessons:[lesson],online_video_cleanup:[]}
 const signs=[],removed=[],calls=[],lists=[]
 const storage={
  async list(dir,{search}){
   lists.push([dir,search])
   const rows=[{path:material},{path:lesson.video_path,omit:o.noOriginal},{path:o.web||web,omit:o.noWeb,size:o.empty?0:42},
    {path:web+'.other'}]
   return {data:rows.filter(r=>!r.omit&&r.path.startsWith(dir+'/')&&r.path.slice(dir.length+1).includes(search))
    .map(r=>({name:r.path.slice(dir.length+1),id:'object',metadata:{size:r.size??42,mimetype:'video/mp4'}}))}
  },
  async createSignedUrl(path,ttl,opts){
   signs.push({path,ttl,download:opts?.download})
   if(path===web&&o.throwSign)throw Error('offline')
   if((path===web&&o.failSign)||o.failAll)return {error:{},data:null}
   return {data:{signedUrl:'https://example.invalid/'+path}}
  },
  async remove(paths){removed.push(...paths);return {error:null}}
 }
 const client={
  auth:{getUser:async()=>({data:{user:{id:'member'}}})},
  from(table){
   let rows=tables[table]
   const one=async()=>({data:rows[0]})
   const q={select:()=>q,order:()=>q,limit:()=>q,neq:()=>q,eq(k,v){rows=rows.filter(r=>r[k]===v);return q},
    maybeSingle:one,single:one,then(resolve){resolve({data:rows})}}
   return q
  },
  async rpc(n){calls.push(n);return {data:n==='oc_claim_video_cleanup'?[{path:o.job,lease:'lease'}]:{ok:true}}},
  storage:{from(bucket){assert.equal(bucket,'online-course-assets');return storage}}
 }
 let handler
 vm.runInNewContext(source,{createClient:()=>client,Deno:{serve:f=>handler=f,env:{get:()=>''}},Request,Response,console:{error(){}}})
 const body={action:mode==='admin-video'||mode==='admin-material'?'admin-preview':mode,kind:download?'material':'video',
  lessonId,courseId:o.requestCourse||id,enrollmentId:enrollment.id,path:'ignore-client-path'}
 const result=await handler(new Request('https://example.invalid',{method:'POST',body:JSON.stringify(body)}))
 return {body:await result.json(),signs,removed,calls,lists}
}
;(async()=>{
 for(const action of ['play','admin-video']){
  for(const o of [{},{noWeb:true},{empty:true},{throwSign:true},{failSign:true}]){
   const r=await check(action,o),fallback=o.throwSign||o.failSign,chosen=fallback||o.noWeb||o.empty?original:web
   assert.equal(r.body.url,'https://example.invalid/'+chosen)
   assert.deepEqual(r.signs.map(s=>s.path),fallback?[web,original]:[chosen])
   assert(r.signs.every(s=>s.ttl===90&&!s.download))
   assert.equal(r.lists.length,1)
   assert.deepEqual(r.calls,action==='play'?['oc_start']:[])
  }
  const fail=await check(action,{failAll:true})
  assert.equal(fail.body.error,'media_unavailable');assert.equal(fail.calls.length,0)
  const other=original.replace(course,'other').replace('.mp4','.webm'),paired=web.replace(course,'other')
  assert.deepEqual((await check(action,{course:'other',path:other,web:paired})).signs.map(s=>s.path),[paired])
  const wrongLesson=original.replace(lessonId,fileId)
  assert.deepEqual((await check(action,{path:wrongLesson})).signs.map(s=>s.path),[wrongLesson])
  assert.deepEqual((await check(action,{course:'other'})).signs.map(s=>s.path),[original])
 }
 for(const action of ['material','admin-material']){
  const r=await check(action)
  assert.deepEqual(r.signs,[{path:material,ttl:90,download:true}]);assert.equal(r.calls.length,0)
 }
 const missing=await check('play',{noOriginal:true})
 assert.equal(missing.body.error,'content_not_ready');assert.equal(missing.signs.length,0);assert.equal(missing.calls.length,0)
 const denied=await check('admin-video',{nonAdmin:true})
 assert.equal(denied.body.error,'forbidden');assert.equal(denied.lists.length+denied.signs.length,0)
 const expiring=await check('play',{expiring:true,failSign:true})
 assert.equal(expiring.signs.length,2);assert(expiring.signs.every(s=>s.ttl>0&&s.ttl<=30))
 const foreign=await check('play',{course:'other',requestCourse:course})
 assert.deepEqual(foreign.signs.map(s=>s.path),[original])
 for(const job of [original,original.replace(course,'other'),material,web]){
  const cleanup=await check('admin-load',{job})
  assert.deepEqual(cleanup.removed,job===original?[original,web]:job.startsWith('other/')?[job,web.replace(course,'other')]:[job])
 }
 console.log('영합각 심화 재생용 영상 검증 통과. 관리자·학생 경로, 원본 복구, 권한·시간, 다른 과정·자료 분리, 기존 정리 작업 연동')
})().catch(e=>{console.error(e);process.exitCode=1})
