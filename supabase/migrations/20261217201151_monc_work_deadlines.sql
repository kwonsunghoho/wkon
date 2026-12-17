-- 업무 2-2. 한국 시간으로 마감 분이 끝나는 순간부터 지연을 계산한다.
begin;
create table operations_private.periods(
 id uuid primary key default gen_random_uuid(),item_id uuid not null references operations_private.items,
 responsible uuid not null references operations_private.staff,kind text not null check(kind in ('task','review')),
 started timestamptz not null, due_at timestamptz not null, stopped timestamptz, voided boolean not null default false
);
create unique index ops_period_current on operations_private.periods(item_id) where stopped is null;
create index ops_period_work on operations_private.periods(item_id,responsible);
create table operations_private.extensions(
 id uuid primary key default gen_random_uuid(),period_id uuid not null references operations_private.periods,
 item_id uuid not null references operations_private.items,asked_at timestamptz not null default now(),
 proposed timestamptz not null,previous timestamptz not null,reason text not null,
 decision text check(decision in ('approved','denied','cancelled')),decided_at timestamptz,decided_by uuid references operations_private.staff
);
create unique index ops_pending on operations_private.extensions(item_id) where decision is null;
create index ops_request_period on operations_private.extensions(period_id);
create table operations_private.reminders(
 id uuid primary key default gen_random_uuid(),period_id uuid references operations_private.periods,
 recipient uuid not null references operations_private.staff,kind text not null,
 available timestamptz not null,until_at timestamptz,read_at timestamptz,withdrawn boolean not null default false
);
create index ops_feed on operations_private.reminders(recipient,available desc) where not withdrawn;
create index ops_feed_period on operations_private.reminders(period_id) where not withdrawn;
alter table operations_private.periods enable row level security;
alter table operations_private.extensions enable row level security;
alter table operations_private.reminders enable row level security;
revoke all on operations_private.periods,operations_private.extensions,operations_private.reminders from public,anon,authenticated,service_role;

create function operations_private.delivery(t timestamptz) returns timestamptz
language sql immutable strict set search_path='' as $$
 select (case when d::time<time '12:00' then d::date+time '12:00'
       when d::time>=time '22:00' then (d::date+1)+time '12:00' else d end) at time zone 'Asia/Seoul'
 from (select t at time zone 'Asia/Seoul' d) k;
$$;
create function operations_private.deduction(deadline timestamptz,at_time timestamptz) returns integer
language sql immutable strict set search_path='' as $$
 select case when at_time<deadline then 0
  when at_time<deadline+interval '24 hours' then 1
  when at_time<deadline+interval '72 hours' then 2
  when at_time<deadline+interval '168 hours' then 3 else 5 end;
$$;

-- 알림은 작성할 때 미리 예약한다. 인트라넷은 게시 시각이 지난 행만 표시한다.
create function operations_private.plan_period(t operations_private.items, since_at timestamptz, initial boolean)
returns void language plpgsql set search_path='' as $$
declare
 r operations_private.periods;
 checking boolean:=t.status='review';
 cutoff timestamptz:=case when checking then t.submitted_at+interval '24 hours'
     else ((t.due_date+t.due_time) at time zone 'Asia/Seoul')+interval '1 minute' end;
 who uuid:=case when checking then t.reviewer_id else t.assignee_id end;
begin
 if t.status='done' or t.archived_at is not null or cutoff is null or who is null then return;end if;
 insert into operations_private.periods(item_id,responsible,kind,started,due_at)
 values(t.id,who,case when checking then 'review' else 'task' end,since_at,cutoff) returning * into r;
 if initial then
  insert into operations_private.reminders(period_id,recipient,kind,available)
  values(r.id,who,case when checking then 'review' when t.status='rejected' then 'redo' else 'assigned' end,operations_private.delivery(since_at));
 end if;
 if not checking then
  if t.confirmed_at is null and t.status='todo' then
   insert into operations_private.reminders(period_id,recipient,kind,available)
   values(r.id,who,'unconfirmed',operations_private.delivery(coalesce(t.assigned_at,t.created_at)+interval '24 hours'));
  end if;
  insert into operations_private.reminders(period_id,recipient,kind,available,until_at)
  select r.id,who,k,operations_private.delivery(at_time),cutoff
  from (values ('day',cutoff-interval '24 hours 1 minute'),('hour',cutoff-interval '61 minutes')) h(k,at_time)
  where at_time>=since_at and operations_private.delivery(at_time)<cutoff;
 end if;
 insert into operations_private.reminders(period_id,recipient,kind,available)
 values(r.id,who,case when checking then 'review_late' else 'late' end,operations_private.delivery(cutoff));
 insert into operations_private.reminders(period_id,recipient,kind,available)
 select r.id,s.id,'escalate',operations_private.delivery(cutoff+interval '24 hours')
 from monc_access.active_staff s join public.members m on m.id=s.member_id
 where s.work and m.is_owner and m.role='admin' and s.id<>who;
