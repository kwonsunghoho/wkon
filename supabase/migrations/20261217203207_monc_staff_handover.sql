-- 2-3. 직원의 공유 일정은 강의실 일정과 별도로 보존한다.
begin;
create table operations_private.shared_days(
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references operations_private.staff,
 day date not null, kind text not null check(kind in ('off','field','trip','early')),
 shift_from time not null default '13:00' check(shift_from between time '12:00' and time '13:00'),
 shift_to time generated always as (shift_from+interval '9 hours') stored,
 created_at timestamptz not null default now(), archived_at timestamptz
);
create unique index ops_shared_current on operations_private.shared_days(day,owner_id) where archived_at is null;
alter table operations_private.shared_days enable row level security;
revoke all on operations_private.shared_days from public,anon,authenticated,service_role;

-- 본인 일정만 등록·취소한다. 사유와 출퇴근 내역을 수집하지 않는다.
create function operations_private.share_day(who uuid,a text,p jsonb) returns void
language plpgsql set search_path='' as $$
declare d date; first_day date; last_day date; rec operations_private.shared_days;
begin
 if a='schedule_unshare' then
  update operations_private.shared_days set archived_at=now()
    where id=(p->>'id')::uuid and owner_id=who and archived_at is null returning * into rec;
  if rec.id is null then raise exception 'conflict' using errcode='40001';end if;
  insert into operations_private.history(target_id,kind,actor_id,action,after_data)
   values(rec.id,'shared_day',who,a,to_jsonb(rec));
  return;
 end if;
 first_day:=(p->>'start')::date; last_day:=(p->>'end')::date;
 if first_day is null or last_day is null or not isfinite(first_day) or not isfinite(last_day)
  or last_day<first_day or last_day-first_day>=366 then raise exception 'date_range';end if;
 if exists(select 1 from operations_private.shared_days s where s.owner_id=who and s.archived_at is null and s.day between first_day and last_day)
 then raise exception 'already_shared';end if;
 for d in select first_day+i from generate_series(0,last_day-first_day) g(i) loop
  insert into operations_private.shared_days(owner_id,day,kind,shift_from,created_at)
   values(who,d,p->>'kind',case when p->>'kind'='early' then coalesce((p->>'shift_from')::time,time '12:00') else time '13:00' end,now()) returning * into rec;
  insert into operations_private.history(target_id,kind,actor_id,action,after_data)
    values(rec.id,'shared_day',who,a,to_jsonb(rec));
 end loop;
end $$;

alter table operations_private.items add column review_since timestamptz;

-- 공유 화면에는 업무 원문이나 감점 내역을 싣지 않는다.
create function operations_private.team_calendar(who uuid,p jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Seoul')::date;
 lo date:=(p->>'start')::date; hi date:=(p->>'end')::date;
begin
 if lo is null or hi is null or not isfinite(lo) or not isfinite(hi) or hi<lo or hi-lo>370 then raise exception 'date_range';end if;
 return jsonb_build_object('today',today,
  'days',coalesce((select jsonb_agg(to_jsonb(s) order by s.day,s.created_at) from operations_private.shared_days s
    where s.archived_at is null and (s.day between lo and hi or s.day between today and today+7)),'[]'),
  'upcoming',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'date',e.date,'staff_ids',e.staff_ids,
    'title',e.title,'category',e.category,'start_time',e.start_time,'end_time',e.end_time,'revision',e.revision)
    order by e.date,e.start_time,e.id) from operations_private.schedule e where e.date between today and (case when p->>'full'='true' then today+365 else today+7 end) and e.archived_at is null),'[]'),
  'jobs',case when monc_access.allowed('work') then coalesce((select jsonb_agg(jsonb_build_object(
    'id',w.id,'title',w.title,'staff_id',r.responsible,'revision',w.revision,'status',w.status,
    'kind',r.kind,'weight',coalesce((to_jsonb(w)->>'weight')::int,1),'visibility',w.visibility,'other',case when r.kind='review' then w.assignee_id else w.reviewer_id end,
    'due',r.due_at-case when r.kind='task' then interval '1 minute' else interval '0' end,
    'late',r.due_at<=now(),'pending',exists(select 1 from operations_private.extensions x where x.item_id=w.id and x.decision is null))
    order by r.due_at,w.id) from operations_private.items w join operations_private.periods r on r.item_id=w.id and r.stopped is null
    where w.archived_at is null and operations_private.can_read(w,who)),'[]') else '[]'::jsonb end);
