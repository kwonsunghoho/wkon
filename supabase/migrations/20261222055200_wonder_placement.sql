-- 합격자 관리용 번호와 가배정을 실제 수강 정보와 분리한다.
begin;
set local lock_timeout='3s';

create table wonder_private.placements (
  app_id uuid primary key references wonder_private.applications on delete cascade,
  program_id uuid not null references wonder_private.programs on delete cascade,
  seq int not null check (seq>0),
  planned uuid references wonder_private.groups on delete set null,
  unique(program_id,seq)
);
alter table wonder_private.placements enable row level security;
revoke all on wonder_private.placements from public,anon,authenticated;

-- 첫 편성 시 가나다순, 동명이인은 지원번호순. 이후에는 빈 번호를 채우지 않는다.
create function wonder_private.number_selected(gid uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform 1 from wonder_private.programs where id=gid for update;
  insert into wonder_private.placements(app_id,program_id,seq)
    select a.id,gid,(select coalesce(max(seq),0) from wonder_private.placements where program_id=gid)
      + row_number() over(order by regexp_replace(normalize(a.draft->>'name'),'[[:space:]]','','g') collate "C",a.number,a.id)
    from wonder_private.applications a
    where a.program_id=gid and a.version>0 and a.final_result='passed'
      and not exists(select 1 from wonder_private.placements m where m.app_id=a.id);
end $$;
revoke all on function wonder_private.number_selected(uuid) from public,anon,authenticated;
select wonder_private.number_selected(id) from wonder_private.programs where slug='wonder-1';

-- 개별 배정·포기·합격 취소 때도 가배정만 해제한다. 합격 이력의 번호는 재사용하지 않는다.
create function wonder_private.sync_placement() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.final_result is distinct from 'passed' or new.reply='declined' or new.class_id is not null or new.enrollment_id is not null then
    update wonder_private.placements set planned=null where app_id=new.id and planned is not null;
    if new.class_id is not null and new.class_id is distinct from old.class_id and
      (select count(*) from wonder_private.applications where class_id=new.class_id) +
      (select count(*) from wonder_private.placements where planned=new.class_id) >
      (select capacity from wonder_private.groups where id=new.class_id) then
      raise exception '가배정과 정식 배정을 합하면 정원을 초과합니다.';
    end if;
  elsif old.final_result is distinct from 'passed' and exists(select 1 from wonder_private.placements where program_id=new.program_id) then
    perform wonder_private.number_selected(new.program_id);
  end if;
  return new;
end $$;
revoke all on function wonder_private.sync_placement() from public,anon,authenticated;
create trigger sync_placement after update of final_result,reply,class_id,enrollment_id on wonder_private.applications
  for each row execute function wonder_private.sync_placement();

-- 정원을 바꾸는 도중 다른 관리자가 먼저 가배정한 학생도 보호한다.
create function wonder_private.check_placement_capacity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.kind='class' and new.capacity>0 and new.capacity <
    (select count(*) from wonder_private.applications where class_id=new.id) +
    (select count(*) from wonder_private.placements where planned=new.id) then
    raise exception '정원이 가배정과 정식 배정 인원보다 적습니다.';
  end if;
  return new;
end $$;
revoke all on function wonder_private.check_placement_capacity() from public,anon,authenticated;
create trigger check_placement_capacity before update of capacity on wonder_private.groups
  for each row execute function wonder_private.check_placement_capacity();

create function wonder_private.placement(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=wonder_private.user_id();
  gid uuid:=(p->>'program')::uuid;
  act text:=p->>'action';
  target uuid:=(p->>'group')::uuid;
  allowed uuid[];
  ids uuid[];
  cap int;
  matched int;
  n int;
  aid uuid;
  first_cohort boolean;
begin
  if public.is_admin() is not true then raise exception '관리자만 반을 편성할 수 있습니다.' using errcode='42501'; end if;
  select slug='wonder-1' into strict first_cohort from wonder_private.programs where id=gid for update;
  select array_agg(g.id order by g.name) into allowed from wonder_private.groups g
    where g.program_id=gid and g.kind='class'
      and (not first_cohort or g.id in (select group_id from wonder_private.log_classes));
  if act='load' then
    perform wonder_private.number_selected(gid);
    return wonder_private.dispatch('desk',jsonb_build_object('program',gid)) ||
      jsonb_build_object('classes',coalesce(allowed,'{}'::uuid[]),'placements',coalesce((
        select jsonb_object_agg(m.app_id,jsonb_build_object('seq',m.seq,'planned',m.planned))
        from wonder_private.placements m join wonder_private.applications a on a.id=m.app_id
        where m.program_id=gid and a.final_result='passed'
      ),'{}'::jsonb));
  end if;
  if act is null or act not in ('plan','clear','confirm') or jsonb_typeof(p->'items') is distinct from 'array' then
    raise exception '배정할 학생을 확인해 주세요.';
  end if;
  select array_agg(i.id order by i.id),count(distinct i.id) into ids,n
    from jsonb_to_recordset(p->'items') as i(id uuid);
  if n=0 or n<>jsonb_array_length(p->'items') then raise exception '학생을 중복 없이 선택해 주세요.'; end if;
  if act<>'clear' then
    if (target=any(allowed)) is not true then raise exception '이 기수에서 사용할 반을 확인해 주세요.'; end if;
    select capacity into strict cap from wonder_private.groups where id=target for update;
    if act='confirm' and cap<=0 then raise exception '반 설정에서 정원을 먼저 저장해 주세요.'; end if;
  end if;
  -- 기수 잠금 뒤 선택 시점의 반과 현재 상태를 다시 대조한다. 하나라도 다르면 전체 취소한다.
  perform a.id from wonder_private.applications a join wonder_private.placements m on m.app_id=a.id
    join jsonb_to_recordset(p->'items') as i(id uuid,planned uuid) on a.id=i.id
    where a.program_id=gid and m.program_id=gid and a.version>0 and a.first_result='passed' and a.final_result='passed'
      and a.reply is distinct from 'declined' and a.class_id is null and a.enrollment_id is null
      and m.planned is not distinct from i.planned
      and (act<>'clear' or m.planned is not null)
      and (act<>'confirm' or m.planned is null or m.planned=target)
    order by a.id for update of a,m;
  get diagnostics matched = row_count;
  if matched<>n then raise exception '선발 또는 배정 상태가 달라졌습니다. 새로고침 후 다시 선택해 주세요.'; end if;
  if act<>'clear' and cap>0 and n+(
    select count(*) from wonder_private.applications a left join wonder_private.placements m on m.app_id=a.id
    where a.program_id=gid and (a.class_id=target or m.planned=target) and not (a.id=any(ids))
  )>cap then raise exception '가배정과 정식 배정을 합하면 정원을 초과합니다.'; end if;
  if act='confirm' then
    foreach aid in array ids loop
      perform wonder_private.decision('place_class',jsonb_build_object('app',aid,'group',target),actor);
    end loop;
  else
    update wonder_private.placements set planned=case when act='plan' then target end where app_id=any(ids);
  end if;
  return jsonb_build_object('count',n);
end $$;
revoke all on function wonder_private.placement(jsonb) from public,anon,authenticated;
grant execute on function wonder_private.placement(jsonb) to authenticated;
create function public.wonder_placement(p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select wonder_private.placement(p) $$;
revoke all on function public.wonder_placement(jsonb) from public,anon,authenticated;
grant execute on function public.wonder_placement(jsonb) to authenticated;
commit;