end $$;

-- 제출 시 담당자의 시계를 멈춘 뒤 검수 기한을 시작한다. 반려는 새 기한으로 새 구간을 만든다.
create function operations_private.period_change() returns trigger language plpgsql set search_path='' as $$
declare r operations_private.periods; changed boolean; reset_clock boolean;
begin
 if new.type<>'task' then return new;end if;
 if tg_op='INSERT' then perform operations_private.plan_period(new,now(),true);return new;end if;
 if new.confirmed_at is not null and old.confirmed_at is null then
  update operations_private.reminders a set withdrawn=true from operations_private.periods p
   where p.item_id=new.id and p.stopped is null and p.id=a.period_id and a.kind in ('unconfirmed','assigned');
 end if;
 changed:=(new.due_date,new.due_time,new.assignee_id) is distinct from (old.due_date,old.due_time,old.assignee_id);
 if old.status='review' and new.status='review' and new.archived_at is not distinct from old.archived_at then return new;end if;
 reset_clock:=changed or (new.archived_at is null)<>(old.archived_at is null)
   or (new.status<>old.status and (new.status in ('review','rejected','done','todo') or old.status='review'));
 if not reset_clock then return new;end if;
 select * into r from operations_private.periods where item_id=new.id and stopped is null;
 if r.id is not null then
  update operations_private.periods set stopped=now(),
   voided=voided or (new.status=old.status or (new.archived_at is not null and new.status<>'done'))
   where id=r.id;
  update operations_private.reminders set withdrawn=true where period_id=r.id
   and kind not in ('extension','approved','denied');
  if new.status=old.status or now()<r.due_at then
   update operations_private.extensions set decision='cancelled',decided_at=now() where period_id=r.id and decision is null;
   update operations_private.reminders set withdrawn=true where period_id=r.id and kind='extension';
  end if;
 end if;
 perform operations_private.plan_period(new,now(),new.status<>old.status or new.assignee_id<>old.assignee_id);
 return new;
end $$;
create trigger ops_period_change after insert or update of status,assignee_id,due_date,due_time,confirmed_at,archived_at
 on operations_private.items for each row execute function operations_private.period_change();

-- 기존 업무에 과거 시점의 감점을 소급하지 않는다.
do $$ declare t operations_private.items;
begin
 for t in select * from operations_private.items i where i.type='task' and i.status<>'done' and i.archived_at is null loop
  perform operations_private.plan_period(t,now(),false);
 end loop;
 update operations_private.periods set voided=true where due_at<started;
 update operations_private.reminders a set withdrawn=true from operations_private.periods r where r.voided and r.id=a.period_id;
 update operations_private.reminders set available=operations_private.delivery(now()) where available<now();
end $$;

create function operations_private.inbox(who uuid) returns table(
 id uuid,item_id uuid,title text,kind text,available timestamptz,read_at timestamptz
) language sql stable set search_path='' as $$
 select a.id,t.id,t.title,a.kind,a.available,a.read_at from operations_private.reminders a
 join operations_private.periods r on r.id=a.period_id join operations_private.items t on t.id=r.item_id
 where a.recipient=who and not a.withdrawn and a.available<=now() and (a.until_at is null or now()<a.until_at)
 and operations_private.can_read(t,who) and (a.kind<>'escalate' or monc_access.owner_staff())
 and (a.kind not in ('escalate','late') or not exists(
  select 1 from operations_private.extensions e where e.period_id=r.id and e.decision is null and e.asked_at<e.previous))
 and (a.kind<>'day' or not exists(select 1 from operations_private.reminders b where b.period_id=r.id and b.kind='hour'
  and not b.withdrawn and b.available<=now()))
 order by a.available desc,a.id;
$$;

