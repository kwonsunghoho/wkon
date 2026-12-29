-- 수강 기간과 재학생 혜택은 별개다. 화면에서 검토한 명단 전체가 그대로인 경우에만 해제한다.
create or replace function public.admin_student_expiry(p_action text default 'list', p_expected jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  snapshot jsonb;
  total integer;
  changed integer;
begin
  if auth.uid() is null or public.is_admin() is not true or not exists(
    select from public.members where id=auth.uid() and role='admin' and archived_at is null
  ) then raise exception 'forbidden' using errcode='42501'; end if;
  if p_action='revoke' then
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
      and s.status='approved' and s.valid_until>=today
      and (p_expected is null or p_expected ? m.id::text)
  ), periods as (
    select e.member_id,count(*) as courses,
      case when count(e.ends_on)=count(*) then max(e.ends_on) end as last_day,
      bool_or(e.starts_on>today) as upcoming,
      bool_or(e.starts_on<=today and e.ends_on>=today) as current_course
    from academy_private.enrollments e join eligible s on s.id=e.member_id
    where e.status in ('active','completed') group by e.member_id
  )
  select coalesce(jsonb_object_agg(s.id::text,jsonb_build_object(
    'phone',s.phone_norm,'until',s.valid_until,'linked',s.member_id,'created',s.created_at,
    'end',p.last_day,'courses',coalesce(p.courses,0),'state',
    case when p.last_day is null then 'unknown' when p.last_day<today then 'ended'
      when p.upcoming and not p.current_course then 'upcoming' else 'active' end
  )),'{}'::jsonb) into snapshot from eligible s left join periods p on p.member_id=s.id;
  if p_action='list' then return snapshot; end if;
  if snapshot is distinct from p_expected then raise exception 'selection_changed'; end if;
  update public.academy_students s set valid_until=null from jsonb_each(snapshot) x
    where s.phone_norm=x.value->>'phone' and s.status='approved' and s.valid_until>=today;
  get diagnostics changed = row_count;
  if changed<>total then raise exception 'selection_changed'; end if;
  return jsonb_build_object('changed',changed);
end; $$;
revoke all on function public.admin_student_expiry(text,jsonb) from public,anon,authenticated;
grant execute on function public.admin_student_expiry(text,jsonb) to authenticated;
