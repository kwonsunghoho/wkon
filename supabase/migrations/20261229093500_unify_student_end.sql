-- 재학생 판정은 한국 날짜 기준이다. 종료일 다음 날부터 기존 무료 신청·자료·재신청 경로도 함께 만료된다.
alter function public.monc_is_student() set timezone to 'Asia/Seoul';
alter function public.my_student_status() set timezone to 'Asia/Seoul';
alter function public.request_student_status() set timezone to 'Asia/Seoul';
alter function academy_private.current_students() set timezone to 'Asia/Seoul';
alter function public.oc_course_access(uuid,text,boolean) set timezone to 'Asia/Seoul';

-- 날짜를 모르는 기존 회원의 임시 기한은 직접 입력 전까지 유지한다.
-- 전환 당시 기한은 잘못 입력한 날짜를 초기화할 때만 복원한다.
create table academy_private.student_end_origin (
  member_id uuid primary key references public.members(id) on delete cascade,
  roster_created_at timestamptz not null,
  previous_until date not null,
  course_end date
);
alter table academy_private.student_end_origin enable row level security;
revoke all on table academy_private.student_end_origin from public,anon,authenticated;

create function academy_private.last_student_day(person uuid)
returns date language sql stable security definer set search_path='' as $$
  select case when count(*)=count(ends_on) then max(ends_on) end
  from academy_private.enrollments
  where member_id=person and status in ('active','completed')
$$;
revoke all on function academy_private.last_student_day(uuid) from public,anon,authenticated;

