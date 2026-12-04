-- 준비 중인 기수를 홈페이지에서 찾을 수 있게 하되, 링크 전용 기수의 공개 범위는 보존한다.
begin;
set local lock_timeout = '3s';

create or replace function wonder_private.validate_policy(c jsonb, publishing boolean) returns void language plpgsql set search_path='' as $$
declare k text; v jsonb;
begin
  if jsonb_typeof(c)<>'object' or length(c::text)>60000 then raise exception '모집 설정을 확인해 주세요.'; end if;
  foreach k in array array['weeks','care_months','min_months','min_attempts','entry_fee','tuition'] loop
    if coalesce(c->>k,'') !~ '^\d{1,8}$' then raise exception '숫자 설정을 확인해 주세요.'; end if;
  end loop;
  if c->>'seats' is not null and c->>'seats' !~ '^[1-9]\d{0,7}$' then
    raise exception '최종 선발 인원은 비워 두거나 1명 이상으로 입력해 주세요.'; end if;
  if c ? 'share_preview' and c->'share_preview' not in ('true'::jsonb,'false'::jsonb,'"course"'::jsonb) then
    raise exception '준비 중 공개 범위를 확인해 주세요.'; end if;
  if c->'share_preview'='"course"'::jsonb and c->>'course' is distinct from 'wondermonc' then
    raise exception '교육과정 목록에는 원더몬크 기수만 공개할 수 있습니다.'; end if;
  if (c->>'weeks')::int not between 1 and 52 or (c->>'care_months')::int<1
    or jsonb_typeof(c->'rubric') is distinct from 'array' or jsonb_typeof(c->'questions') is distinct from 'array'
    or jsonb_typeof(c->'methods') is distinct from 'array' or not (c->'methods' <@ '["file","youtube"]'::jsonb) then raise exception '정원·기간·영상 방식·심사 기준을 확인해 주세요.'; end if;
  for v in select value from jsonb_array_elements(c->'rubric') loop
    if length(trim(coalesce(v->>'label',''))) not between 1 and 100 or coalesce(v->>'max','') !~ '^[1-9]\d{0,2}$' then raise exception '평가 항목명과 배점을 입력해 주세요.'; end if;
  end loop;
  if (select count(distinct value->>'label') from jsonb_array_elements(c->'rubric'))<>jsonb_array_length(c->'rubric') then raise exception '평가 항목 이름이 겹칩니다.'; end if;
  if publishing and (jsonb_array_length(c->'rubric')=0 or jsonb_array_length(c->'methods')=0
    or coalesce(c->>'consent','')='' or coalesce(c->>'bank','')='' or coalesce(c->>'video_question','')=''
    or coalesce(c->>'video_seconds','') !~ '^[1-9]\d{0,3}$' or coalesce(c->>'retention_days','') !~ '^[1-9]\d{0,3}$'
    or coalesce(c->>'record_days','') !~ '^[1-9]\d{0,3}$'
    or coalesce(c->>'video_mb','') !~ '^[1-9]\d{0,3}$' or c->>'refund' is null or c->>'training_start' is null
    or coalesce(c->>'completion_rule','')='' or coalesce(c->>'refund_rule','')='') then
    raise exception '공개 전에 일정·환급·완주 기준·입금 안내·동의문·자료 보관 기간·영상 제한·심사 배점을 입력해 주세요.'; end if;
  if (c->>'refund')::int not between 0 and (c->>'tuition')::int then raise exception '환급 금액을 확인해 주세요.'; end if;
  if coalesce(c->>'care_mode','manual') not in ('manual','approval','next','date') or
    (publishing and coalesce(c->>'care_mode','manual')<>'manual' and
      (nullif(c->>'care_course','') is null or (c->>'care_mode'='date' and nullif(c->>'care_start','') is null))) then raise exception '올케어 자동 전환의 수업과 시작 기준을 확인해 주세요.'; end if;
  if jsonb_typeof(coalesce(c->'care_services','{}'))<>'object' then raise exception '올케어 서비스 설정을 확인해 주세요.'; end if;
  for k,v in select key,value from jsonb_each(coalesce(c->'care_services','{}')) loop
    if k not in ('lecture','challenge','study','essay','video','mock') or jsonb_typeof(v)<>'object' or
      (v->>'months' is not null and (v->>'months' !~ '^\d{1,2}$' or (v->>'months')::int>(c->>'care_months')::int)) then raise exception '서비스 기간은 올케어 기간 이내로 설정해 주세요.'; end if;
    if v->>'course' is not null and not exists(select 1 from academy_private.courses where id=(v->>'course')::uuid) then raise exception '기존 정규반 수업을 선택해 주세요.'; end if;
    if v->>'months' is not null and v->>'course' is not null and v->>'course'=c->>'care_course' then raise exception '기간을 별도로 부여할 서비스에는 별도 수업을 연결해 주세요.'; end if;
  end loop;
end $$;

create or replace function wonder_private.catalog(requested text) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(
    case when g.phase='draft' then jsonb_build_object('slug',g.slug,'name',g.name,'phase',g.phase,'open',false)
         else wonder_private.public_program(g) end
    order by g.created_at desc
  ),'[]')
  from wonder_private.programs g
  where (requested='' or requested=g.slug) and (
    g.phase<>'draft'
    or (requested=g.slug and g.policy->'share_preview' in ('true'::jsonb,'"course"'::jsonb))
    or (requested='' and g.policy->'share_preview'='"course"'::jsonb and g.policy->>'course'='wondermonc')
  )
$$;

-- 이미 공유 중인 1기의 안내만 홈페이지에 연결한다. 모집 일정과 접수 상태는 운영자가 정한다.
update wonder_private.programs
set policy=jsonb_set(policy,'{share_preview}','"course"'), revision=revision+1
where slug='wonder-1' and phase='draft' and policy->>'course'='wondermonc' and policy->'share_preview'='true'::jsonb;

commit;
