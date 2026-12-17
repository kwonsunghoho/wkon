-- 등록 학생이 없어도 반별 원더로그 권한을 확인한다. 홈에는 본인의 권한 여부만 반환한다.
begin;
set local lock_timeout='3s';
create function wonder_private.log_home() returns boolean
language sql stable security definer set search_path='' as $$
 select exists (
   select 1 from wonder_private.log_instructors i
   join wonder_private.log_classes c on c.group_id=i.group_id
   where i.person=auth.uid()
 )
$$;
revoke all on function wonder_private.log_home() from public,anon,authenticated;
grant execute on function wonder_private.log_home() to authenticated;

create or replace function public.wonder_log(act text,p jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$
 select case when act='teacher_home' then to_jsonb(wonder_private.log_home())
             else wonder_private.log_api(act,p) end
$$;
revoke all on function public.wonder_log(text,jsonb) from public,anon;
grant execute on function public.wonder_log(text,jsonb) to authenticated;
commit;