-- 승인된 재학생만 동기화한다. 명부를 새로 만들거나 관리자가 명시적으로 해제한 자격을 되살리지 않는다.
create function academy_private.sync_student_day(person uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  contact text;
  last_day date;
begin
  select public.monc_norm_phone(m.phone) into contact from public.members m
    where m.id=person and m.archived_at is null and m.verified_at is not null;
  if contact is null then return; end if;
  perform 1 from public.academy_students s
    where s.phone_norm=contact and (s.member_id is null or s.member_id=person)
      and s.status='approved' and s.valid_until is not null for update;
  if not found then return; end if;
  if exists(select from public.members m where m.id<>person and m.archived_at is null
      and m.verified_at is not null and public.monc_norm_phone(m.phone)=contact) then return; end if;
  last_day:=academy_private.last_student_day(person);
  if last_day is not null then
    update public.academy_students s set valid_until=last_day
      where s.phone_norm=contact and s.valid_until is distinct from last_day;
  end if;
end; $$;
revoke all on function academy_private.sync_student_day(uuid) from public,anon,authenticated;

create function academy_private.follow_student_day()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    perform academy_private.sync_student_day(old.member_id);
  else
    if tg_op='UPDATE' and old.member_id is distinct from new.member_id then
      perform academy_private.sync_student_day(old.member_id);
    end if;
    perform academy_private.sync_student_day(new.member_id);
  end if;
  return null;
end; $$;
revoke all on function academy_private.follow_student_day() from public,anon,authenticated;
create trigger sync_student_day after insert or delete or update of ends_on,status,member_id
  on academy_private.enrollments for each row execute function academy_private.follow_student_day();

-- 반 배정 후 재학생 승인을 하거나 일괄 등록해도 연결된 마지막 수강일을 우선한다.
create function academy_private.align_student_day()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  owners uuid[];
  last_day date;
begin
  if new.status<>'approved' or new.valid_until is null then return new; end if;
  select array_agg(m.id) into owners from public.members m
    where m.archived_at is null and m.verified_at is not null and public.monc_norm_phone(m.phone)=new.phone_norm;
  if cardinality(owners)=1 and (new.member_id is null or new.member_id=owners[1]) then
    last_day:=academy_private.last_student_day(owners[1]);
    if last_day is not null then new.valid_until:=last_day; end if;
  end if;
  return new;
end; $$;
revoke all on function academy_private.align_student_day() from public,anon,authenticated;
create trigger align_student_day before insert or update of valid_until,status,member_id,phone_norm
  on public.academy_students for each row execute function academy_private.align_student_day();

with verified as (
  select id,public.monc_norm_phone(phone) as phone,
    count(*) over(partition by public.monc_norm_phone(phone)) as owners
  from public.members where verified_at is not null and archived_at is null
)
insert into academy_private.student_end_origin(member_id,roster_created_at,previous_until,course_end)
select m.id,s.created_at,s.valid_until,academy_private.last_student_day(m.id)
from verified m join public.academy_students s on m.phone=s.phone_norm
where m.owners=1 and (s.member_id is null or s.member_id=m.id)
  and s.status='approved' and s.valid_until>=(now() at time zone 'Asia/Seoul')::date;

update public.academy_students s set valid_until=o.course_end
from academy_private.student_end_origin o join public.members m on m.id=o.member_id
where public.monc_norm_phone(m.phone)=s.phone_norm and s.created_at=o.roster_created_at
  and s.status='approved' and s.valid_until=o.previous_until
  and o.course_end is not null and o.course_end<>s.valid_until;

create or replace function public.admin_student_expiry(p_action text default 'list', p_expected jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  snapshot jsonb;
  total integer;
  changed integer;
  input_end date;
begin
  if auth.uid() is null or public.is_admin() is not true or not exists(
    select from public.members where id=auth.uid() and role='admin' and archived_at is null
  ) then raise exception 'forbidden' using errcode='42501'; end if;
  if p_action in ('set_end','clear_end') then
    if p_action='set_end' then
      if coalesce(p_expected->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid_date'; end if;
      input_end := (p_expected->>'end')::date;
    end if;
    p_expected := p_expected->'rows';
  end if;
  if p_action in ('revoke','set_end','clear_end') then
    if jsonb_typeof(p_expected) is distinct from 'object' then raise exception 'invalid_selection'; end if;
    select count(*) into total from jsonb_object_keys(p_expected);
    if total=0 then raise exception 'invalid_selection'; end if;
    -- 잠금 순서를 고정해 같은 대상을 동시에 처리할 때 두 번 해제되지 않도록 한다.
    perform m.id from public.members m where p_expected ? m.id::text order by m.id for update;
    perform s.phone_norm from public.academy_students s
      where s.phone_norm in (select value->>'phone' from jsonb_each(p_expected))
      order by s.phone_norm for update;
    perform e.id from academy_private.enrollments e where p_expected ? e.member_id::text order by e.id for update;
  elsif p_action is distinct from 'list' or p_expected is not null then raise exception 'invalid_action';
  end if;

  with verified as (
    select id,public.monc_norm_phone(phone) as phone,
      count(*) over(partition by public.monc_norm_phone(phone)) as owners
    from public.members where archived_at is null and verified_at is not null
  ), eligible as (
    select m.id,s.phone_norm,s.valid_until,s.member_id,s.created_at
    from verified m join public.academy_students s on s.phone_norm=m.phone
    where m.owners=1 and (s.member_id is null or s.member_id=m.id)
      and s.status='approved' and s.valid_until is not null
      and (p_expected is null or p_expected ? m.id::text)
  ), periods as (
    select e.member_id,count(*) as courses,
      case when count(e.ends_on)=count(*) then max(e.ends_on) end as last_day,
      bool_or(e.starts_on>today) as upcoming,
      bool_or(e.starts_on<=today and e.ends_on>=today) as current_course
    from academy_private.enrollments e join eligible s on s.id=e.member_id
    where e.status in ('active','completed') group by e.member_id
  ), effective as (
    select s.*,coalesce(p.courses,0) courses,p.upcoming,p.current_course,d.updated_at as manual_at,
      case when p.member_id is not null then p.last_day
           when d.member_id is not null or o.member_id is null or o.course_end is not null
             or o.previous_until<>s.valid_until then s.valid_until end as last_day,
      case when p.member_id is null and o.course_end is null and d.member_id is not null
        then o.previous_until end as restore_until
    from eligible s left join periods p on p.member_id=s.id
    left join academy_private.manual_student_ends d
      on p.member_id is null and d.member_id=s.id and d.roster_created_at=s.created_at
    left join academy_private.student_end_origin o on o.member_id=s.id and o.roster_created_at=s.created_at
  )
  select coalesce(jsonb_object_agg(s.id::text,jsonb_build_object(
    'phone',s.phone_norm,'until',s.valid_until,'linked',s.member_id,'created',s.created_at,
    'end',s.last_day,'courses',s.courses,'manual_at',s.manual_at,'restore',s.restore_until,
    'state',case when s.valid_until<today then 'ended' when s.last_day is null then 'unknown'
      when s.last_day<today then 'ended' when s.courses=0 then 'known'
      when s.upcoming and not s.current_course then 'upcoming' else 'active' end
  )),'{}'::jsonb) into snapshot from effective s;
  if p_action='list' then return snapshot; end if;
  if snapshot is distinct from p_expected then raise exception 'selection_changed'; end if;
  if p_action in ('set_end','clear_end') then
    -- 단일 수정·초기화는 직접 입력한 날짜만, 여러 명 입력은 빈 날짜에만 허용한다.
    if exists (select from jsonb_each(snapshot) where (value->>'courses')::int<>0
               or (total>1 and value->>'end' is not null)) then raise exception 'date_protected'; end if;
    if p_action='clear_end' then
      if total<>1 then raise exception 'invalid_selection'; end if;
      select (value->>'restore')::date into input_end from jsonb_each(snapshot);
      if input_end is null then raise exception 'date_protected'; end if;
      delete from academy_private.manual_student_ends d using jsonb_each(snapshot) x
        where d.member_id=x.key::uuid and d.updated_at=(x.value->>'manual_at')::timestamptz;
    else
      insert into academy_private.manual_student_ends(member_id,roster_created_at,ends_on,updated_by)
        select key::uuid,(value->>'created')::timestamptz,input_end,auth.uid() from jsonb_each(snapshot)
      on conflict(member_id) do update set ends_on=excluded.ends_on,updated_by=excluded.updated_by,
        updated_at=clock_timestamp(),roster_created_at=excluded.roster_created_at;
    end if;
    get diagnostics changed = row_count;
    if changed<>total then raise exception 'selection_changed'; end if;
    -- 입력과 동시에 재학생 기한을 변경한다. 도중에 실패하면 선택한 전체가 원복된다.
    update public.academy_students s set valid_until=input_end from jsonb_each(snapshot) x
      where s.phone_norm=x.value->>'phone' and s.created_at=(x.value->>'created')::timestamptz
        and s.status='approved' and s.valid_until=(x.value->>'until')::date;
    get diagnostics changed = row_count;
    if changed<>total then raise exception 'selection_changed'; end if;
    return jsonb_build_object('changed',changed);
  end if;
  if p_action is distinct from 'revoke' then raise exception 'invalid_action'; end if;
  update public.academy_students s set valid_until=null from jsonb_each(snapshot) x
    where s.phone_norm=x.value->>'phone' and s.status='approved' and s.valid_until>=today;
  get diagnostics changed = row_count;
  if changed<>total then raise exception 'selection_changed'; end if;
  return jsonb_build_object('changed',changed);
end; $$;
revoke all on function public.admin_student_expiry(text,jsonb) from public,anon,authenticated;
grant execute on function public.admin_student_expiry(text,jsonb) to authenticated;
