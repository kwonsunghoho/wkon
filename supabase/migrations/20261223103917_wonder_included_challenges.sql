-- 원더몬크 수강에 포함된 기수와 0원 신청을 연결한다. 일반 신청·결제의 일정 선택은 그대로 둔다.
begin;
set local lock_timeout='4s';

create table wonder_private.included_rounds (
  program_id uuid not null references wonder_private.programs on delete cascade,
  code text not null check(code in ('voice','expression')),
  round_id uuid not null references public.challenge_rounds,
  first_day date not null check(extract(isodow from first_day)=1),
  exclusive_round boolean not null default false,
  primary key(program_id,code),
  unique(program_id,round_id)
);
create table wonder_private.included_registrations (
  program_id uuid not null,
  round_id uuid not null,
  app_id uuid not null references wonder_private.applications on delete cascade,
  registration_id uuid not null unique references public.applications on delete cascade deferrable initially deferred,
  primary key(app_id,round_id),
  foreign key(program_id,round_id) references wonder_private.included_rounds(program_id,round_id) on delete cascade
);
alter table wonder_private.included_rounds enable row level security;
alter table wonder_private.included_registrations enable row level security;
create index included_by_round on wonder_private.included_rounds(round_id);
create index included_by_program on wonder_private.included_registrations(program_id,round_id);
revoke all on wonder_private.included_rounds,wonder_private.included_registrations from public,anon,authenticated,service_role;

-- 지정 기수는 서버가 발급한 등록 번호로만 조회한다. 일반 시작일 산정 뒤, 기존 중복·정원 검사 전에 확정한다.
create function wonder_private.prepare_included_registration()
returns trigger language plpgsql set search_path='' as $fn$
declare target record; pick jsonb;
begin
  select c.code,c.first_day,r.round,r.id into strict target
    from wonder_private.included_registrations z
    join wonder_private.included_rounds c on (c.program_id,c.round_id)=(z.program_id,z.round_id)
    join public.challenge_rounds r on r.id=c.round_id and r.challenge=c.code and r.program_start=c.first_day
    join wonder_private.applications a on a.id=z.app_id and a.program_id=z.program_id
    where z.registration_id=new.id and a.member_id=new.member_id;
  new.challenges:=jsonb_build_array(jsonb_build_object('challenge',target.code,'round',target.round,
    'name',case target.code when 'voice' then '보.신.각(보이스) - 목소리 챌린지' else '영.합.각(표현력) - 영상면접 표현력 챌린지' end,'price',0));
  pick:=jsonb_build_object('id',target.id,'round',target.round,'mode','monday','start',target.first_day,
    'end',target.first_day+13,'opened',0,'confirmed_at',now());
  new.challenge_starts:=jsonb_build_object(target.code,jsonb_build_object('options','[]'::jsonb,'booked',target.round,'selected',pick));
  return new;
end $fn$;
create trigger applications_class_registration before insert on public.applications for each row
  when(new.payment_status='free' and new.total_price=0 and new.paid is false and new.payment_id is null
    and new.memo='원더몬크 수강 포함' and new.challenges='[]'::jsonb)
  execute function wonder_private.prepare_included_registration();

