-- 운영자 계정과 전용 검증 모집의 기록만 어드민에서 삭제할 수 있다.
begin;
set local lock_timeout = '3s';

create function wonder_private.is_removable_test(a wonder_private.applications, g wonder_private.programs)
returns boolean language sql stable set search_path='' as $$
  select (
    exists (select 1 from public.members m where m.id=a.member_id and m.role='admin')
    or (
      g.slug ~ '^wonder-qa-[0-9a-f]{24}$'
      and g.policy->>'course'='standalone' and g.policy->>'share_preview'='false'
      and g.policy->>'email_enabled'='false'
    )
  )
  and (a.entry_pay='pending' or (a.entry_pay='confirmed' and g.policy->>'entry_fee'='0'))
  and a.tuition_pay='pending'
  and a.first_at is null and a.final_at is null and a.slot_id is null
  and a.class_id is null and a.enrollment_id is null and a.completed_at is null
  and a.refund_state is null
  and not exists(select 1 from wonder_private.class_history h where h.app_id=a.id)
  and not exists(select 1 from wonder_private.care c where c.app_id=a.id)
  -- 업로드 주소가 살아 있는 동안 파일 삭제가 먼저 실행되지 않게 한다.
  and not exists (
    select 1 from wonder_private.videos v where v.app_id=a.id and v.state='pending'
      and v.provider_id is not null and v.created_at>now()-interval '1 day'
  )
$$;

create function wonder_private.delete_test_application(gid uuid, aid uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  g wonder_private.programs;
  a wonder_private.applications;
begin
  if not coalesce(public.is_admin(),false) then
    raise exception '관리자 권한이 필요합니다.' using errcode='42501';
  end if;

  select * into g from wonder_private.programs where id=gid for update;
  select * into a from wonder_private.applications where id=aid and program_id=g.id for update;
  if not found then raise exception '이 모집에서 지원서를 찾을 수 없습니다. 목록을 새로고침해 주세요.'; end if;
  if wonder_private.is_removable_test(a,g) is not true then
    raise exception '지금은 삭제할 수 없는 지원서입니다. 목록을 새로고침해 주세요.';
  end if;

  -- 연결된 심사·공지·영상은 함께 삭제되고, 원본 파일은 기존 정리 작업으로 넘긴다.
  delete from wonder_private.applications where id=a.id;
  insert into wonder_private.events(program_id,actor,action,detail)
    values (g.id,u,'delete_test_application',jsonb_build_object('number',a.number));
  return '{"ok":true}';
end $$;

revoke all on function wonder_private.is_removable_test(wonder_private.applications,wonder_private.programs),
  wonder_private.delete_test_application(uuid,uuid) from public,anon,authenticated;
grant execute on function wonder_private.delete_test_application(uuid,uuid) to authenticated;

create or replace function public.wonder_api(p_action text,p jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select case when p_action='delete_test_application'
    then wonder_private.delete_test_application((p->>'program')::uuid,(p->>'app')::uuid)
    else wonder_private.dispatch(p_action,p)
  end
$$;

create or replace function wonder_private.roster(gid uuid) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.number nulls last),'[]') from (
    select a.id,a.number,a.version,a.draft->>'name' name,a.draft->>'payer' payer,a.draft->>'months' months,a.draft->>'availability' availability,
      case when coalesce(a.draft->>'started_year','') ~ '^\d{4}$' then
        extract(year from now() at time zone 'Asia/Seoul')::int - (a.draft->>'started_year')::int + 1 end prep_years,
      case when a.draft ? 'started_year' then greatest(0,wonder_private.airline_attempts(history.items))
        else jsonb_array_length(history.items) end attempts,a.entry_pay,a.tuition_pay,a.submitted_at,a.first_result,a.first_at,a.final_result,a.final_at,
      case when g.policy->>'min_years' is not null and coalesce(a.draft->>'started_year','') ~ '^\d{4}$' then
        (a.draft->>'started_year')::int>=1900 and
        extract(year from now() at time zone 'Asia/Seoul') - (a.draft->>'started_year')::int + 1 >= (g.policy->>'min_years')::int and
        wonder_private.airline_attempts(history.items)>=(g.policy->>'min_attempts')::int
      when coalesce(a.draft->>'months','') ~ '^\d{1,3}$' then (a.draft->>'months')::int>=(g.policy->>'min_months')::int and jsonb_array_length(history.items)>=(g.policy->>'min_attempts')::int else false end qualified,
      (select h->>'stage' from jsonb_array_elements(history.items) h where h->>'stage' is not null order by
        case when h->>'stage' ~ '최종.*합격' then 6 when h->>'stage' ~ '최종|임원' then 5 when h->>'stage' ~ '대면|실무|2차' then 4 when h->>'stage' ~ '영상|1차' then 3 when h->>'stage' ~ '서류' then 2 else 1 end desc limit 1) furthest,
      a.reply,a.reply_due,a.slot_id,a.class_id,a.interview_reply,a.attendance,a.enrollment_id,a.completed_at,a.refund_state,a.refund_amount,
      (select state from wonder_private.videos where id=a.video_id) video_state,
      (select count(*) from wonder_private.assignments where app_id=a.id) assigned,
      (select coalesce(jsonb_agg(m.name order by m.name),'[]') from wonder_private.assignments x join public.members m on m.id=x.member_id where x.app_id=a.id) reviewers,
      s.reviewed,s.score,s.disagreement,coalesce(wonder_private.is_removable_test(a,g),false) removable_test
    from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
    cross join lateral (select case when jsonb_typeof(a.draft->'history')='array' then a.draft->'history' else '[]'::jsonb end items) history
    cross join lateral (select count(*) filter(where v.done) reviewed,round(avg((select sum(value::numeric) from jsonb_each_text(v.marks))) filter(where v.done),1) score,
      count(distinct v.recommendation) filter(where v.done)>1 or coalesce(bool_or(v.flag),false) disagreement
      from wonder_private.reviews v join wonder_private.assignments x on x.app_id=v.app_id and x.member_id=v.member_id
      where v.app_id=a.id and v.version=a.version and v.stage='video') s where a.program_id=gid) r
$$;

commit;
