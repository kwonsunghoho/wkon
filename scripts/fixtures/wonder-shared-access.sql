-- 기존 정규반·무료 신청과의 결합을 검증하는 격리 DB 전용 픽스처.
begin;
-- 기존 재학생 번호 승인과 원더몬크 기간 권한을 함께 판정한다. 기존 명단과 이용 기간은 덮어쓰지 않는다.
create function wonder_private.care_until() returns date language sql stable security definer set search_path='' as $$
  select max(c.ends_on) from wonder_private.care c join wonder_private.applications a on a.id=c.app_id
  join public.members m on m.id=a.member_id where m.id=auth.uid() and m.verified_at is not null and (now() at time zone 'Asia/Seoul')::date between c.starts_on and c.ends_on
$$;
create or replace function public.monc_is_student() returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.members m join public.academy_students s on s.phone_norm=public.monc_norm_phone(m.phone)
    where m.id=auth.uid() and m.verified_at is not null and s.status='approved' and s.valid_until>=current_date) or wonder_private.care_until() is not null
$$;
create or replace function public.my_student_status() returns jsonb language sql stable security definer set search_path='' as $$
  with m as (select * from public.members where id=auth.uid()), care as (select wonder_private.care_until() until_on)
  select jsonb_build_object('student',coalesce((s.status='approved' and s.valid_until>=current_date),false) or c.until_on is not null,
    'status',case when c.until_on is not null then 'approved' when s.status='approved' and (s.valid_until is null or s.valid_until<current_date) then 'expired' else s.status end,
    'until',case when c.until_on is null then s.valid_until else greatest(c.until_on,case when s.status='approved' then s.valid_until end) end,
    'verified',coalesce(m.verified_at is not null,false))
  from care c left join m on true left join public.academy_students s on m.verified_at is not null and s.phone_norm=public.monc_norm_phone(m.phone)
$$;
create function wonder_private.sync_services(a wonder_private.applications,g wonder_private.programs) returns void language plpgsql set search_path='' as $$
declare c wonder_private.care; k text; v jsonb; end_day date;
begin
  select * into strict c from wonder_private.care where app_id=a.id;
  for k,v in select key,value from jsonb_each(coalesce(g.policy->'care_services','{}')) loop
    end_day:=wonder_private.service_end(g.policy,c,k);
    if v->>'course' is null or end_day is null then continue; end if;
    insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on,legacy_id)
      values((v->>'course')::uuid,a.member_id,a.draft->>'name',c.starts_on,end_day,'wonder-service:'||a.id||':'||k)
      on conflict(course_id,member_id,starts_on) where member_id is not null do update set ends_on=case when academy_private.enrollments.ends_on is null then null else greatest(academy_private.enrollments.ends_on,excluded.ends_on) end
      where academy_private.enrollments.status='active';
    if not found then raise exception '같은 시작일의 종료된 수강 기록을 확인해 주세요.'; end if;
  end loop;
end $$;
create function wonder_private.apply_care(act text,p jsonb,a wonder_private.applications,g wonder_private.programs) returns boolean language plpgsql set search_path='' as $$
declare start_day date; end_day date; course uuid; eid uuid;
begin
  if act='care' then
    if a.completed_at is null then raise exception '완주 승인 후 이용 권한을 부여해 주세요.'; end if;
    if exists(select 1 from wonder_private.care where app_id=a.id) then return false; end if;
    course:=(g.policy->>'care_course')::uuid; start_day:=(p->>'start')::date;
    end_day:=coalesce((p->>'end')::date,(start_day+make_interval(months=>(g.policy->>'care_months')::int))::date-1);
    if course is null or start_day is null or end_day<start_day then raise exception '기존 올케어 수업과 이용 기간을 지정해 주세요.'; end if;
    select id into eid from academy_private.enrollments where course_id=course and member_id=a.member_id and starts_on=start_day and status='active';
    if eid is null then insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on,legacy_id)
      values(course,a.member_id,a.draft->>'name',start_day,end_day,'wonder-care:'||a.id) returning id into eid;
    else update academy_private.enrollments set ends_on=case when ends_on is null then null else greatest(ends_on,end_day) end where id=eid; end if;
    insert into wonder_private.care values(a.id,start_day,end_day,eid);
    perform wonder_private.sync_services(a,g);
  elsif act='care_extend' then
    end_day:=(p->>'end')::date;
    select ends_on,course_enrollment into start_day,eid from wonder_private.care where app_id=a.id for update;
    if start_day is null or end_day is null or end_day<start_day then raise exception '현재 종료일 이후 날짜를 지정해 주세요.'; end if;
    if end_day=start_day then return false; end if;
    update wonder_private.care set ends_on=end_day where app_id=a.id;
    update academy_private.enrollments set ends_on=greatest(ends_on,end_day) where id=eid and ends_on is not null;
    perform wonder_private.sync_services(a,g);
  else raise exception '올케어 처리 항목을 확인해 주세요.'; end if;
  return true;
end $$;
-- 기존 재학생 및 일반 결제는 기존 상품 정책을 따른다. 기수가 제한한 무료 신청만 서버에서 확인한다.
create function wonder_private.check_free_benefit() returns trigger language plpgsql security definer set search_path='' as $$
declare k text; today date:=(now() at time zone 'Asia/Seoul')::date;
begin
  if new.payment_status is distinct from 'free' or auth.uid() is null or new.member_id is distinct from auth.uid() then return new; end if;
  if new.lecture_id is not null then k:='lecture';
  elsif exists(select 1 from jsonb_array_elements(case when jsonb_typeof(new.challenges)='array' then new.challenges else '[]'::jsonb end) item where item ? 'challenge' and item ? 'round') then k:='challenge';
  else return new; end if;
  if wonder_private.care_until() is null or exists(select 1 from public.members m join public.academy_students s on s.phone_norm=public.monc_norm_phone(m.phone)
    where m.id=auth.uid() and m.verified_at is not null and s.status='approved' and s.valid_until>=current_date) then return new; end if;
  if not exists(select 1 from wonder_private.care c join wonder_private.applications a on a.id=c.app_id join wonder_private.programs g on g.id=a.program_id
    where a.member_id=auth.uid() and today between c.starts_on and wonder_private.service_end(g.policy,c,k)) then raise exception '이 서비스의 올케어 이용 기간을 확인해 주세요.'; end if;
  return new;
end $$;
create trigger wonder_service_check before insert on public.applications for each row execute function wonder_private.check_free_benefit();
revoke all on function wonder_private.care_until(),wonder_private.sync_services(wonder_private.applications,wonder_private.programs),wonder_private.apply_care(text,jsonb,wonder_private.applications,wonder_private.programs),wonder_private.check_free_benefit() from public,anon,authenticated,service_role;
commit;