-- 업무별 한 사람·한 역할에는 가장 큰 지연 구간 하나만 적용한다. 감점 정보는 공용 이력에 쓰지 않는다.
create function operations_private.deadline_info(t operations_private.items,who uuid,manager boolean)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('pending',(
   select jsonb_build_object('id',e.id,'proposed',e.proposed-interval '1 minute','reason',e.reason,
    'requested',e.asked_at,'held',e.asked_at<e.previous,'current',r.stopped is null)
   from operations_private.extensions e join operations_private.periods r on r.id=e.period_id
   where e.item_id=t.id and e.decision is null),
  'penalties',coalesce((select jsonb_agg(to_jsonb(y)) from (
    select r.responsible,r.kind,max(case when exists(select 1 from operations_private.extensions e
      where e.period_id=r.id and e.decision is null and e.asked_at<e.previous) then 0
      else operations_private.deduction(r.due_at,coalesce(r.stopped,now())) end) points
    from operations_private.periods r where r.item_id=t.id and not r.voided
      and (manager or r.responsible=who) group by r.responsible,r.kind
   ) y where y.points>0),'[]'::jsonb));
$$;
create function operations_private.change_deadline(a text,p jsonb,who uuid)
returns void language plpgsql set search_path='' as $$
declare w operations_private.items; r operations_private.periods; e operations_private.extensions;
 new_deadline timestamp; explanation text:=trim(coalesce(p->>'note','')); entry text; snapshot jsonb;
begin
 select * into w from operations_private.items i where i.id=(p->>'id')::uuid and operations_private.can_read(i,who) for update;
 if w.id is null or w.type<>'task' then raise exception 'not_found';end if;
 if w.revision is distinct from (p->>'revision')::int then raise exception 'conflict' using errcode='40001';end if;
 if length(explanation)>2000 then raise exception 'note_long';end if;
 snapshot:=to_jsonb(w);
 select * into e from operations_private.extensions x where x.item_id=w.id and x.decision is null;
 if a='work_extend' then
   if w.assignee_id<>who or w.archived_at is not null or w.status not in ('todo','doing','rejected')
      or w.author_id is null then raise exception 'forbidden' using errcode='42501'; end if;
   if e.id is not null then raise exception 'already_pending';end if;
   select * into r from operations_private.periods where item_id=w.id and stopped is null and kind='task';
   new_deadline:=nullif(p->>'due_date','')::date+nullif(p->>'due_time','')::time;
   if r.id is null or new_deadline is null or not isfinite(new_deadline) or
    (new_deadline at time zone 'Asia/Seoul')<=now() or new_deadline<=w.due_date+w.due_time
    or date_trunc('minute',new_deadline)<>new_deadline then raise exception 'later_required';end if;
   insert into operations_private.extensions(period_id,item_id,previous,proposed,reason)
    values(r.id,w.id,r.due_at,(new_deadline at time zone 'Asia/Seoul')+interval '1 minute',explanation);
   insert into operations_private.reminders(period_id,recipient,kind,available)
    values(r.id,w.author_id,'extension',operations_private.delivery(now()));
   entry:='요청 마감 · '||to_char(new_deadline,'YYYY-MM-DD HH24:MI');
 else
   if who is distinct from w.author_id then raise exception 'forbidden' using errcode='42501'; end if;
   if e.id is null or e.id is distinct from (p->>'extension_id')::uuid then raise exception 'conflict';end if;
   select * into r from operations_private.periods where id=e.period_id;
   update operations_private.extensions set decision=case when a='work_extend_yes' then 'approved' else 'denied' end,
    decided_at=now(),decided_by=who where id=e.id;
   update operations_private.reminders set withdrawn=true where period_id=r.id and kind='extension';
   if a='work_extend_yes' then
     new_deadline:=(e.proposed at time zone 'Asia/Seoul')-interval '1 minute';
     if r.stopped is null or (w.status in ('review','done') and not exists(
       select 1 from operations_private.periods b where b.item_id=w.id and b.kind='task' and b.started>r.started)) then
       w.due_date:=new_deadline::date;w.due_time:=new_deadline::time;
     end if;
     if r.stopped is not null then update operations_private.periods set due_at=e.proposed where id=r.id;end if;
     entry:='승인 마감 · '||to_char(new_deadline,'YYYY-MM-DD HH24:MI');
   else
     update operations_private.reminders set available=operations_private.delivery(now())
       where period_id=r.id and kind in ('late','escalate') and available<=now() and e.asked_at<e.previous;
     entry:='기존 마감 유지';
   end if;
   insert into operations_private.reminders(period_id,recipient,kind,available)
    values(r.id,r.responsible,case when a='work_extend_yes' then 'approved' else 'denied' end,operations_private.delivery(now()));
 end if;
 update operations_private.items set due_date=w.due_date,due_time=w.due_time,revision=revision+1,updated_at=now()
 where id=w.id returning * into w;
 insert into operations_private.history(target_id,kind,actor_id,action,note,before_data,after_data)
 values(w.id,'work',who,a,concat_ws(chr(10),entry,nullif(explanation,'')),snapshot,to_jsonb(w));
