-- 기존 지원서 스키마와 나란히 유지하는 항공사별 횟수형 지원서.
begin;
set local lock_timeout = '3s';

create function wonder_private.has_private_tryout(g wonder_private.programs) returns boolean
language sql immutable set search_path='' as $$
  select g.policy->>'min_years' is not null or coalesce(g.policy->>'course'='wondermonc',g.slug='wonder-1')
$$;
revoke all on function wonder_private.has_private_tryout(wonder_private.programs) from public,anon,authenticated;

create or replace function wonder_private.public_program(g wonder_private.programs) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',g.id,'slug',g.slug,'name',g.name,'phase',g.phase,'starts_at',g.starts_at,'closes_at',g.closes_at,
    'open',wonder_private.is_open(g),
    'policy',g.policy - array['rubric','care_course','care_services','reviewers','share_preview']
      - case when wonder_private.has_private_tryout(g) then array['coach','seats'] else array[]::text[] end,
    'classes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'capacity',capacity) order by name)
      from wonder_private.groups where program_id=g.id and kind='class' and capacity>0),'[]'))
$$;

create function wonder_private.airline_attempts(hist jsonb) returns integer
language plpgsql immutable set search_path='' as $$
declare x jsonb; n integer:=0; airline text; seen text[]:=array[]::text[];
begin
  if jsonb_typeof(hist) is distinct from 'array' or jsonb_array_length(hist)>40 then return -1; end if;
  for x in select value from jsonb_array_elements(hist) loop
    airline:=lower(trim(coalesce(x->>'airline','')));
    if length(airline) not between 1 and 80 or airline=any(seen) or coalesce(x->>'count','') !~ '^[1-9]\d{0,2}$' then return -1; end if;
    seen:=array_append(seen,airline);
    n:=n+(x->>'count')::int;
  end loop;
  return n;
end $$;
revoke all on function wonder_private.airline_attempts(jsonb) from public;