create function wonder_private.register_included_challenges(student_app uuid)
returns void language plpgsql set search_path='' as $fn$
declare s record; c record; reg uuid;
begin
  select a.id,a.program_id,a.member_id,m.name,m.phone,g.course_id,e.starts_on,e.ends_on
    into s from wonder_private.applications a
    join wonder_private.groups g on g.id=a.class_id and g.program_id=a.program_id and g.kind='class'
    join academy_private.enrollments e on e.id=a.enrollment_id and e.member_id=a.member_id and e.course_id=g.course_id and e.status='active'
    join public.members m on m.id=a.member_id and m.agreed_at is not null
    where a.id=student_app and a.final_result='passed' and a.reply is distinct from 'declined'
      and a.completed_at is null and (now() at time zone 'Asia/Seoul')::date<=e.ends_on
    for update of a;
  if not found then return; end if;
  for c in select b.*,r.round,r.admission_capacity
    from wonder_private.included_rounds b join public.challenge_rounds r on r.id=b.round_id
    where b.program_id=s.program_id and r.challenge=b.code and r.program_start=b.first_day
      and exists(select 1 from wonder_private.mission_slots ms join academy_private.tasks t on t.id=ms.task_id
        join wonder_private.programs p on p.id=b.program_id
        cross join lateral wonder_private.challenge_plan(t.prompt,ms.planned_on,(p.policy->>'training_start')::date) cp
        where t.course_id=s.course_id and cp.code=b.code and cp.monday=b.first_day
          and ms.planned_on between s.starts_on and s.ends_on and t.due_at>now())
    order by b.round_id for update of b
  loop
    -- 이미 확정한 신청과 다른 경로로 받은 동일 기수의 권한을 덮어쓰지 않는다.
    if exists(select 1 from wonder_private.included_registrations z where z.app_id=s.id and z.round_id=c.round_id)
      or challenge_room_data.eligible(s.member_id,c.round_id) then continue; end if;
    if exists(select 1 from public.applications x where x.member_id=s.member_id
      and public.monc_app_live(x.refunded,x.payment_status)
      and x.challenges @> jsonb_build_array(jsonb_build_object('challenge',c.code,'round',c.round))) then continue; end if;
    reg:=gen_random_uuid();
    insert into wonder_private.included_registrations(program_id,round_id,app_id,registration_id)
      values(s.program_id,c.round_id,s.id,reg);
    if c.exclusive_round then
      update public.challenge_rounds r set admission_capacity=(
        select count(*)::int from wonder_private.included_registrations z where z.program_id=s.program_id and z.round_id=c.round_id
      ) where r.id=c.round_id and r.admission_capacity<(select count(*) from wonder_private.included_registrations z
         where z.program_id=s.program_id and z.round_id=c.round_id);
    end if;
    insert into public.applications(id,name,phone,member_id,challenges,total_price,payment_status,paid,memo)
      values(reg,s.name,s.phone,s.member_id,'[]',0,'free',false,'원더몬크 수강 포함');
    if not challenge_room_data.eligible(s.member_id,c.round_id) then raise exception '수강 포함 기수 확인 필요'; end if;
  end loop;
end $fn$;

create function wonder_private.follow_included_enrollment()
returns trigger language plpgsql set search_path='' as $fn$
begin
  if exists(select 1 from wonder_private.included_rounds b where b.program_id=new.program_id) then
    perform wonder_private.register_included_challenges(new.id);
  end if;
  return new;
end $fn$;
create trigger wonder_included_enrollment after insert or update of class_id,enrollment_id,final_result,reply on wonder_private.applications
  for each row when(new.class_id is not null and new.enrollment_id is not null and new.final_result='passed')
  execute function wonder_private.follow_included_enrollment();

-- 공통 자료 저장이 완료되어 개정 번호가 바뀔 때만 예약한다. 이미 예약한 기수는 절대 다시 만들지 않는다.
create function wonder_private.schedule_included_round()
returns trigger language plpgsql set search_path='' as $fn$
declare c record;
begin
  for c in select distinct b.round_id,b.first_day
    from wonder_private.included_rounds b join public.challenge_rounds r on r.id=b.round_id
    where b.exclusive_round and b.code=new.challenge and r.challenge=b.code and r.program_start=b.first_day
      and b.first_day>(clock_timestamp() at time zone 'Asia/Seoul')::date
      and not exists(select 1 from challenge_room_data.curriculum_schedules cs where cs.round_id=b.round_id)
  loop
    perform challenge_room_data.assign_curriculum(c.round_id,c.first_day,null,true);
  end loop;
  return new;
end $fn$;
create trigger wonder_schedule_included after update of revision on challenge_room_data.curricula
  for each row when(new.challenge='expression' and new.revision is distinct from old.revision)
  execute function wonder_private.schedule_included_round();
revoke all on function wonder_private.prepare_included_registration(),wonder_private.register_included_challenges(uuid),
  wonder_private.follow_included_enrollment(),wonder_private.schedule_included_round()
  from public,anon,authenticated,service_role;
commit;
