-- 반별 수업 담당자. 면접 시간, 원더로그와 소재 아카이브 권한은 별도로 유지한다.
begin;
set local lock_timeout = '3s';

create table wonder_private.class_teachers (
  group_id uuid not null references wonder_private.groups on delete cascade,
  member_id uuid not null references public.members,
  added_staff boolean not null default false,
  primary key(group_id,member_id)
);
alter table wonder_private.class_teachers enable row level security;
revoke all on wonder_private.class_teachers from public,anon,authenticated;
create index class_teachers_member on wonder_private.class_teachers(member_id,group_id);
lock table wonder_private.groups in share row exclusive mode;
insert into wonder_private.class_teachers(group_id,member_id,added_staff)
select g.id,g.teacher,exists(select from academy_private.staff s where s.course_id=g.course_id and s.member_id=g.teacher)
from wonder_private.groups g where g.kind='class' and g.teacher is not null;

create function wonder_private.teaches(gid uuid, who uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select from wonder_private.class_teachers where group_id=gid and member_id=who)
$$;

-- 별도 수업 관리에서 먼저 지정한 권한은 반 담당 해제 시에도 보존한다.
create function wonder_private.add_class_staff(gid uuid, course uuid) returns void
language sql set search_path='' as $$
  with added as (
    insert into academy_private.staff(course_id,member_id)
      select course,t.member_id from wonder_private.class_teachers t where t.group_id=gid
      on conflict do nothing returning member_id
  )
  update wonder_private.class_teachers set added_staff=true
    where group_id=gid and member_id in (select member_id from added)
$$;

create function wonder_private.save_class(g wonder_private.programs, p jsonb, actor uuid) returns jsonb
language plpgsql set search_path='' as $$
declare
  gr wonder_private.groups;
  before_ids uuid[] := '{}';
  chosen uuid[];
  legacy uuid;
  cap int := (p->>'capacity')::int;
begin
  if public.is_admin() is not true then raise exception '관리자 권한이 필요합니다.' using errcode='42501'; end if;
  if p->>'id' is not null then
    select * into gr from wonder_private.groups where id=(p->>'id')::uuid and program_id=g.id and kind='class' for update;
    if not found then raise exception '기수와 반을 확인해 주세요.'; end if;
    before_ids := array(select member_id from wonder_private.class_teachers where group_id=gr.id order by member_id);
  end if;
  if p ? 'teachers' then
    if jsonb_typeof(p->'teachers') is distinct from 'array' or jsonb_typeof(p->'previous_teachers') is distinct from 'array'
      then raise exception '담당 선생님 목록을 확인해 주세요.'; end if;
    if before_ids is distinct from array(select value::uuid from jsonb_array_elements_text(p->'previous_teachers') order by 1)
      then raise exception '담당 선생님이 변경됐습니다. 새로고침 후 다시 선택해 주세요.'; end if;
    chosen := array(select value::uuid from jsonb_array_elements_text(p->'teachers'));
  else
    if cardinality(before_ids)>1 then raise exception '여러 선생님이 배정된 반입니다. 새로고침 후 다시 선택해 주세요.'; end if;
    chosen := array_remove(array[(p->>'teacher')::uuid],null);
  end if;
  if cardinality(chosen)<>(select count(distinct t) from unnest(chosen) t) or exists(
    select from unnest(chosen) t where not (t=any(before_ids)) and not exists(
      select from wonder_private.reviewers r where r.program_id=g.id and r.member_id=t
    ) and not exists(select from monc_access.teachers v where v.member_id=t)
  ) then raise exception '담당 선생님 목록에서 중복 없이 선택해 주세요.'; end if;
  -- 기존 단일 담당자 필드는 이전 화면과의 호환을 위해 유지한다.
  legacy := case when gr.teacher=any(chosen) then gr.teacher else chosen[1] end;
  if gr.id is null then
    insert into wonder_private.groups(program_id,kind,name,capacity,starts_at,teacher)
      values(g.id,'class',p->>'name',cap,(p->>'starts_at')::timestamptz,legacy) returning * into gr;
  else
    if cap < (select count(*) from wonder_private.applications where class_id=gr.id)
      then raise exception '이미 배정한 인원보다 정원을 줄일 수 없습니다.'; end if;
    update wonder_private.groups set name=p->>'name',capacity=cap,starts_at=(p->>'starts_at')::timestamptz,teacher=legacy
      where id=gr.id;
    update academy_private.courses set title=g.name||' · '||(p->>'name') where id=gr.course_id;
  end if;
  with removed as (
    delete from wonder_private.class_teachers where group_id=gr.id and not(member_id=any(chosen))
      returning member_id,added_staff
  )
  delete from academy_private.staff where course_id=gr.course_id and member_id in (select member_id from removed where added_staff);
  insert into wonder_private.class_teachers(group_id,member_id)
    select gr.id,t from unnest(chosen) t on conflict do nothing;
  if gr.course_id is not null then perform wonder_private.add_class_staff(gr.id,gr.course_id); end if;
  insert into wonder_private.events(program_id,actor,action,detail) values(g.id,actor,'group',p||jsonb_build_object('id',gr.id));
  return jsonb_build_object('ok',true,'id',gr.id,'count',cardinality(chosen));