end $$;
revoke all on function operations_private.delivery(timestamptz), operations_private.deduction(timestamptz,timestamptz),
 operations_private.plan_period(operations_private.items,timestamptz,boolean), operations_private.period_change(),
 operations_private.inbox(uuid), operations_private.deadline_info(operations_private.items,uuid,boolean),
 operations_private.change_deadline(text,jsonb,uuid) from public,anon,authenticated,service_role;

-- 기존 RPC의 동의·업무 권한 검사와 요청 식별자, 잠금, 재시도 처리를 공유한다.
do $patch$
declare def text:=replace(pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure),E'\r\n',E'\n');
begin
 if strpos(def,'operations_private.can_read')=0 or strpos(def,'if a=''staff_save'' then')=0
 or strpos(def,'elsif a=''work_list'' then')=0 then raise exception '업무 2-1 적용 확인 필요';end if;
 def:=replace(def,'elsif a=''work_list'' then',$new$
 elsif a='work_inbox' then
   return jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(f) order by f.available desc,f.id)
     from operations_private.inbox(actor.id) f),'[]'));
 elsif a='work_list' then$new$);
 def:=replace(def,'return jsonb_build_object(''item'',to_jsonb(w),',$new$
 return jsonb_build_object('timing',operations_private.deadline_info(w,actor.id,adm),'item',to_jsonb(w),$new$);
 def:=replace(def,'jsonb_agg(to_jsonb(t) order by t.updated_at desc)', $new$
 jsonb_agg(to_jsonb(t)||jsonb_build_object('extension_pending',exists(
   select 1 from operations_private.extensions ex where ex.item_id=t.id and ex.decision is null))
   order by t.updated_at desc)$new$);
 def:=replace(def,'case when h.action=''work_confirm'' then', $new$
 case when h.action='work_extend' then '기한 연장 요청'
      when h.action='work_extend_yes' then '기한 연장 승인'
      when h.action='work_extend_no' then '기한 연장 반려'
      when h.action='work_confirm' then$new$);
 def:=replace(def,'if a=''staff_save'' then',$new$
 if a='work_read' then
   update operations_private.reminders set read_at=now() where recipient=actor.id and read_at is null
    and id in (select f.id from operations_private.inbox(actor.id) f where f.id=(p->>'id')::uuid);
 elsif a in ('work_extend','work_extend_yes','work_extend_no') then
   perform operations_private.change_deadline(a,p,actor.id);
 elsif a='staff_save' then$new$);
 def:=replace(def,'if w.visibility<>scope_key then',$new$
 if w.type='task' and w.confirmed_at is not null and
   (w.due_date,w.due_time) is distinct from (nullif(p->>'due_date','')::date,deadline)
 then raise exception 'deadline_locked';end if;
 if w.type='task' and ((w.due_date,w.due_time) is distinct from (nullif(p->>'due_date','')::date,deadline)
    or assigned[1]<>w.assignee_id) and (exists(select 1 from operations_private.extensions ex where ex.item_id=w.id and ex.decision is null)
     or exists(select 1 from operations_private.periods k where k.item_id=w.id and k.stopped is null and k.due_at<=now()))
 then raise exception 'deadline_locked';end if;
 if w.visibility<>scope_key then$new$);
 if strpos(def,'extension_pending')=0 or strpos(def,'operations_private.deadline_info')=0 or strpos(def,'operations_private.change_deadline')=0
    or strpos(def,'assigned[1]<>w.assignee_id')=0 then raise exception '업무 기한 구간 확인 필요';end if;
 execute def;
end $patch$;
commit;
notify pgrst,'reload schema';
