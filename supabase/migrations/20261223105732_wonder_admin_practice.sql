-- 정규 기수에 지원·결제·배정하지 않고 학생용 제출과 피드를 그대로 사용한다.
begin;
set local lock_timeout='3s';

do $seed$
declare pid uuid; cid uuid;
begin
  insert into wonder_private.programs(slug,name,phase,policy)
    values('wonder-qa-missions','관리자 미션 테스트','draft',jsonb_build_object(
      'weeks',6,'training_start',(now() at time zone 'Asia/Seoul')::date,
      'tuition',0,'entry_fee',0,'share_preview',false)) returning id into pid;
  insert into academy_private.courses(title) values('원더몬크 · 관리자 테스트반') returning id into cid;
  insert into wonder_private.groups(program_id,kind,name,capacity,course_id)
    values(pid,'class','관리자 테스트반',0,cid);
end $seed$;

-- 일반 수업 등록 경로로도 테스트반에 학생을 추가할 수 없다.
create function wonder_private.practice_enrollment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status<>'revoked' and exists(
    select 1 from wonder_private.groups g join wonder_private.programs p on p.id=g.program_id
    where g.course_id=new.course_id and p.slug='wonder-qa-missions'
  ) and not exists(select 1 from public.members where id=new.member_id and role='admin' for share) then
    raise exception '관리자 전용 테스트반입니다.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger wonder_practice_enrollment before insert or update of member_id,course_id,status
on academy_private.enrollments for each row execute function wonder_private.practice_enrollment();

create function wonder_private.leave_practice() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update academy_private.enrollments e set status='revoked'
    from wonder_private.groups g join wonder_private.programs p on p.id=g.program_id
    where p.slug='wonder-qa-missions' and g.course_id=e.course_id and e.member_id=new.id and e.status<>'revoked';
  return new;
end $$;
create trigger wonder_leave_practice after update of role on public.members
  for each row when (old.role='admin' and new.role is distinct from 'admin')
  execute function wonder_private.leave_practice();

create function wonder_private.enter_practice() returns uuid
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid(); person text; g wonder_private.groups; eid uuid; aid uuid;
  today date:=(now() at time zone 'Asia/Seoul')::date; first_day date;
  deadline timestamptz:=(today+time '23:59:59.999999') at time zone 'Asia/Seoul';
begin
  select left(coalesce(nullif(trim(name),''),'관리자'),80) into person from public.members
    where id=u and role='admin' and agreed_at is not null for share;
  if person is null then raise exception '관리자만 미션 테스트에 참여할 수 있습니다.' using errcode='42501'; end if;
  -- 한 반을 잠가 동시 입장과 새로고침 시에도 당일 과제를 한 번만 만든다.
  select gr.* into strict g from wonder_private.groups gr join wonder_private.programs p on p.id=gr.program_id
    where p.slug='wonder-qa-missions' and p.phase='draft' and gr.kind='class' for update of gr;
  select (policy->>'training_start')::date into first_day from wonder_private.programs where id=g.program_id;
  insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on)
    values(g.course_id,u,person,first_day,today+42)
    on conflict(course_id,member_id,starts_on) where member_id is not null
    do update set status='active',ends_on=excluded.ends_on,display_name=excluded.display_name
    returning id into eid;
  insert into wonder_private.applications(program_id,member_id,class_id,enrollment_id,draft)
    values(g.program_id,u,g.id,eid,jsonb_build_object('name',person))
    on conflict(program_id,member_id) do nothing;
  select id into strict aid from wonder_private.applications
    where program_id=g.program_id and member_id=u and class_id=g.id and enrollment_id=eid;
  -- 챌린지 참여·자동 인정은 실제 기수에만 적용하고 여기서는 같은 형식의 직접 제출을 검증한다.
  insert into academy_private.tasks(course_id,title,prompt,kind,due_at)
    select g.course_id,x.title,x.prompt,x.kind,deadline from (values
      ('1분 자기소개 (가로모드)','가로 화면으로 1분 자기소개를 촬영해 제출해 주세요.','video'),
      ('전신 답변 영상','전신이 보이도록 직접 촬영한 답변 영상을 올려 주세요.','video'),
      ('보신각 · 음성 제출','테스트용 녹음이나 음성 파일을 제출해 보세요. 실제 챌린지에는 기록되지 않아요.','audio'),
      ('영합각 · 글 제출','테스트용 답변을 작성해 보세요. 실제 챌린지에는 기록되지 않아요.','text')
    ) x(title,prompt,kind) where not exists(select 1 from academy_private.tasks t
      where t.course_id=g.course_id and t.due_at=deadline and t.title=x.title);
  return aid;
end $$;
revoke all on function wonder_private.practice_enrollment(),wonder_private.leave_practice(),
  wonder_private.enter_practice() from public,anon,authenticated,service_role;
grant execute on function wonder_private.enter_practice() to authenticated;
create function public.wonder_admin_practice() returns uuid language sql security invoker set search_path=''
  as $$ select wonder_private.enter_practice() $$;
revoke all on function public.wonder_admin_practice() from public,anon,authenticated,service_role;
grant execute on function public.wonder_admin_practice() to authenticated;

-- 테스트 입장 기록이 내 지원서·모집 기수·운영 반 선택에 섞이지 않게 한다.
do $hide$
declare f text:=pg_get_functiondef('wonder_private.dispatch(text,jsonb)'::regprocedure);
  block_text text; marker text:='if p_action=''home'' then return jsonb_build_object';
begin
  block_text:=split_part(split_part(f,marker,2),'end if;',1);
  if cardinality(string_to_array(block_text,'wonder_private.programs g'))<>4 then
    raise exception '원더몬크 기수 목록 확인 필요';
  end if;
  execute replace(f,marker||block_text,marker||replace(block_text,'wonder_private.programs g',
    '(select * from wonder_private.programs where slug<>''wonder-qa-missions'') g'));
end $hide$;

-- 테스트 주간 미션은 본인만 제출하고 홍보 동의·환급·올케어 처리는 막는다.
alter function wonder_private.training(text,jsonb,uuid) rename to training_with_schedule;
revoke all on function wonder_private.training_with_schedule(text,jsonb,uuid) from public,anon,authenticated,service_role;
create function wonder_private.training(act text,p jsonb,u uuid) returns jsonb
language plpgsql set search_path='' as $$
declare owner_id uuid;
begin
  select a.member_id into owner_id from wonder_private.applications a join wonder_private.programs pg on pg.id=a.program_id
    where a.id=(p->>'app')::uuid and pg.slug='wonder-qa-missions';
  if not found then return wonder_private.training_with_schedule(act,p,u); end if;
  if u is distinct from owner_id or public.is_admin() is not true or act not in ('training','report') then
    raise exception '본인의 관리자 테스트 미션만 이용할 수 있습니다.' using errcode='42501';
  end if;
  return wonder_private.training_with_schedule(act,p||'{"consent":false}'::jsonb,u)
    ||jsonb_build_object('practice',true,'admin',false,'can_teach',false);
end $$;
revoke all on function wonder_private.training(text,jsonb,uuid) from public,anon,authenticated,service_role;
commit;
