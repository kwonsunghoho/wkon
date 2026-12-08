begin;
set local lock_timeout = '3s';

-- 최초 제출 시각으로 기수 안의 순서만 계산한다. 화면의 검색과 배정 필터는 이 순서를 매긴 뒤 적용한다.
create or replace function wonder_private.roster(gid uuid) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.submission_order nulls last,r.id),'[]') from (
    select a.id,a.number,a.version,
      case when a.version>0 then row_number() over (
        order by (a.version>0) desc,a.submitted_at nulls last,a.number nulls last,a.id
      ) end submission_order,a.draft->>'name' name,a.draft->>'payer' payer,a.draft->>'months' months,a.draft->>'availability' availability,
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
      s.video_total,s.video_reviews,s.video_extra,s.video_held,
      (s.assigned+s.video_extra) * coalesce(rubric.maximum,0) video_maximum,
      coalesce(wonder_private.is_removable_test(a,g),false) removable_test
    from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
    left join wonder_private.versions ver on ver.app_id=a.id and ver.version=a.version
    cross join lateral (select case when jsonb_typeof(a.draft->'history')='array' then a.draft->'history' else '[]'::jsonb end items) history
    cross join lateral (
      select array_agg(item->>'label') labels,sum((item->>'max')::int) maximum
      from jsonb_array_elements(ver.policy->'rubric') item
    ) rubric
    cross join lateral (
      select count(*) filter(where x.assigned) assigned,
        coalesce(jsonb_agg(coalesce(slot.display_name,m.name) order by coalesce(slot.display_name,m.name),x.member_id) filter(where x.assigned),'[]') reviewers,
        count(*) filter(where x.assigned and v.done) reviewed,
        round(avg(score.mark) filter(where x.assigned and v.done),1) score,
        count(distinct v.recommendation) filter(where x.assigned and v.done)>1
          or coalesce(bool_or(v.flag) filter(where x.assigned),false) disagreement,
        sum(score.mark) filter(where score.included) video_total,
        count(*) filter(where not x.assigned and score.included) video_extra,
        count(*) filter(where v.recommendation='hold' and score.included) video_held,
        coalesce(jsonb_agg(jsonb_build_object('name',coalesce(slot.display_name,m.name),'score',case when score.included then score.mark end,
          'extra',not x.assigned) order by not x.assigned,coalesce(slot.display_name,m.name),x.member_id) filter(where x.assigned or score.included),'[]') video_reviews
      from (
        select j.member_id,true assigned from wonder_private.assignments j where j.app_id=a.id
        union all
        select r.member_id,false assigned
        from wonder_private.reviews r join public.members reviewer on reviewer.id=r.member_id and reviewer.role='admin'
        where g.policy->'joint_video_review'='true'::jsonb
          and g.policy->'video_review_panel_only' is distinct from 'true'::jsonb
          and r.app_id=a.id and r.version=a.version and r.stage='video'
          and not exists(select 1 from wonder_private.assignments j where j.app_id=r.app_id and j.member_id=r.member_id)
      ) x
      join public.members m on m.id=x.member_id
      left join wonder_private.reviewers slot on slot.program_id=g.id and slot.member_id=x.member_id
      left join wonder_private.reviews v on v.app_id=a.id and v.member_id=x.member_id
        and v.version=a.version and v.stage='video'
      cross join lateral (
        select sum(value::numeric) mark,
          count(*)>0 and (v.done or (g.policy->'joint_video_review'='true'::jsonb
            and v.recommendation='hold' and v.marks ?& rubric.labels)) included
        from jsonb_each_text(v.marks)
      ) score
    ) s where a.program_id=gid) r
$$;

create or replace function wonder_private.review_totals(target uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid:=wonder_private.user_id();
  adm boolean:=public.is_admin();
begin
  if not wonder_private.can_see_video_totals(target,viewer) then
    raise exception '합산 점수를 조회할 권한이 없습니다.' using errcode='42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id,'number',r.number,'submission_order',r.submission_order,'name',r.name,'assigned',r.assigned,'reviewed',r.reviewed,
      'video_total',r.video_total,'video_maximum',r.video_maximum,'video_extra',r.video_extra,'video_held',r.video_held
    ) order by r.submission_order),'[]')
    from jsonb_to_recordset(wonder_private.roster(target)) as r(
      id uuid,number bigint,submission_order bigint,name text,version integer,entry_pay text,assigned integer,reviewed integer,
      video_total numeric,video_maximum bigint,video_extra integer,video_held integer
    )
    where r.version>0 and r.entry_pay='confirmed'
      and (adm or exists(
        select 1 from wonder_private.assignments a where a.app_id=r.id and a.member_id=viewer
      ))
  );
end $$;
commit;
