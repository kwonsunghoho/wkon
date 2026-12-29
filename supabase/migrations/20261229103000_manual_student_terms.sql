-- 반 미연결 학생도 정규반과 같은 달력 기준으로 종료일을 계산하고, 입력한 개강일과 기간을 보존한다.
alter table academy_private.manual_student_ends
  add column starts_on date,
  add column term_months smallint,
  add constraint manual_student_terms_match check (
    (starts_on is null and term_months is null) or
    (starts_on is not null and term_months is not null and term_months in (6,12)
      and ends_on=(starts_on+make_interval(months=>term_months))::date-1)
  );

create or replace function public.admin_student_expiry(p_action text default 'list', p_expected jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  snapshot jsonb;
  total integer;
  changed integer;
  input_end date;
  input_start date;
  duration smallint;
begin
  if auth.uid() is null or public.is_admin() is not true or not exists(
    select from public.members where id=auth.uid() and role='admin' and archived_at is null
  ) then raise exception 'forbidden' using errcode='42501'; end if;
  if p_action in ('set_end','set_term','clear_end') then
    if p_action in ('set_end','set_term') then
      if coalesce(p_expected->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid_date'; end if;
      input_end := (p_expected->>'end')::date;
      if p_action='set_term' then
        if coalesce(p_expected->>'start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
           or coalesce(p_expected->>'months','') not in ('6','12') then raise exception 'invalid_term'; end if;
        input_start := (p_expected->>'start')::date;
        duration := (p_expected->>'months')::smallint;
        if input_end<>(input_start+make_interval(months=>duration))::date-1 then raise exception 'invalid_term'; end if;
      end if;
    end if;
    p_expected := p_expected->'rows';
  end if;
  if p_action in ('revoke','set_end','set_term','clear_end') then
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
      case when d.ends_on=s.valid_until then d.starts_on end as manual_start,
      case when d.ends_on=s.valid_until then d.term_months end as term_months,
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
    'start',s.manual_start,'months',s.term_months,'end',s.last_day,'courses',s.courses,'manual_at',s.manual_at,'restore',s.restore_until,
    'state',case when s.valid_until<today then 'ended' when s.last_day is null then 'unknown'
      when s.last_day<today then 'ended' when s.courses=0 then 'known'
      when s.upcoming and not s.current_course then 'upcoming' else 'active' end
  )),'{}'::jsonb) into snapshot from effective s;
  if p_action='list' then return snapshot; end if;
  if snapshot is distinct from p_expected then raise exception 'selection_changed'; end if;
  if p_action in ('set_end','set_term','clear_end') then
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
      insert into academy_private.manual_student_ends(member_id,roster_created_at,ends_on,updated_by,starts_on,term_months)
        select key::uuid,(value->>'created')::timestamptz,input_end,auth.uid(),input_start,duration from jsonb_each(snapshot)
      on conflict(member_id) do update set ends_on=excluded.ends_on,updated_by=excluded.updated_by,
        starts_on=excluded.starts_on,term_months=excluded.term_months,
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
