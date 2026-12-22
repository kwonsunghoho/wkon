-- 직원별 기본 직급과 예외. 이전 직원은 최초 저장 전까지 종전 권한을 그대로 읽는다.
begin;
create table monc_access.staff_profiles(
 staff_id uuid primary key references operations_private.staff(id) on delete cascade,
 member_id uuid not null references public.members(id) on delete cascade,
 grade text not null check(grade in ('manager','teacher')),
 sales_all boolean not null, content boolean not null, delegate boolean not null
);
alter table monc_access.staff_profiles enable row level security;
revoke all on monc_access.staff_profiles from public,anon,authenticated,service_role;

create function monc_access.defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"manager":["teach","plan_class","register","consult","assign_all","sales_all","content"],"teacher":["teach","consult"]}'::jsonb
$$;
-- 기존 개별 배정권은 유지한다. 실적 전체 조회와 재무 담당 권한은 별개다.
create function monc_access.profile(s operations_private.staff) returns jsonb language sql stable set search_path='' as $$
 with g as (
 select coalesce(array_agg(distinct capability order by capability),'{}') caps,
  coalesce(array_agg(distinct target_staff_id order by target_staff_id) filter(where capability='assign_one'),'{}') targets
 from monc_access.grants
 where staff_id=s.id and member_id=s.member_id and revoked_at is null and granted_at<=now() and (expires_at is null or expires_at>now())
 ), x as (
 select g.*,m.is_owner and m.role='admin' as master,
 coalesce(z.grade='manager',m.is_owner and m.role='admin' or g.caps @> array['personnel','finance']) as manager,
 z.sales_all,z.content,z.delegate
 from g join public.members m on m.id=s.member_id
 left join monc_access.staff_profiles z on z.staff_id=s.id and z.member_id=m.id
 )
 select jsonb_build_object('grade',case when manager or master then 'manager' else 'teacher' end,
 'master',master,'targets',targets,'caps',
 to_jsonb(array(select c from unnest(caps) c where c in ('teach','plan_class','register','consult','transfer','card','refund','assign_all')))
 ||case when coalesce(sales_all,manager) then '["sales_all"]'::jsonb else '[]' end
 ||case when coalesce(content,manager) then '["content"]'::jsonb else '[]' end
 ||case when master or delegate then '["delegate"]'::jsonb else '[]' end)
 from x
$$;
create function monc_access.current_profile() returns jsonb language sql stable set search_path='' as $$
 select coalesce((select monc_access.profile(s) from operations_private.staff s join monc_access.active_staff a on a.id=s.id
 where s.member_id=auth.uid() and s.work),'{}'::jsonb)
$$;
create or replace function monc_access.management() returns boolean language sql stable set search_path='' as $$
 select monc_access.owner_staff() or coalesce((select p.grade='manager' from monc_access.staff_profiles p
 join monc_access.active_staff s on s.id=p.staff_id and s.member_id=p.member_id where s.member_id=auth.uid() and s.work),
 monc_access.allowed('personnel') and monc_access.allowed('finance'))
$$;
create function monc_access.feature(k text) returns boolean language sql stable set search_path='' as $$
 select coalesce((monc_access.current_profile()->'caps') ? k,false)
$$;
create function monc_access.edit_staff() returns boolean language sql stable set search_path='' as $$
 select monc_access.owner_staff() or monc_access.feature('delegate')
$$;
create function monc_access.staff_overview() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('owner',monc_access.owner_staff(),'defaults',monc_access.defaults(),'items',
 coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'member_id',s.member_id,'name',s.name,'active',s.active,
 'schedule',s.schedule,'work',s.work,'revision',s.revision)||monc_access.profile(s) order by s.active desc,s.name,s.id)
 from operations_private.staff s where s.member_id is not null),'[]'))
$$;

create function monc_access.save_profile(p jsonb,actor uuid) returns jsonb language plpgsql set search_path='' as $$
declare
 account uuid:=(p->>'member_id')::uuid; who operations_private.staff; prior_live boolean; prev jsonb; changed jsonb;
 boss boolean:=monc_access.owner_staff(); grade text:=p->>'grade'; live boolean:=(p->>'active')::boolean;
 caps text[]; wanted text[]; chosen uuid[]; target uuid; item text; is_master boolean;
