-- 접수와 영상 심사는 인원 제한 없이 진행한다. 최종 선발·반 정원은 심사 후 정할 수 있다.
begin;
set local lock_timeout = '3s';

-- 내부에서 정원 미정인 반은 0석으로 보관한다. 기존 배정 검사는 0석인 반의 배정을 차단한다.
alter table wonder_private.groups drop constraint groups_capacity_check,
  add constraint groups_capacity_check check (capacity between 1 and 1000 or (kind='class' and capacity=0));

create or replace function wonder_private.validate_policy(c jsonb, publishing boolean) returns void language plpgsql set search_path='' as $$
declare k text; v jsonb;
begin
  if jsonb_typeof(c)<>'object' or length(c::text)>60000 then raise exception '모집 설정을 확인해 주세요.'; end if;
  foreach k in array array['weeks','care_months','min_months','min_attempts','entry_fee','tuition'] loop
    if coalesce(c->>k,'') !~ '^\d{1,8}$' then raise exception '숫자 설정을 확인해 주세요.'; end if;
  end loop;
  if c->>'seats' is not null and c->>'seats' !~ '^[1-9]\d{0,7}$' then
    raise exception '최종 선발 인원은 비워 두거나 1명 이상으로 입력해 주세요.'; end if;
  if c ? 'share_preview' and jsonb_typeof(c->'share_preview') is distinct from 'boolean' then
    raise exception '준비 중 링크 공개 설정을 확인해 주세요.'; end if;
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

create or replace function wonder_private.manage(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare g wonder_private.programs; src wonder_private.programs; rec record; new_id uuid; outj jsonb; who uuid; n int:=0; ph text:=p->>'phase'; c jsonb:=p->'policy';
begin
  if not public.is_admin() then raise exception '관리자 권한이 필요합니다.' using errcode='42501'; end if;
  if act='people' then
    if length(trim(coalesce(p->>'query','')))<2 then return '[]'; end if;
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into outj from (select id,name,email from public.members
      where name ilike '%'||(p->>'query')||'%' or email=p->>'query' order by name limit 20) x; return outj;
  end if;
  select * into strict g from wonder_private.programs where id=(p->>'program')::uuid for update;
  if act='clone' then
    insert into wonder_private.programs(slug,name,policy) values(p->>'slug',p->>'name',g.policy-array['share_preview','training_start','care_course','care_start','care_mode','care_services','report_deadlines','email_enabled']) returning id into new_id;
    insert into wonder_private.groups(program_id,kind,name,capacity) select new_id,kind,name,capacity from wonder_private.groups where program_id=g.id and kind='class';
    return to_jsonb(new_id);
  elsif act='settings' then
    if (p->>'revision')::int is distinct from g.revision then raise exception 'conflict' using errcode='40001'; end if;
    if ph not in ('draft','open','closed','reviewing','finished') or ph is null then raise exception '모집 상태를 확인해 주세요.'; end if;
    perform wonder_private.validate_policy(c,ph<>'draft');
    if c->>'seats' is distinct from g.policy->>'seats' and (c->>'seats')::int < (
      select count(*) from wonder_private.applications where program_id=g.id and final_result='passed' and reply is distinct from 'declined'
    ) then raise exception '이미 선발한 인원보다 정원을 줄일 수 없습니다.'; end if;
    if exists(select 1 from wonder_private.applications where program_id=g.id and version>0)
       and (jsonb_strip_nulls(g.policy - array['seats','share_preview','course','poster','care_course','care_mode','care_start','report_deadlines','email_enabled']) is distinct from jsonb_strip_nulls(c - array['seats','share_preview','course','poster','care_course','care_mode','care_start','report_deadlines','email_enabled']) or ph='draft') then raise exception '접수된 기수의 기준은 보존됩니다. 다음 기수로 복사해 주세요.'; end if;
    if g.policy->'report_deadlines' is distinct from c->'report_deadlines' and exists(select 1 from wonder_private.weeks w join wonder_private.applications a on a.id=w.app_id where a.program_id=g.id and w.report_at is not null) then raise exception '리포트가 제출된 뒤에는 기존 마감을 보존해 주세요.'; end if;
    if ph<>'draft' and (nullif(p->>'starts_at','') is null or nullif(p->>'closes_at','') is null) then raise exception '모집 시작과 마감 시각을 지정해 주세요.'; end if;
    update wonder_private.programs set name=p->>'name',phase=ph,policy=c,starts_at=(p->>'starts_at')::timestamptz,
      closes_at=(p->>'closes_at')::timestamptz,revision=revision+1 where id=g.id;
  elsif act='reviewer' then
    insert into wonder_private.reviewers values(g.id,(p->>'member')::uuid) on conflict do nothing;
  elsif act='distribute' then
    if not exists(select 1 from wonder_private.reviewers where program_id=g.id) then raise exception '심사위원을 먼저 지정해 주세요.'; end if;
    for rec in select a.id from wonder_private.applications a where program_id=g.id and version>0 and entry_pay='confirmed'
       and not exists(select 1 from wonder_private.assignments j where j.app_id=a.id) order by number loop
      select r.member_id into who from wonder_private.reviewers r where r.program_id=g.id order by
        (select count(*) from wonder_private.assignments j join wonder_private.applications aa on aa.id=j.app_id where j.member_id=r.member_id and aa.program_id=g.id),r.member_id limit 1;
      insert into wonder_private.assignments values(rec.id,who); n:=n+1;
    end loop;
  elsif act='group' then
    if p->>'kind' not in ('slot','class') then raise exception '반 또는 면접 시간을 선택해 주세요.'; end if;
    if p->>'id' is null then
      insert into wonder_private.groups(program_id,kind,name,capacity,starts_at,teacher) values(g.id,p->>'kind',p->>'name',(p->>'capacity')::int,(p->>'starts_at')::timestamptz,(p->>'teacher')::uuid);
    else
      if (p->>'capacity')::int < (select count(*) from wonder_private.applications where class_id=(p->>'id')::uuid or slot_id=(p->>'id')::uuid) then raise exception '이미 배정한 인원보다 정원을 줄일 수 없습니다.'; end if;
      select course_id,teacher into rec from wonder_private.groups where id=(p->>'id')::uuid and program_id=g.id and kind=p->>'kind';
      if rec.course_id is not null and rec.teacher is distinct from (p->>'teacher')::uuid then
        delete from academy_private.staff where course_id=rec.course_id and member_id=rec.teacher;
        if p->>'teacher' is not null then insert into academy_private.staff values(rec.course_id,(p->>'teacher')::uuid) on conflict do nothing; end if;
      end if;
      update wonder_private.groups set name=p->>'name',capacity=(p->>'capacity')::int,starts_at=(p->>'starts_at')::timestamptz,teacher=(p->>'teacher')::uuid where id=(p->>'id')::uuid and program_id=g.id and kind=p->>'kind';
      if not found then raise exception '배정 그룹을 확인해 주세요.'; end if;
      update academy_private.courses ac set title=g.name||' · '||(p->>'name') from wonder_private.groups gr where gr.id=(p->>'id')::uuid and ac.id=gr.course_id;
    end if;
  else raise exception '알 수 없는 설정입니다.'; end if;
  insert into wonder_private.events(program_id,actor,action,detail) values(g.id,u,act,p-'policy');
  return jsonb_build_object('ok',true,'count',n);
end $$;

create or replace function wonder_private.public_program(g wonder_private.programs) returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',g.id,'slug',g.slug,'name',g.name,'phase',g.phase,'starts_at',g.starts_at,'closes_at',g.closes_at,
    'open',wonder_private.is_open(g),'policy',g.policy - array['rubric','care_course','care_services','reviewers','share_preview'],
    'classes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'capacity',capacity) order by name)
      from wonder_private.groups where program_id=g.id and kind='class' and capacity>0),'[]'))