end $$;
revoke all on function wonder_private.teaches(uuid,uuid), wonder_private.add_class_staff(uuid,uuid),
  wonder_private.save_class(wonder_private.programs,jsonb,uuid) from public,anon,authenticated;

-- 기존 함수의 담당 여부만 교체한다. 다른 버전이면 변경을 전부 취소한다.
do $$
declare patch record; src text;
begin
  for patch in select * from (values
    ('manage(text,jsonb,uuid)', $a$elsif act='group' then$a$,
      $b$elsif act='group' then
    if p->>'kind'='class' then return wonder_private.save_class(g,p,u); end if;$b$),
    ('dispatch(text,jsonb)', $a$'groups',coalesce((select jsonb_agg(to_jsonb(x) order by x.kind,x.name$a$,
      $b$'class_instructors',coalesce((select jsonb_agg(jsonb_build_object('id',v.member_id,'name',v.name) order by v.name,v.member_id)
        from monc_access.teachers v where v.member_id is not null and not exists(
          select from wonder_private.reviewers r where r.program_id=gid and r.member_id=v.member_id
        )),'[]'),
    'groups',coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object('teachers',coalesce((
        select jsonb_agg(jsonb_build_object('id',t.member_id,'name',coalesce(r.display_name,v.name,m.name)) order by t.member_id)
        from wonder_private.class_teachers t join public.members m on m.id=t.member_id
        left join monc_access.teachers v on v.member_id=t.member_id
        left join wonder_private.reviewers r on r.program_id=x.program_id and r.member_id=t.member_id
        where t.group_id=x.id),'[]')) order by x.kind,x.name$b$),
    ('dispatch(text,jsonb)', $a$from wonder_private.groups where program_id=g.id and teacher=u$a$,
      $b$from wonder_private.groups cg where cg.program_id=g.id and (cg.teacher=u or wonder_private.teaches(cg.id,u))$b$),
    ('dispatch(text,jsonb)', 'adm or gr.teacher=u', 'adm or wonder_private.teaches(gr.id,u)'),
    ('class_training(text,jsonb)', 'adm or x.teacher=u', 'adm or wonder_private.teaches(x.id,u)'),
    ('class_training(text,jsonb)', 'gr.teacher is not distinct from u', 'wonder_private.teaches(gr.id,u)'),
    ('daily_feed(text,jsonb)', 'public.is_admin() or g.teacher=u', 'public.is_admin() or wonder_private.teaches(g.id,u)'),
    ('training_records(text,jsonb,uuid)', 'gr.id=a.class_id and gr.teacher=u', 'gr.id=a.class_id and wonder_private.teaches(gr.id,u)'),
    ('video_action(text,jsonb,uuid)', 'id=a.class_id and teacher=u', 'id=a.class_id and wonder_private.teaches(a.class_id,u)'),
    ('decision(text,jsonb,uuid)', 'if gr.teacher is not null then insert into academy_private.staff values(course,gr.teacher) on conflict do nothing; end if;',
      'perform wonder_private.add_class_staff(gr.id,course);'),
    ('week_plan(text,jsonb)', 'if grp.teacher is not null then insert into academy_private.staff values(grp.course_id,grp.teacher) on conflict do nothing; end if;',
      'perform wonder_private.add_class_staff(grp.id,grp.course_id);')
  ) as patches(signature,needle,replacement) loop
    src:=pg_get_functiondef(('wonder_private.'||patch.signature)::regprocedure);
    if array_length(string_to_array(src,patch.needle),1) is distinct from 2 then
      raise exception '담당 강사 변경 전 함수 확인 필요 % %',patch.signature,patch.needle;
    end if;
    execute replace(src,patch.needle,patch.replacement);
  end loop;
end $$;
commit;
