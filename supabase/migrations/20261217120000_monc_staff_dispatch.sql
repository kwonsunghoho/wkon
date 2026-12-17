-- 운영 전환 전에 직원·회원 쌍과 실제 직무를 비공개로 지정해야 한다.
-- 현재의 일반 관리자 권한이나 이름에서 직무를 추정하지 않는다.
begin;
do $$
begin
  if not exists (select 1 from monc_access.active_staff s join public.members m on m.id=s.member_id
                 where m.is_owner and m.role='admin' and s.work) or exists (
    select 1 from unnest(array['plan_class','register','teach']) k where not exists (
      select 1 from monc_access.grants g join monc_access.active_staff s on (s.id,s.member_id)=(g.staff_id,g.member_id)
      where g.capability=k and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())
    )
  ) then raise exception '활성 마스터와 편성·등록·강의 직무를 먼저 확인하세요'; end if;
end $$;

create function monc_access.owner_staff() returns boolean language sql stable set search_path='' as $$
  select exists (select 1 from monc_access.active_staff s join public.members m on m.id=s.member_id
                 where m.id=auth.uid() and m.is_owner and m.role='admin')
$$;
create function monc_access.wonder(c uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from wonder_private.groups g where g.course_id=c and g.kind='class')
$$;
create or replace function academy_private.can_teach(p_course uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case when monc_access.wonder(p_course) then
    coalesce(public.is_admin(),false) or exists(select 1 from academy_private.staff where course_id=p_course and member_id=auth.uid())
  else monc_access.allowed('teach') and exists(
    select 1 from academy_private.staff where course_id=p_course and member_id=auth.uid())
  end
$$;
create function monc_access.review_ok(c uuid, enrollment uuid) returns boolean language sql stable set search_path='' as $$
  select case when monc_access.wonder(c) then academy_private.can_teach(c)
              else monc_access.can_review(c,enrollment) end
$$;

-- 편성 담당자는 일반반의 제목과 선생님만 조회한다. 회원 검색은 수강 등록자에게만 허용한다.
create view monc_access.teachers as
 select s.id,s.member_id,t.name from monc_access.active_staff s join operations_private.staff t on t.id=s.id
 where exists(select 1 from monc_access.grants g where (g.staff_id,g.member_id)=(s.id,s.member_id)
   and g.capability='teach' and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now()));