end $$;

-- 각 인계에서 종전 담당자의 구간을 닫되 기존 지연을 무효 처리하지 않는다.
-- 담당자는 기존 미래 기한을 유지한다. 검수자는 새로 맡은 시점부터 24시간을 사용한다.
do $patch$
declare f text;
begin
 f:=pg_get_functiondef('operations_private.plan_period(operations_private.items,timestamptz,boolean)'::regprocedure);
 if strpos(f,'then t.submitted_at+')=0 then raise exception '검수 기한 기준 확인 필요';end if;
 execute replace(f,'then t.submitted_at+','then coalesce(t.review_since,t.submitted_at)+');
 f:=pg_get_functiondef('operations_private.period_change()'::regprocedure);
 f:=replace(f,'changed:=(new.due_date','changed:=(old.status=''review'' and new.reviewer_id is distinct from old.reviewer_id) or (new.due_date');
 f:=replace(f,'if old.status=''review'' and new.status=''review'' and new.archived_at','if not changed and old.status=''review'' and new.status=''review'' and new.archived_at');
 f:=replace(f,'voided=voided or (new.status=old.status or','voided=voided or ((new.status=old.status and new.assignee_id=old.assignee_id and new.reviewer_id is not distinct from old.reviewer_id) or');
 f:=replace(f,'new.status<>old.status or new.assignee_id<>old.assignee_id);','new.status<>old.status or new.assignee_id<>old.assignee_id or new.reviewer_id is distinct from old.reviewer_id);');
 if strpos(f,'if not changed and old.status')=0 or strpos(f,'new.assignee_id=old.assignee_id')=0 or strpos(f,'changed:=(old.status')=0
 then raise exception '기존 담당 구간 확인 필요';end if;
 execute f;
end $patch$;
-- 검수자 인계 이후의 재제출은 다시 실제 제출일을 기준으로 계산한다.
create function operations_private.review_clock() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status<>'review' or old.status<>'review' then new.review_since:=null;end if;
 return new;
end $$;
create trigger ops_review_clock before update of status on operations_private.items
 for each row execute function operations_private.review_clock();