create or replace function wonder_private.validate_policy(c jsonb, publishing boolean) returns void language plpgsql set search_path='' as $$
declare k text; v jsonb;
begin
  if jsonb_typeof(c)<>'object' or length(c::text)>60000 then raise exception '모집 설정을 확인해 주세요.'; end if;
  foreach k in array array['weeks','care_months','min_months','min_attempts','entry_fee','tuition'] loop
    if coalesce(c->>k,'') !~ '^\d{1,8}$' then raise exception '숫자 설정을 확인해 주세요.'; end if;
  end loop;
  if c->>'min_years' is not null and c->>'min_years' !~ '^[1-9]\d?$' then
    raise exception '최소 준비 햇수를 확인해 주세요.'; end if;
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
  if c ? 'curriculum' then
    if jsonb_typeof(c->'curriculum') is distinct from 'array' then raise exception '커리큘럼 항목을 확인해 주세요.'; end if;
    if jsonb_array_length(c->'curriculum')>52 or exists(
      select 1 from jsonb_array_elements(c->'curriculum') x
      where jsonb_typeof(x)<>'string' or length(trim(x #>> '{}')) not between 1 and 120
    ) then raise exception '커리큘럼 항목을 확인해 주세요.'; end if;
  end if;
  if publishing and (jsonb_array_length(c->'rubric')=0 or jsonb_array_length(c->'methods')=0
    or coalesce(c->>'consent','')='' or (coalesce(c->>'bank','')='' and (c->>'min_years' is null or (c->>'entry_fee')::int>0))
    or (c->>'min_years' is null and coalesce(c->>'video_question','')='')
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

create or replace function wonder_private.valid_answers(f jsonb, c jsonb) returns void language plpgsql set search_path='' as $$
declare k text; hist jsonb:=f->'history'; q text; total integer; started integer;
  exams jsonb:=f->'language_exams';
begin
  foreach k in array (array['name','phone','email','availability','returning'] ||
    case when c->>'min_years' is null then array['payer','motive','difficulty','improve']
      when (c->>'entry_fee')::int>0 then array['payer'] else array[]::text[] end) loop
    if nullif(trim(f->>k),'') is null then raise exception '필수 지원 항목을 작성해 주세요.'; end if;
  end loop;
  if f->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or f->>'phone' !~ '^[0-9+() -]{8,22}$' then raise exception '연락처와 이메일을 확인해 주세요.'; end if;
  if c->>'min_years' is not null then
    if coalesce(f->>'started_year','') !~ '^\d{4}$' then raise exception '준비를 시작한 연도를 입력해 주세요.'; end if;
    started:=(f->>'started_year')::int;
    if started<1900 or extract(year from now() at time zone 'Asia/Seoul')-started+1 < (c->>'min_years')::int then
      raise exception '승무원 준비 시작 연도를 확인해 주세요.'; end if;
    total:=wonder_private.airline_attempts(hist);
    if total<(c->>'min_attempts')::int or total<0 then raise exception '항공사와 지원 횟수를 확인해 주세요.'; end if;
    if coalesce(f->>'age','') !~ '^\d{1,3}$' or (f->>'age')::int not between 1 and 120 or
       length(trim(coalesce(f->>'school',''))) not between 1 and 120 or length(coalesce(f->>'major',''))>120 or
       length(coalesce(f->>'gpa',''))>40 or
       length(coalesce(f->>'language',''))>100 then raise exception '만 나이와 학력·어학 정보를 확인해 주세요.'; end if;
    if exams is not null then
      if jsonb_typeof(exams) is distinct from 'array' then raise exception '어학성적을 확인해 주세요.'; end if;
      if jsonb_array_length(exams)>12 or exists(
        select 1 from jsonb_array_elements(exams) x
        where jsonb_typeof(x->'exam') is distinct from 'string' or jsonb_typeof(x->'score') is distinct from 'string'
          or length(trim(x->>'exam')) not between 1 and 80 or length(trim(x->>'score')) not between 1 and 80
      ) then raise exception '어학시험과 점수·등급을 확인해 주세요.'; end if;
    end if;
    if jsonb_typeof(f->'time_slots') is distinct from 'array' or not (f->'time_slots' <@
       '["평일 오전","평일 오후","평일 저녁","주말 오전","주말 오후","주말 저녁"]'::jsonb) or
       jsonb_array_length(f->'time_slots')=0 or
       jsonb_array_length(f->'time_slots')<>(select count(distinct t) from jsonb_array_elements_text(f->'time_slots') s(t)) or
       f->>'availability' is distinct from
       (select string_agg(t,', ' order by n) from jsonb_array_elements_text(f->'time_slots') with ordinality s(t,n))
       then raise exception '참여 가능한 시간대를 선택해 주세요.'; end if;
  else
    if coalesce(f->>'months','') !~ '^\d{1,3}$' or (f->>'months')::int<(c->>'min_months')::int or
       jsonb_typeof(hist) is distinct from 'array' or jsonb_array_length(hist)<(c->>'min_attempts')::int then raise exception '지원 자격과 항공사별 지원 이력을 확인해 주세요.'; end if;
    if exists(select 1 from jsonb_array_elements(hist) x where nullif(trim(x->>'airline'),'') is null or nullif(trim(x->>'round'),'') is null or nullif(trim(x->>'stage'),'') is null)
       or (select count(distinct (lower(trim(x->>'airline')),lower(trim(x->>'round')))) from jsonb_array_elements(hist) x)<>jsonb_array_length(hist)
       then raise exception '국내 항공사별 채용 회차와 도달 전형을 중복 없이 입력해 주세요.'; end if;
  end if;
  for q in select jsonb_array_elements_text(c->'questions') loop
    if nullif(trim(f->'extra'->>q),'') is null then raise exception '추가 지원 문항을 작성해 주세요.'; end if;
  end loop;
end $$;

create or replace function wonder_private.application(act text,p jsonb,u uuid) returns jsonb language plpgsql set search_path='' as $$
declare g wonder_private.programs; a wonder_private.applications; v wonder_private.videos; f jsonb:=p->'answers'; repair boolean; open_edit boolean;
begin
  select * into strict g from wonder_private.programs where id=(p->>'program')::uuid and phase<>'draft' for share;
  if act='start' and wonder_private.is_open(g) then
    insert into wonder_private.applications(program_id,member_id) values(g.id,u) on conflict(program_id,member_id) do nothing;
  end if;
  select * into a from wonder_private.applications where program_id=g.id and member_id=u for update;
  if a.id is null then if act='start' then return 'null'; end if; raise exception '지원서를 먼저 열어 주세요.'; end if;
  if act='start' then
    return wonder_private.mine(a) ||
      case when a.first_result='passed' and a.first_at<=now() and wonder_private.has_private_tryout(g)
        then jsonb_build_object('tryout',jsonb_build_object('coach',g.policy->'coach','seats',g.policy->'seats'))
        else '{}'::jsonb end;
  end if;
  if act='respond' then
    if p->>'kind'='interview' and a.first_result='passed' and a.first_at<=now() and a.slot_id is not null and p->>'value' in ('attending','change','declined') then
      update wonder_private.applications set interview_reply=p->>'value' where id=a.id;
    elsif p->>'kind'='registration' and a.final_result='passed' and a.final_at<=now() and (a.reply_due is null or a.reply_due>=now())
      and a.enrollment_id is null and p->>'value' in ('accepted','declined') and a.reply is distinct from 'declined' then
      update wonder_private.applications set reply=p->>'value' where id=a.id;
    else raise exception '응답할 수 있는 기간과 대상을 확인해 주세요.'; end if;
    return '{"ok":true}';
  end if;
  -- 완료 요청 재전송 시 기존 접수증을 돌려준다. 수정 제출은 새 버전을 명시한다.
  if act='submit' and a.version>0 and (p->>'expected_version')::int=a.version-1
    and a.video_id=(p->>'video')::uuid and a.draft=f then return wonder_private.mine(a); end if;
  repair:=coalesce(a.resubmit_until>now(),false);
  open_edit:=wonder_private.is_open(g) and a.first_result is null and (a.version=0 or coalesce((g.policy->>'edit')::boolean,false));
  if not (open_edit or repair) then raise exception '접수 또는 보완 제출 기한이 지났습니다.'; end if;
  if act='draft' then
    if a.version>0 or not open_edit then raise exception '제출 후에는 수정본을 최종 제출해 주세요.'; end if;
    if length(f::text)>80000 or jsonb_typeof(f) is distinct from 'object' then raise exception '지원서 분량을 확인해 주세요.'; end if;
    update wonder_private.applications set draft=f,revision=revision+1 where id=a.id and revision=(p->>'revision')::int returning * into a;
    if not found then raise exception 'conflict' using errcode='40001'; end if;
  elsif act='submit' then
    if (p->>'expected_version')::int is distinct from a.version or (p->>'revision')::int is distinct from a.revision then raise exception 'conflict' using errcode='40001'; end if;
    if repair and a.version>0 and not open_edit then f:=a.draft; end if;
    if length(f::text)>80000 or coalesce((p->>'consent')::boolean,false) is not true then raise exception '지원 내용과 심사 이용 동의를 확인해 주세요.'; end if;
    perform wonder_private.valid_answers(f,g.policy);
    select * into v from wonder_private.videos where id=(p->>'video')::uuid and app_id=a.id and state in ('processing','ready') and expires_at>now();
    if v.id is null then raise exception '전송이 확인된 영상을 선택해 주세요.'; end if;
    if repair and a.version>0 and v.id=a.video_id then raise exception '보완할 새 영상을 제출해 주세요.'; end if;
    insert into wonder_private.versions(app_id,version,answers,policy,video_id) values(a.id,a.version+1,f,g.policy,v.id);
    update wonder_private.applications set draft=f,number=coalesce(number,nextval('wonder_private.app_numbers')),version=version+1,
      entry_pay=case when a.version=0 and g.policy->>'min_years' is not null and (g.policy->>'entry_fee')::int=0
        then 'confirmed' else a.entry_pay end,
      revision=revision+1,video_id=v.id,submitted_at=coalesce(submitted_at,now()),resubmit_until=null where id=a.id returning * into a;
  else raise exception '지원 요청을 확인해 주세요.'; end if;
  return wonder_private.mine(a);
end $$;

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
      s.reviewed,s.score,s.disagreement
    from wonder_private.applications a join wonder_private.programs g on g.id=a.program_id
    cross join lateral (select case when jsonb_typeof(a.draft->'history')='array' then a.draft->'history' else '[]'::jsonb end items) history
    cross join lateral (select count(*) filter(where v.done) reviewed,round(avg((select sum(value::numeric) from jsonb_each_text(v.marks))) filter(where v.done),1) score,
      count(distinct v.recommendation) filter(where v.done)>1 or coalesce(bool_or(v.flag),false) disagreement
      from wonder_private.reviews v join wonder_private.assignments x on x.app_id=v.app_id and x.member_id=v.member_id
      where v.app_id=a.id and v.version=a.version and v.stage='video') s where a.program_id=gid) r
$$;

create or replace function wonder_private.announce() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.submitted_at is null and new.submitted_at is not null then perform wonder_private.notice_for(new,'application','지원서 접수 완료',now()); end if;
  if old.entry_pay is distinct from new.entry_pay and not
    (old.submitted_at is null and exists(select 1 from wonder_private.programs g where g.id=new.program_id
      and g.policy->>'min_years' is not null and g.policy->>'entry_fee'='0')) then perform wonder_private.notice_for(new,'payment','신청비 입금 확인',case when new.entry_pay='confirmed' then now() end); end if;
  if old.first_at is distinct from new.first_at or old.first_result is distinct from new.first_result then
    perform wonder_private.notice_for(new,'first','1차 전형 결과 발표',new.first_at); end if;
  if old.slot_id is distinct from new.slot_id or old.first_at is distinct from new.first_at then
    perform wonder_private.notice_for(new,'slot','대면면접 일정 안내',case when new.slot_id is not null and new.first_at is not null and new.first_result='passed' then greatest(now(),new.first_at) end); end if;
  if old.final_at is distinct from new.final_at or old.final_result is distinct from new.final_result then perform wonder_private.notice_for(new,'final','최종 전형 결과 발표',new.final_at); end if;
  if old.class_id is distinct from new.class_id then perform wonder_private.notice_for(new,'class','클래스 배정 결과',case when new.class_id is not null then now() end); end if;
  if old.resubmit_until is distinct from new.resubmit_until then perform wonder_private.notice_for(new,'repair','영상 보완 제출 요청',case when new.resubmit_until>now() then now() end); end if;
  return new;
end $$;

-- 파일을 올리거나 링크를 확인한 시점부터 영상 보관 기간을 세고, 상태를 다시 조회해도 연장하지 않는다.
alter table wonder_private.videos add column uploaded_at timestamptz;

create or replace function public.wonder_video_update(p_id uuid,p_provider text,p_state text,p_duration numeric default null)
returns void language plpgsql security definer set search_path='' as $$
begin
  with first_upload as (
    select v.id, v.uploaded_at is null and v.state='pending'
      and g.policy->>'min_years' is not null and p_state in ('ready','processing')
      and coalesce(p_duration<=(g.policy->>'video_seconds')::numeric+0.5,true) as complete,
      (g.policy->>'retention_days')::int keep_days, (g.policy->>'video_seconds')::numeric max_seconds
    from wonder_private.videos v join wonder_private.applications a on a.id=v.app_id
      join wonder_private.programs g on g.id=a.program_id
    where v.id=p_id and (v.provider_id is null or v.provider_id=p_provider) and v.expires_at>now()
    for update of v
  )
  update wonder_private.videos v set provider_id=coalesce(v.provider_id,p_provider),
    state=case when p_duration>f.max_seconds+0.5 then 'error' else p_state end,
    duration=coalesce(p_duration,v.duration),
    uploaded_at=case when f.complete then now() else v.uploaded_at end,
    expires_at=case when f.complete then now()+make_interval(days=>f.keep_days) else v.expires_at end
    from first_upload f where v.id=f.id;
  if not found then raise exception '영상 연결을 확인해 주세요.'; end if;
end $$;

create or replace function public.wonder_cleanup_queue() returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not coalesce(public.is_admin(),false) and coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb->>'role' is distinct from 'service_role'
  then raise exception '관리자 권한이 필요합니다.' using errcode='42501'; end if;
  update wonder_private.videos v set youtube_id=null,state='error' where v.youtube_id is not null and
    (v.expires_at<=now() or (v.uploaded_at is null and v.created_at<now()-interval '1 day'
      and not exists(select 1 from wonder_private.versions s where s.video_id=v.id)));
  insert into wonder_private.video_deletions
    select v.provider_id from wonder_private.videos v where v.provider_id is not null and
    (v.expires_at<=now() or (v.uploaded_at is null and v.created_at<now()-interval '1 day'
      and not exists(select 1 from wonder_private.versions s where s.video_id=v.id)))
    on conflict do nothing;
  return coalesce((select jsonb_agg(provider_id) from (select provider_id from wonder_private.video_deletions order by provider_id limit 50) s),'[]');
end $$;

commit;
