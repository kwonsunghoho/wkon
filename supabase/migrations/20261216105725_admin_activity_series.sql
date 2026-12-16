-- 운영 홈의 최근 90개 한국 날짜별 집계. 요청자는 날짜나 회원을 지정할 수 없다.
create function public.admin_activity_series()
returns table(day date, materials bigint, applications bigint, moderation bigint, signups bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare
  today_kst date := (statement_timestamp() at time zone 'Asia/Seoul')::date;
  since_kst timestamptz := (today_kst - 89)::timestamp at time zone 'Asia/Seoul';
begin
  if not public.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  with activity as (
    select d.created_at as ts, 1 as kind
    from public.lab_downloads d
    join public.members m on m.id = d.user_id and m.role = 'member'
    where d.created_at >= since_kst
    union all
    select a.submitted_at, 2 from wonder_private.applications a where a.submitted_at >= since_kst
    union all
    select c.created_at, 3 from monc_community.audit c
    where c.created_at >= since_kst and c.action like 'ops:%'
    union all
    select m.created_at, 4 from public.members m where m.created_at >= since_kst
  )
  select today_kst - n, count(*) filter (where a.kind = 1),
    count(*) filter (where a.kind = 2), count(*) filter (where a.kind = 3),
    count(*) filter (where a.kind = 4)
  from generate_series(0, 89) as dates(n)
  left join activity a on (a.ts at time zone 'Asia/Seoul')::date = today_kst - n
    and a.ts <= statement_timestamp()
  group by n order by n desc;
end;
$$;
revoke all on function public.admin_activity_series() from public, anon, authenticated;
grant execute on function public.admin_activity_series() to authenticated;
