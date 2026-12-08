begin;
set local lock_timeout = '3s';

-- 신청서와 심사표에 필요한 설정만 바꾼다. 제출 답변과 이미 사용한 심사 기준을 보존한다.
create function wonder_private.save_form_settings(act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  g wonder_private.programs;
  c jsonb;
  incoming jsonb;
  started boolean:=false;
  updated integer:=0;
begin
  if not public.is_admin() then raise exception '관리자 권한이 필요합니다.' using errcode='42501'; end if;
  select * into strict g from wonder_private.programs where id=(p->>'program')::uuid for update;
  if (p->>'revision')::int is distinct from g.revision then raise exception 'conflict' using errcode='40001'; end if;

  if act='application_settings' then
    incoming:=p->'questions';
    if jsonb_typeof(incoming) is distinct from 'array' or jsonb_typeof(p->'edit') is distinct from 'boolean' then
      raise exception '지원 문항과 수정 허용 설정을 확인해 주세요.';
    end if;
    if exists(select 1 from jsonb_array_elements(incoming) q
      where jsonb_typeof(q)<>'string' or length(trim(q #>> '{}'))=0)
      or (select count(distinct trim(q)) from jsonb_array_elements_text(incoming) q)<>jsonb_array_length(incoming) then
      raise exception '지원 문항을 확인해 주세요. 같은 문항은 한 번만 입력할 수 있습니다.';
    end if;
    c:=g.policy||jsonb_build_object('questions',incoming,'edit',p->'edit');
  elsif act='scoring_settings' then
    c:=g.policy||jsonb_build_object('rubric',p->'rubric');
  else
    raise exception '지원서 또는 심사 항목 설정을 선택해 주세요.';
  end if;
  perform wonder_private.validate_policy(c,g.phase<>'draft');
  if c=g.policy then return jsonb_build_object('updated',0,'started',false); end if;

  if act='scoring_settings' then
    -- 심사 저장은 같은 지원자 행을 잠근다. 채점 여부는 잠금 획득 뒤 판단한다.
    perform a.id from wonder_private.applications a
      where a.program_id=g.id and a.version>0 order by a.id for update;
    select exists(
      select 1 from wonder_private.applications a
      join wonder_private.reviews r on r.app_id=a.id and r.version=a.version
      where a.program_id=g.id
    ) into started;
    if not started then
      update wonder_private.versions v set policy=jsonb_set(v.policy,'{rubric}',c->'rubric')
      from wonder_private.applications a
      where a.program_id=g.id and v.app_id=a.id and v.version=a.version
        and v.policy->'rubric' is distinct from c->'rubric';
      get diagnostics updated = row_count;
    end if;
  end if;
  update wonder_private.programs set policy=c,revision=revision+1 where id=g.id;
  insert into wonder_private.events(program_id,actor,action,detail)
    values(g.id,u,act,jsonb_build_object('updated',updated));
  return jsonb_build_object('updated',updated,'started',started);
end $$;

revoke all on function wonder_private.save_form_settings(text,jsonb) from public,anon,authenticated;
grant execute on function wonder_private.save_form_settings(text,jsonb) to authenticated;

create or replace function public.wonder_api(p_action text,p jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select case when p_action='delete_test_application'
    then wonder_private.delete_test_application((p->>'program')::uuid,(p->>'app')::uuid)
    when p_action in ('training_classes','training_class','training_session_save','training_attendance_save')
    then wonder_private.class_training(p_action,p)
    when p_action in ('application_settings','scoring_settings')
    then wonder_private.save_form_settings(p_action,p)
    else wonder_private.dispatch(p_action,p)
  end
$$;
commit;
