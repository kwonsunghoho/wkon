-- 운영 오류는 본문·파일명·주소를 받지 않는다. 같은 회원·작업·대상의 재시도는 한 건으로 본다.
create table monc_community.operation_alerts (
  actor_id uuid not null references auth.users(id) on delete cascade,
  kind text not null, scope_id uuid not null, stage text not null,
  failed_at timestamptz not null default now(), recovered_at timestamptz,
  primary key(actor_id,kind,scope_id)
);
alter table monc_community.operation_alerts enable row level security;
revoke all on monc_community.operation_alerts from public,anon,authenticated;
create index operation_alerts_time on monc_community.operation_alerts(failed_at);

create function public.report_operation(p_kind text,p_scope uuid,p_stage text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=monc_community.actor(auth.uid());
begin
  if p_kind is null or p_kind not in ('answer','post','comment','note','community','pdf')
    or p_stage is null or p_stage not in ('compress','video','attachment','save','open','ok') or p_scope is null
    then raise exception 'invalid_operation'; end if;
  if p_stage='ok' then
    update monc_community.operation_alerts set recovered_at=now()
      where actor_id=u and kind=p_kind and scope_id=p_scope and recovered_at is null;
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('operation:'||u::text,0));
  delete from monc_community.operation_alerts where failed_at<now()-interval '24 hours';
  if (select count(*) from monc_community.operation_alerts where actor_id=u)>=100
    and not exists(select 1 from monc_community.operation_alerts where actor_id=u and kind=p_kind and scope_id=p_scope)
    then return; end if;
  insert into monc_community.operation_alerts(actor_id,kind,scope_id,stage) values(u,p_kind,p_scope,p_stage)
    on conflict(actor_id,kind,scope_id) do update set stage=excluded.stage,failed_at=now(),recovered_at=null;
end $$;

create function public.admin_operation_alerts() returns table(kind text,stage text,unresolved bigint,recovered bigint,latest timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists(select 1 from public.members m where m.id=auth.uid() and m.is_owner and m.role='admin'
    and m.agreed_at is not null and m.terms_version='2026-10-05') then
    raise exception 'owner_required' using errcode='42501';
  end if;
  return query select a.kind,a.stage,count(*) filter(where recovered_at is null),count(*) filter(where recovered_at is not null),
    coalesce(max(failed_at) filter(where recovered_at is null),max(recovered_at))
    from monc_community.operation_alerts a where failed_at>=now()-interval '24 hours'
    group by a.kind,a.stage order by 3 desc,5 desc;
end $$;

-- 전체 피드백 기록은 유지하고, 마이페이지에는 최근 일주일의 미확인 항목만 노출한다.
alter table monc_community.room_notes add column read_at timestamptz;
create function public.my_study_today() returns table(
  room_id uuid,room_title text,task_id uuid,task_title text,slot text,due_at timestamptz,answer_id uuid,new_count bigint
) language sql stable security definer set search_path='' as $$
  with viewer as (
    select m.id from public.members m join monc_community.profiles p on p.user_id=m.id
    where m.id=(select monc_community.actor(auth.uid())) and m.terms_version='2026-10-05' and not p.blocked
  ), available as (
    select s.id as room_id,s.title as room_title,t.id as task_id,
      coalesce(nullif(t.title,''),nullif(parent.title,''),'과제 '||t.week_no) as task_title,
      case when parent.repetition->>'mode'='count' then t.slot_key||'회차'
        when t.parent_id is not null then to_char(t.opens_at at time zone 'Asia/Seoul','MM.DD')
        when t.repetition is not null then '기존 제출' end as slot,
      t.due_at,a.id as answer_id,
      s.status in ('open','closed') and t.deleted_at is null and parent.deleted_at is null and t.repetition is null
        and (t.opens_at is null or t.opens_at<=now()) and t.due_at>now()
        and t.due_at < (date_trunc('day',now() at time zone 'Asia/Seoul')+interval '1 day') at time zone 'Asia/Seoul' as due_today
    from viewer v join monc_community.study_members sm on sm.user_id=v.id
    join monc_community.studies s on s.id=sm.study_id and s.status in ('open','closed','ended')
    join monc_community.room_tasks t on t.study_id=s.id
    left join monc_community.room_tasks parent on parent.id=t.parent_id
    left join monc_community.room_answers a on a.task_id=t.id and a.user_id=v.id
  )
  select x.room_id,x.room_title,x.task_id,x.task_title,x.slot,x.due_at,x.answer_id,f.n
  from available x cross join lateral (
    select count(*) as n,max(n.created_at) as newest from monc_community.room_notes n
    join monc_community.profiles p on p.user_id=n.user_id
    where n.answer_id=x.answer_id and n.read_at is null and n.created_at>=now()-interval '7 days'
  ) f
  where (x.due_today and x.answer_id is null) or f.n>0
  order by (x.answer_id is not null),f.newest desc,x.due_at,x.task_id;
$$;

-- 표시 후 추가된 피드백은 읽음 처리하지 않는다.
create function public.read_study_feedback(p_answer uuid,p_count integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare u uuid:=monc_community.actor(auth.uid()); room uuid;
begin
  select t.study_id into room from monc_community.room_answers a join monc_community.room_tasks t on t.id=a.task_id
    where a.id=p_answer and a.user_id=u;
  if room is null or monc_community.room_access(room,u,false)='observer' then return false; end if;
  with visible as (
    select n.id from monc_community.room_notes n join monc_community.profiles p on p.user_id=n.user_id where n.answer_id=p_answer
  )
  update monc_community.room_notes n set read_at=now()
    where n.id in (select id from visible) and n.read_at is null and (select count(*) from visible)=p_count;
  return found;
end $$;

revoke all on function public.report_operation(text,uuid,text),public.admin_operation_alerts(),public.my_study_today(),public.read_study_feedback(uuid,integer) from public,anon;
grant execute on function public.report_operation(text,uuid,text),public.admin_operation_alerts(),public.my_study_today(),public.read_study_feedback(uuid,integer) to authenticated;
