-- 원더몬크의 반별 수강과 재학생 승인을 분리한다. 기간은 한국 날짜 양끝을 포함한다.
begin;
set local lock_timeout='4s';

create view wonder_private.program_access with (security_invoker=true) as
select a.id app_id,a.member_id,g.id group_id,a.program_id,
       greatest(e.starts_on,d.first_day) opens_on,
       least(e.ends_on,d.first_day+41+
         case when g.break_start between d.first_day and d.first_day+41 then 7 else 0 end) ends_on
from wonder_private.applications a
join wonder_private.groups g on g.id=a.class_id and g.program_id=a.program_id and g.kind='class'
join wonder_private.programs p on p.id=g.program_id and p.slug<>'wonder-qa-missions'
join academy_private.enrollments e on e.id=a.enrollment_id and e.member_id=a.member_id
  and e.course_id=g.course_id and e.status='active'
join public.members m on m.id=a.member_id and m.agreed_at is not null and m.archived_at is null
cross join lateral (select nullif(p.policy->>'training_start','')::date first_day) d
where a.final_result='passed' and a.reply is distinct from 'declined' and a.completed_at is null
  and d.first_day is not null and (exists(select from wonder_private.included_rounds b where b.program_id=p.id)
    or exists(select from wonder_private.advanced_days ad where ad.group_id=g.id));
revoke all on wonder_private.program_access from public,anon,authenticated,service_role;

-- 원본 신청과 연결이 끊겨도 일반 무료 신청으로 바뀌지 않게 출처를 보존한다.
alter table public.applications add column wonder_included boolean not null default false;
update public.applications a set wonder_included=true
where exists(select from wonder_private.included_registrations z where z.registration_id=a.id);
do $patch$
declare src text; k text;
begin
  src:=pg_get_functiondef('wonder_private.prepare_included_registration()'::regprocedure);
  k:='new.challenges:=';
  if strpos(src,k)=0 then raise exception '지정 기수 등록 함수 확인 필요'; end if;
  execute replace(src,k,'new.wonder_included:=true; '||k);
end $patch$;

-- 과거 신청·출석 집계는 보존하고 실제 입장과 제출만 기간으로 제한한다.
create function wonder_private.can_open_included(reg uuid,student uuid,code text,rid uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select from wonder_private.included_registrations z
    join wonder_private.included_rounds b using(program_id,round_id)
    join wonder_private.program_access p on p.app_id=z.app_id and p.program_id=z.program_id
    where z.registration_id=reg and p.member_id=student and b.code=code
      and (rid is null or rid=z.round_id) and (now() at time zone 'Asia/Seoul')::date between p.opens_on and p.ends_on
  )
$$;
revoke all on function wonder_private.can_open_included(uuid,uuid,text,uuid) from public,anon,authenticated,service_role;

do $patch$
declare src text; k text;
begin
  src:=pg_get_functiondef('challenge_room_data.eligible(uuid,uuid)'::regprocedure);
  execute replace(src,'FUNCTION challenge_room_data.eligible(', 'FUNCTION wonder_private.registered(');
  k:='from public.applications a where a.member_id=m.id';
  if strpos(src,k)=0 then raise exception '챌린지 입장 함수 확인 필요'; end if;
  execute replace(src,k,k||' and (not a.wonder_included or wonder_private.can_open_included(a.id,m.id,r.challenge,r.id))');
  src:=pg_get_functiondef('public.is_challenge_participant(text)'::regprocedure);
  k:='from public.applications a where a.member_id=auth.uid()';
  if strpos(src,k)=0 then raise exception '챌린지 제출 함수 확인 필요'; end if;
  execute replace(src,k,k||' and (not a.wonder_included or wonder_private.can_open_included(a.id,a.member_id,p_challenge,null))');
  src:=pg_get_functiondef('wonder_private.register_included_challenges(uuid)'::regprocedure);
  if strpos(src,'challenge_room_data.eligible(')=0 then raise exception '사전 등록 확인 필요'; end if;
  execute replace(src,'challenge_room_data.eligible(','wonder_private.registered(');
  src:=pg_get_functiondef('wonder_private.challenge_link(uuid,uuid)'::regprocedure);
  k:='and challenge_room_data.eligible(student,r.id)';
  if strpos(src,k)=0 then raise exception '과제 자동 인정 확인 필요'; end if;
  execute replace(src,k,'and (challenge_room_data.eligible(student,r.id) or
    (wonder_private.registered(student,r.id) and exists(select from challenge_room_data.answers saved
      where saved.mission_id=m.id and saved.member_id=student)))');
end $patch$;
revoke all on function wonder_private.registered(uuid,uuid) from public,anon,authenticated,service_role;

-- 기존 강의 발급·중복 방지·회수 로직에서 과제 일정 대신 같은 반의 수강 기간을 참조한다.
do $patch$
declare src text; first_pos int; last_pos int;
begin
  src:=pg_get_functiondef('wonder_private.sync_advanced(uuid)'::regprocedure);
  first_pos:=strpos(src,' select a.id,a.member_id,g.id,');
  last_pos:=strpos(src,' on conflict(app_id)');
  if first_pos=0 or last_pos<=first_pos then raise exception '심화 수강 기간 확인 필요'; end if;
  src:=left(src,first_pos-1)||$new$
 select p.app_id,p.member_id,p.group_id,p.opens_on,p.ends_on,false
 from wonder_private.program_access p where (target is null or p.app_id=target)
   and p.opens_on<=p.ends_on and exists(select from wonder_private.advanced_days d where d.group_id=p.group_id)