create function operations_private.transfer(who uuid,p jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
 src uuid:=(p->>'source')::uuid; dest uuid:=(p->>'target')::uuid;
 w operations_private.items; e operations_private.schedule;
 r operations_private.periods; x jsonb; snapshot jsonb; day_key date; revised timestamp;
 today date:=(now() at time zone 'Asia/Seoul')::date;
 rows jsonb:=p->'expected'; memo text:=trim(coalesce(p->>'note',''));
 moved uuid:=gen_random_uuid(); item uuid;
begin
 if not monc_access.allowed('work') or src is null or dest is null or src=dest or
   (who<>src and not monc_access.allowed('personnel')) or not monc_access.allowed('assign',dest)
   or not exists(select 1 from monc_access.active_staff s where s.id=dest and s.work and s.schedule)
 then raise exception 'forbidden' using errcode='42501';end if;
 if rows is null or jsonb_typeof(rows)<>'array' or jsonb_array_length(rows) not between 1 and 400 or
    jsonb_array_length(rows)<>(select count(distinct (v->>'id')::uuid) from jsonb_array_elements(rows) v)
 then raise exception 'selection_required';end if;
 if length(memo)>2000 then raise exception 'note_long';end if;
 for x in select value from jsonb_array_elements(rows) loop
   item:=(x->>'id')::uuid;
   if x->>'kind'='event' then
    select * into e from operations_private.schedule where id=item for update;
    if e.id is null or e.archived_at is not null or e.date<today or e.revision is distinct from (x->>'revision')::int
       or not (src=any(e.staff_ids)) or dest=any(e.staff_ids) then raise exception 'conflict' using errcode='40001';end if;
    day_key:=e.date;
    if exists(select 1 from operations_private.schedule t where t.date=e.date and t.archived_at is null and t.id<>item
      and dest=any(t.staff_ids) and (e.start_time is null or t.start_time is null or
       (e.start_time<coalesce(t.end_time,time '24:00') and t.start_time<coalesce(e.end_time,time '24:00'))))
    then raise exception 'time_conflict';end if;
    snapshot:=to_jsonb(e);
    update operations_private.schedule set staff_ids=array_replace(staff_ids,src,dest),revision=revision+1,updated_at=now()
     where id=item returning * into e;
    insert into operations_private.history(target_id,kind,actor_id,action,note,before_data,after_data)
     values(item,'schedule',who,'schedule_transfer',memo,snapshot,to_jsonb(e)||jsonb_build_object('handover',moved));
   elsif x->>'kind' in ('task','review') then
    select * into w from operations_private.items t where t.id=item and operations_private.can_read(t,who) for update;
    if w.id is null or w.type<>'task' or w.archived_at is not null or w.revision is distinct from (x->>'revision')::int
     then raise exception 'conflict' using errcode='40001';end if;
    select * into r from operations_private.periods k where k.item_id=item and k.stopped is null;
    if r.id is null or r.responsible<>src or r.kind<>x->>'kind' or dest=w.assignee_id or dest is not distinct from w.reviewer_id
      or not operations_private.scope_ok(dest,w.visibility) then raise exception 'forbidden' using errcode='42501';end if;
    if exists(select 1 from operations_private.extensions h where h.item_id=item and h.decision is null)
     then raise exception 'already_pending';end if;
    snapshot:=to_jsonb(w);
    if r.kind='review' then
     day_key:=((now()+interval '24 hours') at time zone 'Asia/Seoul')::date;
     update operations_private.items set status='review',reviewer_id=dest,review_since=now(),revision=revision+1,updated_at=now()
      where id=item returning * into w;
    else
     revised:=w.due_date+w.due_time;
     if r.due_at<=now() then
      revised:=nullif(x->>'new_due','')::timestamp;
      if revised is null or not isfinite(revised) or revised<=(now() at time zone 'Asia/Seoul') or date_trunc('minute',revised)<>revised
       then raise exception 'new_due_required';end if;
     end if;
     day_key:=revised::date;
     update operations_private.items set assignee_id=dest,status='todo',assigned_at=now(),first_opened_at=null,confirmed_at=null,
      due_date=revised::date,due_time=revised::time,revision=revision+1,updated_at=now()
      where id=item returning * into w;
    end if;
    insert into operations_private.history(target_id,kind,actor_id,action,note,before_data,after_data)
     values(item,'work',who,'work_handover',memo,snapshot,to_jsonb(w)||jsonb_build_object('handover',moved));
   else raise exception 'selection_required';end if;
   if exists(select 1 from operations_private.shared_days s where s.owner_id=dest and s.day=day_key
     and s.archived_at is null and s.kind in ('off','trip','field')) then raise exception 'staff_away';end if;
 end loop;
 return jsonb_build_object('ok',true,'count',jsonb_array_length(rows),'handover',moved);
end $$;

revoke all on function operations_private.transfer(uuid,jsonb), operations_private.share_day(uuid,text,jsonb),
 operations_private.team_calendar(uuid,jsonb),operations_private.review_clock() from public,anon,authenticated,service_role;
-- 기존 일정 권한과 쓰기 잠금, 요청 중복 방지 검사를 그대로 거친다.
do $patch$
declare f text:=pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure);
begin
 f:=replace(f,'elsif a=''schedule_list'' then',$new$
 elsif a='schedule_team' then return operations_private.team_calendar(actor.id,p);
 elsif a='schedule_log' then
  return jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
   'actor',h.actor_id,'at',h.created_at,'before',h.before_data->'staff_ids','after',h.after_data->'staff_ids','note',h.note)
    order by h.created_at desc) from operations_private.history h where h.target_id=(p->>'id')::uuid
    and h.kind='schedule' and h.action='schedule_transfer'),'[]'));
 elsif a='schedule_list' then$new$);
 f:=replace(f,'if a=''work_read'' then',$new$
 if a in ('schedule_share','schedule_unshare') then perform operations_private.share_day(actor.id,a,p);
 elsif a='schedule_transfer' then result:=operations_private.transfer(actor.id,p);
 elsif a='work_read' then$new$);
 f:=replace(f,'case when h.action=''work_extend'' then',$new$
 case when h.action='work_handover' then '인계 담당자 변경'
      when h.action='work_extend' then$new$);
 if strpos(f,'operations_private.transfer(actor.id,p)')=0 or strpos(f,'operations_private.team_calendar(actor.id,p)')=0
 or strpos(f,'work_handover')=0 then raise exception '2-2 기한 관리 적용 확인 필요';end if;
 execute f;
end $patch$;
commit;
notify pgrst,'reload schema';
