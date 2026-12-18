// 외부 요청 없이 실제 lab-file 핸들러의 열람·다운로드 파일 선택과 권한 확인을 검사한다.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const path = 'question/fixture.pdf';
let benefit={}, serve, user, row, attached, signed, audit;
globalThis.Deno = { serve: f => { serve=f; }, env: { get: k=>k } };
globalThis.testLabClient = (_url,_key,options) => options ? {rpc:async name=>{assert.equal(name,'regular_shelf_access');return benefit;},auth:{getUser:async()=>({data:{user}})}} : {
  from(table) {
    if(table==='lab_downloads')return {insert:async entry=>audit.push(entry.kind)};
    const query = {
      select(){return this;},eq(){return this;},order(){return this;},
      maybeSingle:async()=>({data:table==='lab_resources'?row:null}),
      then(resolve,reject){return Promise.resolve({data:attached}).then(resolve,reject);}
    };
    return query;
  },
  storage:{from(bucket){assert.equal(bucket,'lab-files');return {
    createSignedUrl:async(p,ttl,opts)=>{signed.push([p,ttl,opts]);return{data:{signedUrl:'https://example.invalid/signed'}};}
  };}}
};
const hook=registerHooks({resolve(s,c,next){
  if(s==='npm:@supabase/supabase-js@2')return{url:'data:text/javascript,export const createClient=(...a)=>globalThis.testLabClient(...a)',shortCircuit:true};
  return next(s,c);
}});
try {
  await import('../supabase/functions/lab-file/index.ts');
  row={id:'test',title:'연습 자료',storage_path:path,file_ext:'pdf',published:true,price:0,delivery:'download',watermark:false};
  user={id:'fixture-a'}; attached=[]; signed=[]; audit=[];
  const call=async(mode)=> (await serve(new Request('https://example.invalid',{method:'POST',body:JSON.stringify({resourceId:row.id,mode})}))).json();
  assert.equal((await call('view')).watermarked,true);
  user={id:'fixture-b'};
  assert.equal((await call('download')).watermarked,true);
  assert.deepEqual(signed,[['common-a6-v2/'+path,60,undefined],['common-a6-v2/'+path,60,{download:'연습 자료.pdf'}]]);
  assert.deepEqual(audit,['view','download']);
  row.delivery='view';
  assert.equal((await call('download')).code,'view_only');
  user=null;
  assert.equal((await call('view')).code,'need_login');
  assert.equal(signed.length,2);
  row.delivery='download';user={id:'fixture-b'};
  attached=[{id:'file',storage_path:'question/notes.txt',file_ext:'txt'}];
  assert.equal((await call('download')).watermarked,false);
  assert.equal(signed.at(-1)[0],'question/notes.txt');
  row.shelf='question';row.price=1000;attached=[];
  benefit={data:{active:false}};
  assert.equal((await call('view')).code,'need_purchase');
  benefit={data:{active:true,label:'김** · 0123456789'}};
  assert.equal((await call('view')).memberMark,benefit.data.label);
  assert.equal((await call('download')).memberMark,benefit.data.label);
  row.delivery='view';
  assert.equal((await call('download')).code,'view_only');
  benefit={error:{}};
  assert.equal((await call('view')).code,'need_purchase');
  console.log('회원·방식 무관 동일한 A안 제공, 화면 전용·로그인 및 일반 파일 확인');
} finally { hook.deregister(); delete globalThis.Deno; delete globalThis.testLabClient; }