$new$||substr(src,last_pos);
  first_pos:=strpos(src,'   select 1 from wonder_private.applications a join wonder_private.groups');
  last_pos:=strpos(src,' for pass in select');
  if first_pos=0 or last_pos<=first_pos then raise exception '심화 수강 회수 확인 필요'; end if;
  execute left(src,first_pos-1)||$new$
   select from wonder_private.program_access w where w.app_id=p.app_id and w.member_id=p.member_id
     and w.group_id=p.group_id and w.opens_on<=w.ends_on
     and exists(select from wonder_private.advanced_days d where d.group_id=w.group_id));
$new$||replace(substr(src,last_pos),'elsif today<=pass.ends_on then',
  'elsif today<=pass.ends_on or pass.enrollment_id is not null then');
end $patch$;
select wonder_private.sync_advanced();

-- 반 휴강일을 바꾼 경우 다음 자정까지 기다리지 않는다.
create function wonder_private.follow_break() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from wonder_private.advanced_days d where d.group_id=new.id) then
    perform wonder_private.sync_advanced();
  end if;
  return new;
end $$;
revoke all on function wonder_private.follow_break() from public,anon,authenticated,service_role;
create trigger wonder_program_break after update of break_start on wonder_private.groups
  for each row when(old.break_start is distinct from new.break_start) execute function wonder_private.follow_break();

-- 회원에게는 본인의 수강 상태만 전달한다. 일반 신청의 기간·결제 판정은 그대로 둔다.
create function wonder_private.my_program_access() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',z.registration_id,'start',w.opens_on,'end',w.ends_on,
    'active',coalesce((now() at time zone 'Asia/Seoul')::date between w.opens_on and w.ends_on,false))),'[]')
  from wonder_private.included_registrations z
  join public.applications a on a.id=z.registration_id and a.member_id=auth.uid() and a.wonder_included
  left join wonder_private.program_access w on w.app_id=z.app_id and w.member_id=a.member_id and w.program_id=z.program_id
$$;
create function public.my_program_access() returns jsonb language sql stable security invoker set search_path=''
as $$ select wonder_private.my_program_access() $$;

-- 명단에는 과제 본문이나 파일 주소를 보내지 않는다. 시작 전·종료 기수와 환불된 항목은 독촉에서 제외한다.
create function wonder_private.admin_challenge_progress() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.is_admin() is not true then raise exception '관리자 전용' using errcode='42501'; end if;
  return jsonb_build_object(
    'rounds',coalesce((select jsonb_agg(x) from (
      select r.challenge,r.round,coalesce(min(m.release_date),r.program_start) "start",
        greatest(max(m.release_date),min(m.release_date)+13) "end",bool_or(m.opens_at<=now()) opened
      from public.challenge_rounds r left join challenge_room_data.missions m on m.round_id=r.id
      group by r.id,r.challenge,r.round,r.program_start) x),'[]'),
    'answers',coalesce((select jsonb_agg(x) from (
      select a.member_id,r.challenge,r.round,count(*) n from challenge_room_data.answers a
      join challenge_room_data.missions m on m.id=a.mission_id join public.challenge_rounds r on r.id=m.round_id
      where a.created_at between m.opens_at and now() group by a.member_id,r.challenge,r.round) x),'[]'),
    'partial',coalesce((select jsonb_agg(a.id::text||'/'||(i->>'challenge')) from public.applications a
      cross join lateral jsonb_array_elements(case when jsonb_typeof(a.challenges)='array' then a.challenges else '[]' end) i
      where a.payment_status='partial_refunded' and challenge_room_data.start_item_valid(a,i->>'challenge')),'[]'),
    'blocked',coalesce((select jsonb_agg(a.id) from public.applications a where a.wonder_included and not exists(
      select from wonder_private.included_registrations z join wonder_private.program_access p on p.app_id=z.app_id
      where z.registration_id=a.id and p.member_id=a.member_id and p.opens_on<=p.ends_on)),'[]'),
    'passes',coalesce((select jsonb_agg(jsonb_build_object('member_id',p.member_id,'start',p.opens_on,'end',p.ends_on)
      order by p.ends_on) from wonder_private.program_access p where p.opens_on<=p.ends_on),'[]')
  );
end $$;
create function public.admin_challenge_progress() returns jsonb language sql stable security invoker set search_path=''
as $$ select wonder_private.admin_challenge_progress() $$;
revoke all on function wonder_private.my_program_access(),public.my_program_access(),
  wonder_private.admin_challenge_progress(),public.admin_challenge_progress() from public,anon,authenticated,service_role;
grant execute on function wonder_private.my_program_access(),public.my_program_access(),
  wonder_private.admin_challenge_progress(),public.admin_challenge_progress() to authenticated;
commit;
