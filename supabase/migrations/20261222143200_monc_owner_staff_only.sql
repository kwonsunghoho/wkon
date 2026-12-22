-- 직원 권한 관리는 홈페이지 마스터 관리자 전용이다. 과거 위임 기록은 권한으로 해석하지 않는다.
begin;
create or replace function monc_access.edit_staff() returns boolean language sql stable set search_path='' as $$
 select monc_access.owner_staff()
$$;
create or replace function monc_access.staff_overview() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('owner',monc_access.owner_staff(),'defaults',monc_access.defaults(),'items',
 coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'member_id',s.member_id,'name',s.name,'active',s.active,
 'schedule',s.schedule,'work',s.work,'revision',s.revision)||monc_access.profile(s) order by s.active desc,s.name,s.id)
 from operations_private.staff s where s.member_id is not null),'[]'))
 where monc_access.owner_staff()
$$;


create or replace function monc_access.profile(s operations_private.staff) returns jsonb language sql stable set search_path='' as $$
 with g as (
 select coalesce(array_agg(distinct capability order by capability),'{}') caps,
  coalesce(array_agg(distinct target_staff_id order by target_staff_id) filter(where capability='assign_one'),'{}') targets
 from monc_access.grants
 where staff_id=s.id and member_id=s.member_id and revoked_at is null and granted_at<=now() and (expires_at is null or expires_at>now())
 ), x as (
 select g.*,m.is_owner and m.role='admin' as master,
 coalesce(z.grade='manager',m.is_owner and m.role='admin' or g.caps @> array['personnel','finance']) as manager,
 z.sales_all,z.content
 from g join public.members m on m.id=s.member_id
 left join monc_access.staff_profiles z on z.staff_id=s.id and z.member_id=m.id
 )
 select jsonb_build_object('grade',case when manager or master then 'manager' else 'teacher' end,
 'master',master,'targets',targets,'caps',
 to_jsonb(array(select c from unnest(caps) c where c in ('teach','plan_class','register','consult','transfer','card','refund','assign_all')))
 ||case when coalesce(sales_all,manager) then '["sales_all"]'::jsonb else '[]' end
 ||case when coalesce(content,manager) then '["content"]'::jsonb else '[]' end)
 from x
$$;

create or replace function monc_access.save_profile(p jsonb,actor uuid) returns jsonb language plpgsql set search_path='' as $$
declare
 account uuid:=(p->>'member_id')::uuid; who operations_private.staff; prior_live boolean; prev jsonb; changed jsonb;
 boss boolean:=monc_access.owner_staff(); grade text:=p->>'grade'; live boolean:=(p->>'active')::boolean;
 caps text[]; wanted text[]; chosen uuid[]; target uuid; item text; is_master boolean;
begin
 if not boss or actor is distinct from (select id from monc_access.active_staff where member_id=auth.uid() and work)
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
 if array_position(caps,null) is not null or array_position(chosen,null) is not null or not (caps <@ array['teach','plan_class','register','consult','transfer','card','refund','assign_all','sales_all','content'])
 or 'refund'=any(caps) and (grade<>'manager' or not 'sales_all'=any(caps))
 then raise exception 'bad_profile';end if;
 if is_master and (not live or grade<>'manager')
 then raise exception 'self_disable';end if;
 if who.id is null and not live then raise exception 'forbidden';end if;
 insert into operations_private.staff(member_id,name,active,schedule,work)
 values(account,trim(p->>'name'),live,true,true)
 on conflict(member_id) do update set name=excluded.name,active=live,schedule=true,work=true,revision=operations_private.staff.revision+1
 returning * into who;
 insert into monc_access.staff_profiles values(who.id,account,grade,'sales_all'=any(caps),'content'=any(caps),false)
 on conflict(staff_id) do update set member_id=excluded.member_id,grade=excluded.grade,sales_all=excluded.sales_all,content=excluded.content,delegate=excluded.delegate;
 wanted:=array(select c from unnest(caps) c where c not in ('sales_all','content'));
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


commit;