begin
 if not monc_access.edit_staff() or actor is distinct from (select id from monc_access.active_staff where member_id=auth.uid() and work)
 then raise exception 'forbidden' using errcode='42501';end if;
 select (m.role='admin' and m.is_owner) into is_master from public.members m
 where m.id=account and m.archived_at is null and m.agreed_at is not null for share;
 if not found then raise exception 'member_required';end if;
 select * into who from operations_private.staff where member_id=account for update;
 prior_live:=who.active;prev:=monc_access.profile(who);
 if who.revision is distinct from (p->>'revision')::int or (who.id is not null and prev is distinct from p->'expected')
 then raise exception 'conflict' using errcode='40001';end if;
 if grade is null or grade not in ('manager','teacher') or live is null or nullif(trim(p->>'name'),'') is null
 or jsonb_typeof(p->'caps') is distinct from 'array' or jsonb_typeof(p->'targets') is distinct from 'array' then raise exception 'bad_profile';end if;
 caps:=array(select distinct jsonb_array_elements_text(p->'caps'));
 chosen:=array(select distinct jsonb_array_elements_text(p->'targets')::uuid);
 if array_position(caps,null) is not null or array_position(chosen,null) is not null or not (caps <@ array['teach','plan_class','register','consult','transfer','card','refund','assign_all','sales_all','content','delegate'])
 or 'refund'=any(caps) and (grade<>'manager' or not 'sales_all'=any(caps))
 then raise exception 'bad_profile';end if;
 if is_master and (not live or grade<>'manager' or not 'delegate'=any(caps))
 then raise exception 'self_disable';end if;
 -- 위임받은 편집자는 타 연구원의 수업·상담만 편집한다. 본인 권한과 고권한 계정은 잠근다.
 if not boss and (who.id is null or who.id=actor or is_master or prev->>'grade'<>'teacher' or grade<>'teacher'
 or live is distinct from who.active or not live or not who.schedule or not who.work
 or who.name is distinct from p->>'name' or (prev->'caps') ? 'delegate'
 or exists(select 1 from unnest(array['card','transfer','refund','assign_all','content','sales_all','delegate']) q
   where (q=any(caps)) is distinct from ((prev->'caps') ? q))
 or to_jsonb(array(select t from unnest(chosen) t order by t)) is distinct from prev->'targets')
 then raise exception 'forbidden' using errcode='42501';end if;
 if who.id is null and (not live or not boss) then raise exception 'forbidden';end if;
 insert into operations_private.staff(member_id,name,active,schedule,work)
 values(account,trim(p->>'name'),live,true,true)
 on conflict(member_id) do update set name=excluded.name,active=live,schedule=true,work=true,revision=operations_private.staff.revision+1
 returning * into who;
 insert into monc_access.staff_profiles values(who.id,account,grade,'sales_all'=any(caps),'content'=any(caps),'delegate'=any(caps))
 on conflict(staff_id) do update set member_id=excluded.member_id,grade=excluded.grade,sales_all=excluded.sales_all,content=excluded.content,delegate=excluded.delegate;
 wanted:=array(select c from unnest(caps) c where c not in ('sales_all','content','delegate'));
 if grade='manager' then wanted:=wanted||array['personnel','finance','mvp'];end if;
 -- 미변경 항목은 최초 부여 시각·만료일·교육 기록을 덮어쓰지 않는다.
 update monc_access.grants g set revoked_at=now() where g.staff_id=who.id and g.member_id=account and g.revoked_at is null
 and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())
 and (case when g.capability='assign_one' then not g.target_staff_id=any(chosen)
      when g.capability in ('finance','personnel','mvp') and prev->>'grade'=grade then false
      else not g.capability=any(wanted) end);
 foreach item in array wanted loop
  if item in ('finance','personnel','mvp') and prev->>'grade'=grade then continue;end if;
  if not exists(select 1 from monc_access.grants g where g.staff_id=who.id and g.member_id=account and g.capability=item
    and revoked_at is null and granted_at<=now() and (expires_at is null or expires_at>now())) then
   insert into monc_access.grants(staff_id,member_id,capability) values(who.id,account,item);
  end if;
 end loop;
 foreach target in array chosen loop
  if not exists(select 1 from monc_access.grants g where g.staff_id=who.id and g.member_id=account and g.capability='assign_one'
    and g.target_staff_id=target and revoked_at is null and granted_at<=now() and (expires_at is null or expires_at>now())) then
   insert into monc_access.grants(staff_id,member_id,capability,target_staff_id,target_member_id)
    select who.id,account,'assign_one',a.id,a.member_id from monc_access.active_staff a where a.id=target and a.work and a.id<>who.id;
   if not found then raise exception 'bad_profile';end if;
  end if;
 end loop;
 changed:=monc_access.profile(who);
 insert into operations_private.history(target_id,kind,actor_id,action,before_data,after_data)
 values(who.id,'staff',actor,'staff_save',coalesce(prev,'{}')||jsonb_build_object('active',prior_live),changed||jsonb_build_object('active',live));
 return jsonb_build_object('id',who.id,'revision',who.revision);
end $$;

revoke all on function monc_access.defaults(),monc_access.profile(operations_private.staff),monc_access.current_profile(),
 monc_access.feature(text),monc_access.edit_staff(),monc_access.staff_overview(),monc_access.save_profile(jsonb,uuid)
 from public,anon,authenticated,service_role;

