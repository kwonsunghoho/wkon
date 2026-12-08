begin;
set local lock_timeout = '3s';

-- 공동 심사를 쓰는 기수는 접수 완료된 지원서를 등록 심사위원 모두에게 배정한다.
create function wonder_private.assign_joint_video_review(target_program uuid,target_app uuid,target_member uuid)
returns integer language sql set search_path='' as $$
  with added as (
    insert into wonder_private.assignments(app_id,member_id)
    select a.id,r.member_id
    from wonder_private.programs g
    join wonder_private.applications a on a.program_id=g.id
    join wonder_private.reviewers r on r.program_id=g.id
    where g.id=target_program and g.policy->'joint_video_review'='true'::jsonb
      and a.version>0 and a.entry_pay='confirmed'
      and (target_app is null or a.id=target_app)
      and (target_member is null or r.member_id=target_member)
    order by a.id,r.member_id
    on conflict do nothing
    returning 1
  )
  select count(*)::integer from added
$$;

create function wonder_private.assign_joint_on_submission() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform wonder_private.assign_joint_video_review(new.program_id,new.id,null);
  return new;
end $$;

create function wonder_private.assign_joint_on_new_reviewer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform wonder_private.assign_joint_video_review(new.program_id,null,new.member_id);
  return new;
end $$;

create trigger wonder_joint_on_submission
after insert or update of version,entry_pay on wonder_private.applications
for each row when (new.version>0 and new.entry_pay='confirmed')
execute function wonder_private.assign_joint_on_submission();

create trigger wonder_joint_on_new_reviewer
after insert on wonder_private.reviewers for each row
execute function wonder_private.assign_joint_on_new_reviewer();

revoke all on function wonder_private.assign_joint_video_review(uuid,uuid,uuid),
  wonder_private.assign_joint_on_submission(),wonder_private.assign_joint_on_new_reviewer()
  from public,anon,authenticated;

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
      s.assigned,s.reviewers,s.reviewed,s.score,s.disagreement,
      s.video_total,s.video_reviews,
      s.assigned * coalesce((select sum((x->>'max')::int) from jsonb_array_elements(ver.policy->'rubric') x),0) video_maximum,
      coalesce(wonder_private.is_removable_test(a,g),false) removable_test
    from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
    left join wonder_private.versions ver on ver.app_id=a.id and ver.version=a.version
    cross join lateral (select case when jsonb_typeof(a.draft->'history')='array' then a.draft->'history' else '[]'::jsonb end items) history
    cross join lateral (
      select count(*) assigned,
        coalesce(jsonb_agg(m.name order by m.name,x.member_id),'[]') reviewers,
        count(*) filter(where v.done) reviewed,
        round(avg(score.mark) filter(where v.done),1) score,
        count(distinct v.recommendation) filter(where v.done)>1 or coalesce(bool_or(v.flag),false) disagreement,
        sum(score.mark) filter(where v.done) video_total,
        coalesce(jsonb_agg(jsonb_build_object('name',m.name,'score',case when v.done then score.mark end)
          order by m.name,x.member_id),'[]') video_reviews
      from wonder_private.assignments x
      join public.members m on m.id=x.member_id
      left join wonder_private.reviews v on v.app_id=x.app_id and v.member_id=x.member_id
        and v.version=a.version and v.stage='video'
      cross join lateral (select sum(value::numeric) mark from jsonb_each_text(v.marks)) score
      where x.app_id=a.id
    ) s where a.program_id=gid) r
$$;
commit;