create function monc_access.desk(a text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare
  plan boolean:=monc_access.allowed('plan_class');
  reg boolean:=monc_access.allowed('register');
  master boolean:=monc_access.owner_staff();
  uid uuid:=auth.uid(); c uuid; m uuid; q text; items jsonb;
  scope text:=coalesce(p->>'scope','');
begin
  if a='bootstrap' then
    -- 조회 범위는 기존 권한을 더 좁히기만 한다. 편성용 반과 강의용 반은 따로 반환한다.
    if scope='wonder' then plan:=false; reg:=false; end if;
    return jsonb_build_object(
      'admin',master,'plan_class',plan,'register',reg,
      'teacher',plan or reg or (scope<>'wonder' and monc_access.allowed('teach')) or exists(
        select 1 from academy_private.courses b where academy_private.can_teach(b.id)
        and (scope not in ('desk','wonder') or monc_access.wonder(b.id)=(scope='wonder'))),
      'management_courses',case when scope='desk' and (plan or reg) then coalesce((
        select jsonb_agg(jsonb_build_object('id',x.id,'title',x.title) order by x.title,x.id)
        from academy_private.courses x where not monc_access.wonder(x.id)),'[]'::jsonb) else '[]'::jsonb end,
      'courses',coalesce((select jsonb_agg(to_jsonb(x)||jsonb_build_object('can_teach',academy_private.can_teach(x.id),
          'manageable',(plan or reg) and not monc_access.wonder(x.id)) order by x.title,x.id)
        from academy_private.courses x where case when scope in ('desk','wonder') then
          academy_private.can_teach(x.id) and monc_access.wonder(x.id)=(scope='wonder')
        else academy_private.can_teach(x.id)
          or exists(select 1 from academy_private.enrollments y where y.course_id=x.id and y.member_id=uid and y.status<>'revoked') end),'[]'),
      'enrollments',coalesce((select jsonb_agg(to_jsonb(y)) from academy_private.enrollments y
        where y.member_id=uid and y.status<>'revoked'),'[]'));
  elsif a='members' and reg then
    q:=trim(p->>'query');
    if length(coalesce(q,''))<2 then return '{"items":[]}'; end if;
    select jsonb_agg(to_jsonb(x)) into items from (
      select id,name,email from public.members where archived_at is null and agreed_at is not null
        and (strpos(lower(name),lower(q))>0 or lower(email)=lower(q)) order by name,id limit 20
    ) x;
    return jsonb_build_object('items',coalesce(items,'[]'));
  elsif a='create_course' and plan then
    insert into academy_private.courses(title) values(trim(p->>'title')) returning id into c;
    return jsonb_build_object('id',c);
  end if;
  c:=(p->>'course_id')::uuid;
  if c is null or monc_access.wonder(c) then raise exception 'forbidden' using errcode='42501'; end if;
  m:=(p->>'member_id')::uuid;
  if a='enroll' and reg then
    return jsonb_build_object('id',monc_access.enroll(c,m,(p->>'starts_on')::date,nullif(p->>'ends_on','')::date));
  elsif a='teachers' and plan then
    select jsonb_agg(jsonb_build_object('id',s.member_id,'name',s.name,'assigned',t.member_id is not null)
      order by s.name,s.member_id) into items from operations_private.staff s
      left join academy_private.staff t on t.member_id=s.member_id and t.course_id=c
      where t.member_id is not null or exists(select 1 from monc_access.teachers v where v.id=s.id);
    return jsonb_build_object('items',coalesce(items,'[]'));
  elsif a='set_staff' and plan and m is not null then
    if (p->>'enabled')::boolean is true and exists(select 1 from monc_access.teachers v where v.member_id=m) then
      insert into academy_private.staff(course_id,member_id) values(c,m) on conflict do nothing;
    elsif (p->>'enabled')::boolean is false then
      delete from academy_private.staff where course_id=c and member_id=m;
    else raise exception 'forbidden' using errcode='42501'; end if;
    return '{"ok":true}';
  end if;
  raise exception 'forbidden' using errcode='42501';
end $$;

-- 기존 수업의 학생 제출, 미디어 수거, 원더몬크 주차별 공개 로직을 보존한다.
-- 운영본과 저장소의 줄바꿈이 달라 일치하는 두 지점 사이만 교체한다.
do $patch$
declare
  def text:=replace(pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure),E'\r\n',E'\n');
  first_pos integer:=strpos(def,$s$if p_action='bootstrap' then$s$);
  last_pos integer:=strpos(def,$s$if p_action='create_task' then$s$);
  key text;
begin
  if first_pos=0 or last_pos<=first_pos then raise exception '수업 관리 구간 확인 필요'; end if;
  def:=left(def,first_pos-1)||$src$
  if not exists(select 1 from public.members where id=uid and archived_at is null) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if p_action in ('bootstrap','create_course','members','teachers','enroll','set_staff') then
    return monc_access.desk(p_action,p);
  elsif p_action='roster' and monc_access.allowed('register') and not monc_access.wonder((p->>'course_id')::uuid) then
    select jsonb_agg(to_jsonb(x)) into result from (
      select y.id,y.member_id,y.display_name,y.starts_on,y.ends_on,y.status,exists(
        select 1 from academy_private.staff s where s.course_id=y.course_id and s.member_id=y.member_id) teacher
      from academy_private.enrollments y where y.course_id=(p->>'course_id')::uuid order by display_name,id limit 30 offset offn
    ) x;
    return jsonb_build_object('items',coalesce(result,'[]'));
  elsif p_action='media_usage' and monc_access.owner_staff() then
    return (select jsonb_build_object('bytes',coalesce(sum(bytes) filter(where status<>'deleted'),0),
      'expired',count(*) filter(where expires_at<=stamp and status<>'deleted'),
      'failed',count(*) filter(where last_error is not null and status<>'deleted')) from academy_private.media);
  elsif p_action in ('roster','media_usage') then raise exception 'forbidden' using errcode='42501';
  end if;
  $src$||substr(def,last_pos);
  foreach key in array array['where a.course_id=c and y.status','or academy_private.can_teach(t.course_id)','teach:=academy_private.can_teach(t.course_id);'] loop
    if strpos(def,key)=0 then raise exception '수업 권한 구간 확인 필요 %',key; end if;
  end loop;
  def:=replace(def,'where a.course_id=c and y.status','where a.course_id=c and monc_access.review_ok(c,y.id) and y.status');
  def:=replace(def,'or academy_private.can_teach(t.course_id)','or monc_access.review_ok(t.course_id,e.id)');
  def:=replace(def,'teach:=academy_private.can_teach(t.course_id);','teach:=monc_access.review_ok(t.course_id,e.id);');
  execute def;
