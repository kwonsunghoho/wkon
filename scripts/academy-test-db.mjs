import fs from 'node:fs/promises';
import path from 'node:path';

// 운영 연결 없이 로컬 테스트에서만 사용하는 회원·수업 환경.
export async function prepareCoursework(db){
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql as $$ select current_setting('request.jwt.claim.role',true) $$;
grant usage on schema auth,storage to authenticated,anon,service_role;
create table public.members(id uuid primary key,name text,email text,role text,agreed_at timestamptz);
create function public.is_admin() returns boolean language sql security definer as $$select exists(select 1 from public.members where id=auth.uid() and role='admin')$$;
create function public.is_challenge_participant(text) returns boolean language sql as $$select auth.uid() is not null$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb,created_at timestamptz default now());
alter table storage.objects enable row level security;
grant select,insert,update,delete on storage.objects to authenticated;
create function storage.foldername(text) returns text[] language sql as $$select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1]$$;
create policy own_read on storage.objects for select to authenticated using((storage.foldername(name))[1]=auth.uid()::text);
create table public.challenge_submissions(id uuid primary key default gen_random_uuid(),member_id uuid,challenge text,type text,storage_path text,created_at timestamptz default now(),updated_at timestamptz default now());
create table public.recordings(id uuid primary key default gen_random_uuid(),member_id uuid,storage_path text,created_at timestamptz default now());
grant select,insert,update on public.challenge_submissions to authenticated;
create function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at:=now();return new;end$$;
create trigger trg_challenge_submissions_updated_at before update on public.challenge_submissions for each row execute function public.set_updated_at();
`);
const ids=['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004'];
for(let i=0;i<ids.length;i++)await db.query('insert into members values($1,$2,$3,$4,now())',[ids[i],['관리자','학생가','학생나','선생님'][i],`test${i}@example.invalid`,i?'member':'admin']);
await db.exec(await fs.readFile('supabase/migrations/20260927150000_submission_feedback.sql','utf8'));
const migration=(await fs.readdir('supabase/migrations')).find(x=>x.endsWith('_academy_coursework.sql'));
await db.exec(await fs.readFile(path.join('supabase/migrations',migration),'utf8'));
return ids;
}