$$;

create or replace function wonder_private.catalog(requested text) returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(
    case when g.phase='draft' then jsonb_build_object('slug',g.slug,'name',g.name,'phase','draft','open',false)
         else wonder_private.public_program(g) end
    order by g.created_at desc
  ),'[]')
  from wonder_private.programs g
  where (requested='' or requested=g.slug) and
    (g.phase<>'draft' or (requested=g.slug and g.policy->'share_preview'='true'::jsonb))
$$;

-- 이번 기수의 고유 링크는 지금부터 공유한다. 사용자가 편집한 좌석이나 접수 기록은 보존한다.
do $$
declare g wonder_private.programs;
begin
  select * into g from wonder_private.programs where slug='wonder-1' and phase='draft' for update;
  if not found then return; end if;
  if g.revision=1 and g.starts_at is null and g.closes_at is null and g.policy->>'seats'='28'
    and not exists (select 1 from wonder_private.applications where program_id=g.id)
    and (select array_agg(name order by name) from wonder_private.groups where program_id=g.id and kind='class')
        =array['1반','2반','3반','4반']::text[]
    and not exists (select 1 from wonder_private.groups where program_id=g.id and kind='class'
      and (capacity<>7 or starts_at is not null or teacher is not null or course_id is not null)) then
    update wonder_private.groups set capacity=0 where program_id=g.id and kind='class';
    g.policy:=jsonb_set(g.policy,'{seats}','null'::jsonb);
  end if;
  update wonder_private.programs set policy=g.policy||'{"share_preview":true}'::jsonb, revision=revision+1 where id=g.id;
end $$;
commit;