end $patch$;

-- 권한 확인은 화면 로딩 때와 쓰기 잠금을 얻은 후에 동일하게 실행한다.
create function monc_access.staff_context() returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'allowed',monc_access.allowed('work') or monc_access.allowed('schedule'),
    'staff_admin',monc_access.owner_staff(),
    'work',monc_access.allowed('work'),'schedule',monc_access.allowed('schedule'),
    'plan_class',monc_access.allowed('plan_class'),'register',monc_access.allowed('register'),
    'teacher',monc_access.allowed('teach') or exists(select 1 from academy_private.staff t
        where t.member_id=auth.uid() and monc_access.wonder(t.course_id)),
    'courses',coalesce((select jsonb_agg(x.title order by x.title) from academy_private.courses x
      where not monc_access.wonder(x.id) and academy_private.can_teach(x.id)),'[]'),
    'targets',(select count(*) from monc_access.active_staff b where monc_access.allowed('assign',b.id)));
$$;
revoke all on all functions in schema monc_access from public,anon,authenticated,service_role;
revoke all on all tables in schema monc_access from public,anon,authenticated,service_role;

do $patch$
declare
  def text:=replace(pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure),E'\r\n',E'\n');
  first_pos integer:=strpos(def,'adm:=public.is_admin();');
  last_pos integer:=strpos(def,$s$elsif a='members' then$s$);
  key text;
  guards text:=$g$
  adm:=monc_access.allowed('personnel');
  select * into actor from operations_private.staff where member_id=uid and active;
  if actor.id is null or not (monc_access.allowed('schedule') or monc_access.allowed('work')) then
    raise exception 'staff_required' using errcode='42501';
  end if;
  if (a like 'schedule_%' and not actor.schedule) or (a like 'work_%' and not actor.work)
     or (a in ('members','staff_save') and not monc_access.owner_staff()) then
    raise exception 'forbidden' using errcode='42501';
  end if;
  $g$;
begin
  if first_pos=0 or last_pos<=first_pos then raise exception '직원 초기화 구간 확인 필요'; end if;
  def:=left(def,first_pos-1)||$src$
  if a='access' then return monc_access.staff_context(); end if;
  $src$||guards||$src$
  if a='bootstrap' then
    return monc_access.staff_context()||jsonb_build_object('me',actor.id,'admin',adm,
      'staff',(select coalesce(jsonb_agg((to_jsonb(t)-'legacy_key')||jsonb_build_object(
        'assignable',monc_access.allowed('assign',t.id)) order by t.name),'[]') from operations_private.staff t));
  $src$||substr(def,last_pos);
  first_pos:=strpos(def,'adm:=public.is_admin();');
  last_pos:=strpos(def,'select r.result into result from operations_private.requests');
  if first_pos=0 or last_pos<=first_pos then raise exception '직원 쓰기 구간 확인 필요'; end if;
  def:=left(def,first_pos-1)||guards||substr(def,last_pos);
  key:='if reviewer=any(assigned)';
  if strpos(def,key)=0 then raise exception '배정 구간 확인 필요'; end if;
  def:=replace(def,key,$src$
  if exists(select 1 from unnest(assigned) who_id where not monc_access.allowed('assign',who_id))
    or (reviewer is not null and not exists(select 1 from monc_access.active_staff r where r.id=reviewer and r.work))
  then raise exception 'forbidden' using errcode='42501'; end if;
  $src$||key);
  key:=$s$if to_state='done' and w.type='task' and w.recurrence<>'' then$s$;
  if strpos(def,key)=0 then raise exception '반복 구간 확인 필요'; end if;
  def:=replace(def,key,$src$if to_state='done' and w.type='task' and w.recurrence<>''
    and exists(select 1 from monc_access.active_staff dest join monc_access.active_staff src on src.id=w.author_id
      where dest.id=w.assignee_id and dest.work and src.work and (src.id=dest.id or exists(
        select 1 from monc_access.grants g where g.staff_id=src.id and g.member_id=src.member_id
         and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())
         and (g.capability='assign_all' or (g.capability='assign_one' and g.target_staff_id=dest.id and g.target_member_id=dest.member_id))
      ))) then$src$);
  if strpos(def,'public.is_admin()')>0 or strpos(def,'active or adm')>0 then raise exception '관리자 예외 확인 필요'; end if;
  execute def;
end $patch$;
commit;
notify pgrst,'reload schema';
