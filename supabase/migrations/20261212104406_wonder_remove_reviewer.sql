begin;
set local lock_timeout = '3s';

-- 배정 해제 이력은 기수에만 적용하고 이미 작성한 평가는 보관한다.
create table wonder_private.removed_reviewers (
  program_id uuid not null references wonder_private.programs on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  display_name text,
  primary key(program_id,member_id)
);
alter table wonder_private.removed_reviewers enable row level security;
revoke all on wonder_private.removed_reviewers from public,anon,authenticated;

create function wonder_private.remove_reviewer(target_program uuid,target_member uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid:=wonder_private.user_id();
  reviewer_name text;
begin
  if not public.is_admin() then raise exception '관리자만 심사위원을 배정 해제할 수 있습니다.' using errcode='42501'; end if;
  perform 1 from wonder_private.programs where id=target_program for update;
  select j.display_name into reviewer_name from wonder_private.reviewers j
    where j.program_id=target_program and j.member_id=target_member;
  if not found then return jsonb_build_object('removed',false); end if;
  perform a.id from wonder_private.applications a where a.program_id=target_program order by a.id for update;
  insert into wonder_private.removed_reviewers(program_id,member_id,display_name)
    values(target_program,target_member,reviewer_name);
  delete from wonder_private.assignments x using wonder_private.applications a
    where a.program_id=target_program and x.app_id=a.id and x.member_id=target_member;
  delete from wonder_private.reviewers j where j.program_id=target_program and j.member_id=target_member;
  insert into wonder_private.events(program_id,actor,action,detail)
    values(target_program,actor_id,'reviewer_remove',jsonb_build_object('member',target_member));
  return jsonb_build_object('removed',true);
end $$;

create function wonder_private.restore_reviewer() returns trigger
language plpgsql set search_path='' as $$
declare saved_name text;
begin
  delete from wonder_private.removed_reviewers j where j.program_id=new.program_id and j.member_id=new.member_id
    returning j.display_name into saved_name;
  new.display_name:=coalesce(new.display_name,saved_name);
  return new;
end $$;

create trigger wonder_restore_reviewer before insert on wonder_private.reviewers
for each row execute function wonder_private.restore_reviewer();

revoke all on function wonder_private.remove_reviewer(uuid,uuid),wonder_private.restore_reviewer() from public,anon,authenticated;
grant execute on function wonder_private.remove_reviewer(uuid,uuid) to authenticated;

create or replace function wonder_private.roster(gid uuid) returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.submission_order nulls last,r.id),'[]') from (
    select a.id,a.number,a.version,
      n.submission_order,a.draft->>'name' name,a.draft->>'payer' payer,a.draft->>'months' months,a.draft->>'availability' availability,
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
    left join wonder_private.submission_numbers(gid) n on n.app_id=a.id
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
          and not exists(select 1 from wonder_private.removed_reviewers j where j.program_id=g.id and j.member_id=r.member_id)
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

create or replace function wonder_private.review(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare a wonder_private.applications; ver wonder_private.versions; g wonder_private.programs; r wonder_private.reviews;
  stage_key text:=p->>'stage'; marks jsonb:=p->'marks'; item jsonb; x jsonb; adm boolean:=public.is_admin(); permitted boolean;
begin
  select * into strict a from wonder_private.applications where id=(p->>'app')::uuid and version>0 for update;
  permitted:=exists(select 1 from wonder_private.assignments where app_id=a.id and member_id=u);
  if act='review_save' and exists (
    select 1 from wonder_private.removed_reviewers where program_id=a.program_id and member_id=u
  ) then raise exception '이 기수의 심사위원 배정이 해제됐습니다.' using errcode='42501'; end if;
  if not permitted and act='review_save' and stage_key='video' and exists(
    select 1 from wonder_private.programs where id=a.program_id and policy->'video_review_panel_only'='true'::jsonb
  ) then raise exception '배정된 영상 심사위원만 평가를 저장할 수 있습니다.' using errcode='42501'; end if;
  if not (adm or permitted) or (not adm and a.entry_pay<>'confirmed') then raise exception '배정된 지원자가 아닙니다.' using errcode='42501'; end if;
  select * into strict ver from wonder_private.versions where app_id=a.id and version=a.version;
  if stage_key not in ('video','interview') or stage_key is null or (stage_key='interview' and a.first_result is distinct from 'passed') then raise exception '전형을 확인해 주세요.'; end if;
  select * into r from wonder_private.reviews where app_id=a.id and version=a.version and member_id=u and stage=stage_key;
  if act='review_save' and stage_key='video' and coalesce((p->>'done')::boolean,false) and not exists(select 1 from wonder_private.videos where id=ver.video_id and state='ready' and expires_at>now()) then raise exception '재생 가능한 영상을 확인한 뒤 심사를 완료해 주세요.'; end if;
  if act='review_get' then
    return jsonb_build_object('app',a.id,'program',a.program_id,'number',a.number,'version',a.version,
      'submission_order',(select n.submission_order from wonder_private.submission_numbers(a.program_id) n where n.app_id=a.id),
      'answers',ver.answers - array['phone','email','payer'],
      'video',wonder_private.video_info(ver.video_id),'rubric',ver.policy->'rubric','review',case when r.revision is not null then to_jsonb(r) end,
      'previous',case when adm or stage_key='interview' then (select coalesce(jsonb_agg(jsonb_build_object('stage',s.stage,'marks',s.marks,'question',s.notes->>'question','recommendation',s.recommendation) order by s.updated_at),'[]')
        from wonder_private.reviews s where s.app_id=a.id and s.version=a.version and s.done and (adm or s.stage='video')) end);
  end if;
  if (p->>'version')::int is distinct from a.version or coalesce(r.revision,0) is distinct from (p->>'revision')::int then raise exception 'conflict' using errcode='40001'; end if;
  if jsonb_typeof(marks) is distinct from 'object' or jsonb_typeof(p->'notes') is distinct from 'object' or length((p->'notes')::text)>20000
    or p->>'recommendation' not in ('recommend','hold','reject') then raise exception '평가 내용을 확인해 주세요.'; end if;
  if (p->>'done')::boolean and (p->>'recommendation' is null or p->>'recommendation'='') then raise exception '추천 의견을 선택해 주세요.'; end if;
  if marks - array(select value->>'label' from jsonb_array_elements(ver.policy->'rubric')) <> '{}' then raise exception '평가표에 없는 항목입니다.'; end if;
  for item in select value from jsonb_array_elements(ver.policy->'rubric') loop
    if (p->>'done')::boolean and not marks ? (item->>'label') then raise exception '모든 평가 항목을 입력해 주세요.'; end if;
    if marks ? (item->>'label') and (coalesce(marks->>(item->>'label'),'') !~ '^\d{1,3}$' or (marks->>(item->>'label'))::int>(item->>'max')::int) then raise exception '배점 범위 안에서 입력해 주세요.'; end if;
  end loop;
  insert into wonder_private.reviews values(a.id,a.version,u,stage_key,marks,p->'notes',p->>'recommendation',coalesce((p->>'flag')::boolean,false),
    coalesce((p->>'done')::boolean,false),1,now()) on conflict(app_id,version,member_id,stage) do update set marks=excluded.marks,notes=excluded.notes,
    recommendation=excluded.recommendation,flag=excluded.flag,done=excluded.done,revision=wonder_private.reviews.revision+1,updated_at=now() returning * into r;
  return jsonb_build_object('revision',r.revision,'done',r.done);
end $$;

create or replace function public.wonder_api(p_action text,p jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select case when p_action='delete_test_application'
    then wonder_private.delete_test_application((p->>'program')::uuid,(p->>'app')::uuid)
    when p_action in ('training_classes','training_class','training_session_save','training_attendance_save')
    then wonder_private.class_training(p_action,p)
    when p_action in ('application_settings','scoring_settings')
    then wonder_private.save_form_settings(p_action,p)
    when p_action='home' then wonder_private.review_home(p)
    when p_action='review_totals' then wonder_private.review_totals((p->>'program')::uuid)
    when p_action='reviewer_remove' then wonder_private.remove_reviewer((p->>'program')::uuid,(p->>'member')::uuid)
    when p_action='applicant_contact' then wonder_private.applicant_contact((p->>'program')::uuid,(p->>'app')::uuid)
    else wonder_private.dispatch(p_action,p)
  end
$$;
commit;
