-- 기존 유료 자료와 일반반 수강 혜택은 별도로 판정한다.
begin;
create function academy_private.regular_access() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('active',true,'until',max(e.ends_on),'label',
    coalesce(left(nullif(trim(m.name),''),1),'학')||'** · '||upper(substr(md5(m.id::text||'monc-regular'),1,10)))
 from academy_private.enrollments e join academy_private.terms t on t.course_id=e.course_id
 join public.members m on m.id=e.member_id
 where e.member_id=auth.uid() and e.status='active' and m.archived_at is null and m.agreed_at is not null
   and (now() at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on
 group by m.id,m.name),'{"active":false}'::jsonb)
$$;
create function public.regular_shelf_access() returns jsonb language sql stable security invoker set search_path='' as $$
 select academy_private.regular_access()
$$;
revoke all on function academy_private.regular_access(),public.regular_shelf_access() from public,anon,authenticated,service_role;
grant execute on function academy_private.regular_access(),public.regular_shelf_access() to authenticated;

-- 정규반 유효 기간에는 0원 구매 이력을 만들지 않는다. 별도 구입과 기존 재학생 지급 내역은 보존한다.
do $patch$
declare f text:=pg_get_functiondef('public.claim_free_resource(uuid)'::regprocedure);
begin
 f:=replace(f,'if not public.monc_is_student() then',$new$
 if (academy_private.regular_access()->>'active')::boolean and exists(
   select 1 from public.lab_resources where id=p_resource and published and shelf in ('airline','question'))
 then return jsonb_build_object('ok',true,'temporary',true);end if;
 if not public.monc_is_student() then$new$);
 if strpos(f,'''temporary'',true')=0 then raise exception '재학생 지급 기준 확인 필요';end if;
 execute f;
end $patch$;

-- 관리자는 30일간 정규반 학생 중 실제로 사용한 인원과 열람·다운로드 기록을 확인한다.
create function academy_private.resource_usage(p jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare target uuid:=(p->>'resource')::uuid;
begin
 if not monc_access.owner_staff() then raise exception 'forbidden';end if;
 return (with users as (
  select e.member_id,e.starts_on,e.ends_on from academy_private.enrollments e join academy_private.terms t on t.course_id=e.course_id
  where e.status<>'revoked' and e.member_id is not null and e.ends_on>=(now() at time zone 'Asia/Seoul')::date-29
   and e.starts_on<=(now() at time zone 'Asia/Seoul')::date
 ), base as (select count(distinct member_id) n from users),
 logs as (select a.resource_id,a.user_id,a.kind,a.created_at from public.lab_downloads a
  where a.kind in ('view','download') and a.created_at>=(((now() at time zone 'Asia/Seoul')::date-29)::timestamp at time zone 'Asia/Seoul')
  and exists(select 1 from users u where u.member_id=a.user_id and (a.created_at at time zone 'Asia/Seoul')::date between u.starts_on and u.ends_on)),
 ranks as (select r.id,r.title,count(distinct a.user_id) readers,count(a.user_id) hits,
  round(100.0*count(distinct a.user_id)/nullif((select n from base),0)) rate from public.lab_resources r left join logs a on a.resource_id=r.id
  where r.published and r.shelf in ('airline','question') group by r.id,r.title)
 select jsonb_build_object('total',(select n from base),'items',coalesce((select jsonb_agg(to_jsonb(r) order by readers desc,hits desc,title) from ranks r),'[]'),
 'detail',coalesce((select jsonb_agg(jsonb_build_object('at',a.created_at,'kind',a.kind,'name',m.name) order by a.created_at desc)
   from logs a join public.members m on m.id=a.user_id where a.resource_id=target),'[]')));
end $$;
revoke all on function academy_private.resource_usage(jsonb) from public,anon,authenticated,service_role;
do $patch$
declare f text:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
begin
 f:=replace(f,'if p_action=''learn_home'' then',$new$if p_action='learn_usage' then return academy_private.resource_usage(p);
 elsif p_action='learn_home' then$new$);
 if strpos(f,'academy_private.resource_usage(p)')=0 then raise exception '학습 기능을 먼저 적용하세요';end if;
 execute f;
end $patch$;
commit;
notify pgrst,'reload schema';
