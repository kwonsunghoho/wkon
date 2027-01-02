-- 몬스터디의 개강 최소 인원과 스터디룸 최소 인원은 같다.
create function monc_community.monstudy_minimum() returns integer
language sql immutable security invoker set search_path='' as $$ select 6 $$;
revoke all on function monc_community.monstudy_minimum() from public,anon,authenticated;

-- 일반 스터디는 기존 조건을 유지한다. 인원 미달 시 방을 삭제하지 않고 입장만 차단한다.
create function monc_community.monstudy_room_enabled(target uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select not exists (
   select from monc_community.monthly_rounds m
   where m.study_id=target and (m.decision='cancelled'
      or monc_community.study_seats(target)<monc_community.monstudy_minimum())
 );
$$;
revoke all on function monc_community.monstudy_room_enabled(uuid) from public,anon,authenticated;

-- 운영자는 인원에서 제외한다. 신청 경로는 모집글을 잠그고 참여자를 추가한다.
drop trigger if exists open_monstudy_room_on_manual_close on monc_community.monthly_rounds;
drop function if exists monc_community.open_monstudy_room_on_manual_close();

create or replace function monc_community.open_monstudy_room_at_six()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if exists (
    select from monc_community.monthly_rounds m
    join monc_community.studies s on s.id=m.study_id
    where m.study_id=new.study_id and m.decision is null and s.status='open'
  ) and monc_community.study_seats(new.study_id)>=monc_community.monstudy_minimum() then
    insert into monc_community.study_rooms(study_id) values(new.study_id)
      on conflict(study_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function monc_community.open_monstudy_room_at_six() from public,anon,authenticated;
create trigger open_monstudy_room_at_six
after insert on monc_community.study_members
for each row when (new.role='member')
execute function monc_community.open_monstudy_room_at_six();

-- 모집 중이던 기수도 연결하되 기존 방과 게시물은 그대로 둔다.
insert into monc_community.study_rooms(study_id)
select m.study_id from monc_community.monthly_rounds m
join monc_community.studies s on s.id=m.study_id
where s.status='open' and m.decision is null and monc_community.study_seats(m.study_id)>=monc_community.monstudy_minimum()
on conflict(study_id) do nothing;

-- 신청, 취소, 첫 수업 24시간 전 판정의 잠금 순서와 신청 기록을 유지한다.
CREATE OR REPLACE FUNCTION monc_community.finalize_monthly(p_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r record; headcount int; minimum constant int:=monc_community.monstudy_minimum(); outcome text; member_id uuid;
begin
  for r in select m.study_id, s.owner_id,s.title,m.starts_at from monc_community.monthly_rounds m
    join monc_community.studies s on s.id=m.study_id
    where m.decision is null and m.closes_at<=p_at and s.status='open'
    order by m.closes_at,m.study_id for update of s
  loop
    headcount:=monc_community.study_seats(r.study_id);
    outcome:=case when headcount>=minimum then 'confirmed' else 'cancelled' end;
    update monc_community.monthly_rounds set decision=outcome,final_count=headcount
      where study_id=r.study_id and decision is null and closes_at<=p_at;
    if not found then continue;end if;
    update monc_community.studies set status=case when headcount>=minimum then 'closed' else 'ended' end,
      updated_at=now() where id=r.study_id;
    -- 모집 중 이미 열린 방은 기존 마감 트리거가 그대로 유지한다.
    insert into monc_community.audit(actor_id,action,target_id,details)
      values(r.owner_id,case when headcount>=minimum then 'study-close' else 'monthly-cancelled' end,
             r.study_id,jsonb_build_object('monthly',true,'count',headcount));
    if headcount>=minimum and not exists(select from monc_community.study_rooms where study_id=r.study_id) then
      raise exception '스터디룸 자동 개설 트리거를 확인하세요';
    end if;
    if headcount<minimum then
      update monc_community.applications set status='closed',updated_at=now()
        where study_id=r.study_id and status='accepted';
    end if;
    for member_id in select user_id from monc_community.study_members where study_id=r.study_id loop
      perform monc_community.notify(member_id,'study',r.title||
        case when headcount>=minimum then ' 개강 확정 · 스터디룸에서 수업 안내를 확인하세요.'
             else ' 폐강 · 신청자가 '||minimum||'명 미만입니다.' end,r.study_id);
    end loop;
  end loop;
end $function$
;
revoke all on function monc_community.finalize_monthly(timestamptz) from public,anon,authenticated;

-- 기존 회원·관리자 권한 검사는 보존하고 방 입장, 과제, 자료 링크에 같은 기준을 추가한다.
do $patch$
declare v record; fn regprocedure; src text;
begin
 for v in select * from (values
 ('public.study_room_entries(uuid[])','where r.study_id=any(p_ids)','where r.study_id=any(p_ids) and monc_community.monstudy_room_enabled(r.study_id)'),
 ('monc_community.room_access(uuid,uuid,boolean)','perform monc_community.actor(actor);',$guard$perform monc_community.actor(actor);
  if not monc_community.monstudy_room_enabled(room) then
    raise exception 'study:forbidden' using errcode='42501';
  end if;$guard$),
 ('monc_community.room_unrecruited(uuid)','select not exists(select 1 from monc_community.study_members','select not exists(select from monc_community.monthly_rounds where study_id=room) and not exists(select 1 from monc_community.study_members'),
 ('public.my_study_today()','s.id=sm.study_id and s.status','s.id=sm.study_id and monc_community.monstudy_room_enabled(s.id) and s.status'),
 ('public.my_study_feedback()','where a.user_id = (select monc_community.actor(auth.uid()))','where monc_community.monstudy_room_enabled(s.id) and a.user_id = (select monc_community.actor(auth.uid()))'),
 ('monc_community.deck_file(text,boolean)','where s.id=r and s.monstudy_kind','where s.id=r and monc_community.monstudy_room_enabled(s.id) and s.monstudy_kind'),
 ('public.monstudy_weekly(uuid,text,jsonb)','r.study_id=n.room_id and s.status','r.study_id=n.room_id and monc_community.monstudy_room_enabled(s.id) and s.status'),
 ('public.monstudy_weekly(uuid,text,jsonb)','sm.study_id=d.room and s.status','sm.study_id=d.room and monc_community.monstudy_room_enabled(s.id) and s.status'),
 ('public.monstudy_weekly(uuid,text,jsonb)','where study_id=d.room and user_id=u)','where study_id=d.room and user_id=u and monc_community.monstudy_room_enabled(d.room))')
 ) as patches(signature,needle,replacement)
 loop
   fn:=v.signature::regprocedure;
   src:=pg_get_functiondef(fn);
   if array_length(string_to_array(src,v.needle),1) is distinct from 2 then
     raise exception '몬스터디 입장 조건 적용 전 함수 확인 필요 %',fn;
   end if;
   execute replace(src,v.needle,v.replacement);
 end loop;
end
$patch$;