-- 이전 클라이언트에서 직급·재직 상태를 덮어쓰지 못하도록 기존 쓰기 경로를 교체한다.
do $patch$
declare f text; a int; b int; k text;
begin
 f:=pg_get_functiondef('monc_access.workspace()'::regprocedure);
 k:='''management'',monc_access.management(),';
 if strpos(f,k)=0 then raise exception '직원 화면 버전 확인';end if;
 f:=replace(f,k,k||$s$
   'staff_admin',monc_access.edit_staff(),'staff_profiles',true,'sales_all',monc_access.feature('sales_all'),
   'content',monc_access.feature('content'),$s$);
 execute f;
 f:=pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure);
 k:='elsif a=''members'' then';
 if strpos(f,k)=0 then raise exception '직원 조회 기준 확인';end if;
 f:=replace(f,k,$s$elsif a='staff_profiles' then
   if not monc_access.edit_staff() then raise exception 'forbidden' using errcode='42501';end if;
   return monc_access.staff_overview();
 $s$||k);
 a:=strpos(f,'elsif a=''staff_save'' then');b:=strpos(f,'elsif a in (''schedule_save'',''schedule_batch'') then');
 if a=0 or b<=a then raise exception '직원 저장 기준 확인';end if;
 f:=left(f,a-1)||$s$elsif a='staff_profile_save' then result:=monc_access.save_profile(p,actor.id);
 elsif a='staff_save' then raise exception 'refresh_required';
 $s$||substr(f,b);
 execute f;
 f:=pg_get_functiondef('operations_private.sales_month(uuid,jsonb)'::regprocedure);
 k:='team boolean:=monc_access.management()';
 if strpos(f,k)=0 then raise exception '직원 매출 확인';end if;
 execute replace(f,k,'team boolean:=monc_access.feature(''sales_all'')');
 f:=pg_get_functiondef('operations_private.report(uuid,jsonb)'::regprocedure);
 k:='finance boolean:=monc_access.management()';
 if strpos(f,k)=0 then raise exception '업무 보고 확인';end if;
 execute replace(f,k,'finance boolean:=monc_access.feature(''sales_all'') and monc_access.management()');
 f:=pg_get_functiondef('academy_private.admission_board(uuid,jsonb)'::regprocedure);
 f:=replace(f,'monc_access.management()','(monc_access.management() and monc_access.feature(''sales_all''))');
 if strpos(f,'monc_access.feature(''sales_all'')')=0 then raise exception '상담 매출 확인';end if;
 execute f;
 f:=pg_get_functiondef('operations_private.record_performance(text,jsonb,uuid)'::regprocedure);
 k:='if not monc_access.allowed(''finance'') then';
 if strpos(f,k)=0 then raise exception '수동 매출 확인';end if;
 execute replace(f,k,'if not monc_access.feature(''sales_all'') or (a=''work_refund'' and not monc_access.allowed(''refund'')) or not monc_access.allowed(''finance'') then');
end $patch$;

-- 홈페이지 전체 관리자 승격 없이 배너와 유튜브 편집만 위임한다.
create function monc_access.home_editor() returns boolean language sql stable security definer set search_path='' as $$
 select case when exists(select 1 from operations_private.staff s where s.member_id=auth.uid())
 then monc_access.feature('content') else public.is_admin() end
$$;
revoke all on function monc_access.home_editor() from public,anon,service_role;
grant execute on function monc_access.home_editor() to authenticated;
create policy monc_desk_home_add on public.site_config for insert to authenticated
 with check(key in ('home_banners','home_youtube_videos') and monc_access.home_editor());
create policy monc_desk_home_edit on public.site_config for update to authenticated
 using(key in ('home_banners','home_youtube_videos') and monc_access.home_editor())
 with check(key in ('home_banners','home_youtube_videos') and monc_access.home_editor());
create policy monc_desk_home_limit_add on public.site_config as restrictive for insert to authenticated
 with check(key not in ('home_banners','home_youtube_videos') or monc_access.home_editor());
create policy monc_desk_home_limit_edit on public.site_config as restrictive for update to authenticated
 using(key not in ('home_banners','home_youtube_videos') or monc_access.home_editor())
 with check(key not in ('home_banners','home_youtube_videos') or monc_access.home_editor());
create policy monc_desk_home_limit_delete on public.site_config as restrictive for delete to authenticated
 using(key not in ('home_banners','home_youtube_videos') or monc_access.home_editor());
create policy monc_desk_poster_add on storage.objects for insert to authenticated
 with check(bucket_id='lecture-images' and name like 'home-banners/%' and monc_access.home_editor());
create policy monc_desk_poster_limit on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'lecture-images' or name not like 'home-banners/%' or monc_access.home_editor());
commit;
