begin;
set local lock_timeout = '3s';

-- 추천 의견은 새 평가에서 생략할 수 있으며 이전 보류 의견은 기존 기록에 남긴다.
create or replace function wonder_private.review(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare a wonder_private.applications; ver wonder_private.versions; g wonder_private.programs; r wonder_private.reviews;
  stage_key text:=p->>'stage'; marks jsonb:=p->'marks'; item jsonb; adm boolean:=public.is_admin(); permitted boolean;
  recommendation text;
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
  recommendation:=case when p ? 'recommendation' then nullif(p->>'recommendation','') else r.recommendation end;
  if jsonb_typeof(marks) is distinct from 'object' or jsonb_typeof(p->'notes') is distinct from 'object' or length((p->'notes')::text)>20000
    or recommendation not in ('recommend','hold','reject') then raise exception '평가 내용을 확인해 주세요.'; end if;
  if marks - array(select value->>'label' from jsonb_array_elements(ver.policy->'rubric')) <> '{}' then raise exception '평가표에 없는 항목입니다.'; end if;
  for item in select value from jsonb_array_elements(ver.policy->'rubric') loop
    if (p->>'done')::boolean and not marks ? (item->>'label') then raise exception '모든 평가 항목을 입력해 주세요.'; end if;
    if marks ? (item->>'label') and (coalesce(marks->>(item->>'label'),'') !~ '^\d{1,3}$' or (marks->>(item->>'label'))::int>(item->>'max')::int) then raise exception '배점 범위 안에서 입력해 주세요.'; end if;
  end loop;
  insert into wonder_private.reviews values(a.id,a.version,u,stage_key,marks,p->'notes',recommendation,coalesce((p->>'flag')::boolean,false),
    coalesce((p->>'done')::boolean,false),1,now()) on conflict(app_id,version,member_id,stage) do update set marks=excluded.marks,notes=excluded.notes,
    recommendation=excluded.recommendation,flag=excluded.flag,done=excluded.done,revision=wonder_private.reviews.revision+1,updated_at=now() returning * into r;
  return jsonb_build_object('revision',r.revision,'done',r.done);
end $$;
commit;
