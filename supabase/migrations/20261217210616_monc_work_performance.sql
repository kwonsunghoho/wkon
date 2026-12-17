-- 2-5. 성과 인정과 등록 실적은 실제 결제 처리와 분리한다.
begin;
create table operations_private.recognition(
 item_id uuid primary key references operations_private.items,staff_id uuid not null references operations_private.staff,
 approver uuid not null references operations_private.staff,approved_at timestamptz not null default now()
);
create table operations_private.sales(
 id uuid primary key default gen_random_uuid(),receipt text not null unique check(receipt ~ '^[A-Z0-9_-]{3,80}$'),
 counselor uuid not null references operations_private.staff,months smallint not null check(months in(6,12)),
 sold_on date not null,amount bigint not null check(amount between 1 and 1000000000),refunded bigint not null default 0,
 author_id uuid not null references operations_private.staff, created_at timestamptz not null default now(),
 revision int not null default 0,check(refunded between 0 and amount)
);
create table operations_private.refund_log(
 id uuid primary key default gen_random_uuid(),sale_id uuid not null references operations_private.sales,
 amount bigint not null check(amount>0),recorded_by uuid not null references operations_private.staff,
 created_at timestamptz not null default now()
);
create table operations_private.daily(
 day date not null primary key,created_at timestamptz not null default now(),summary jsonb not null
);
do $$ declare k text;begin
 foreach k in array array['recognition','sales','refund_log','daily'] loop
  execute format('alter table operations_private.%I enable row level security',k);
  execute format('revoke all on operations_private.%I from anon,authenticated,public,service_role',k);
 end loop;
end $$;

-- 기한이 지난 제출은 기본점수를 얻지 못한다. 이전 인계 담당자의 지연을 새 담당자에게 넘기지 않는다.
create function operations_private.metrics(lo date,hi date)
returns table(staff_id uuid,completed int,ongoing int,waiting int,checking int,late int,task_points int,
 sale_points int,deduct int,registrations int,revenue bigint,score int,rate int,late_rate int,repeat_late text[])
language sql stable set search_path='' as $$
with bounds as (select lo::timestamp at time zone 'Asia/Seoul' l,(hi+1)::timestamp at time zone 'Asia/Seoul' h),
periods as (
 select r.*,r.due_at-case when r.kind='task' then interval '1 minute' else interval '0' end due_label,case when exists(select 1 from operations_private.extensions e where e.period_id=r.id and e.decision is null and e.asked_at<e.previous)
   then 0 else operations_private.deduction(r.due_at,coalesce(r.stopped,now())) end charge
 from operations_private.periods r where not r.voided
), scored as (
 select i.id,i.assignee_id,i.weight,i.voluntary,i.completed_at,
 row_number() over(partition by i.assignee_id,i.due_date,lower(regexp_replace(i.title,'[[:space:]]+','','g'))
                   order by i.completed_at,i.id) seq
 from operations_private.items i where i.type='task' and i.status='done' and i.credit_root is null
 and i.assigned_at is not null
 and (not i.voluntary or exists(select 1 from operations_private.recognition a where a.item_id=i.id and a.staff_id=i.assignee_id))
 and not exists(select 1 from periods r where r.item_id=i.id and r.responsible=i.assignee_id and r.kind='task'
      and (r.charge>0 or (r.stopped>=r.due_at and exists(select 1 from operations_private.extensions e where e.period_id=r.id and e.decision is null))))
), penalties as (
 select r.item_id,r.responsible,r.kind,max(r.charge) charge,min(r.due_label) penalty_at
 from periods r where r.charge>0 group by r.item_id,r.responsible,r.kind
), team as (
 select s.id from operations_private.staff s,bounds b
 where (s.active and s.work and s.member_id is not null) or exists(select 1 from operations_private.items t
 where t.assignee_id=s.id and t.completed_at>=b.l and t.completed_at<b.h) or exists(
 select 1 from penalties k where k.responsible=s.id and k.penalty_at>=b.l and k.penalty_at<b.h)
 or exists(select 1 from operations_private.sales x where x.counselor=s.id and x.sold_on between lo and hi)
), stats as (
 select t.id,
 (select count(*)::int from operations_private.items i where i.type='task' and i.assignee_id=t.id and i.status='done' and i.completed_at>=b.l and i.completed_at<b.h) done,
 (select count(*)::int from operations_private.items i where i.type='task' and i.assignee_id=t.id and i.status='doing' and i.archived_at is null and i.created_at<b.h) doing,
 (select count(*)::int from operations_private.items i where i.type='task' and i.assignee_id=t.id and i.status in ('todo','rejected') and i.archived_at is null and i.created_at<b.h) todo,
 (select count(*)::int from operations_private.items i where i.type='task' and i.reviewer_id=t.id and i.status='review' and i.archived_at is null and i.submitted_at<b.h) checking,
 (select count(*)::int from penalties k where k.responsible=t.id and k.penalty_at>=b.l and k.penalty_at<b.h) late,
 (select count(distinct (p.item_id,p.kind))::int from periods p where p.responsible=t.id and p.due_label>=b.l and p.due_label<b.h) obligations,
 (select coalesce(sum(s.weight),0)::int from scored s where s.seq=1 and s.assignee_id=t.id and s.completed_at>=b.l and s.completed_at<b.h) tasks,
 (select coalesce(sum(case when x.months=6 then 7 else 9 end),0)::int from operations_private.sales x where x.counselor=t.id and x.sold_on between lo and hi and x.amount>x.refunded) sales,
 (select coalesce(sum(k.charge),0)::int from penalties k where k.responsible=t.id and k.penalty_at>=b.l and k.penalty_at<b.h) charge,
 (select count(*)::int from operations_private.sales x where x.counselor=t.id and x.sold_on between lo and hi and x.amount>x.refunded) registrations,
 (select coalesce(sum(x.amount-x.refunded),0)::bigint from operations_private.sales x where x.counselor=t.id and x.sold_on between lo and hi) revenue,
 array(select i.title from penalties k join operations_private.items i on i.id=k.item_id where k.responsible=t.id
    and k.penalty_at>=b.l and k.penalty_at<b.h and i.visibility='team'
    group by i.title having count(*)>=2 order by i.title) repeats
 from team t cross join bounds b
)
select s.id,s.done,s.doing,s.todo,s.checking,s.late,s.tasks,s.sales,s.charge,s.registrations,s.revenue,
 s.tasks+s.sales-s.charge,round(100.0*s.done/nullif(s.done+s.doing+s.todo,0))::int,
 round(100.0*s.late/nullif(s.obligations,0))::int,s.repeats from stats s;
$$;

create function operations_private.close_day() returns boolean language plpgsql set search_path='' as $$
declare d date:=((now() at time zone 'Asia/Seoul')-interval '22 hours')::date;
begin
 perform pg_advisory_xact_lock(hashtextextended('monc-operations-write',0));
 insert into operations_private.daily(day,created_at,summary)
 select d,now(),coalesce(jsonb_agg(to_jsonb(x)),'[]') from operations_private.metrics(d,d) x on conflict(day) do nothing;
 return found;
end $$;

create function operations_private.report(who uuid,p jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare
 d date:=coalesce((p->>'day')::date,(now() at time zone 'Asia/Seoul')::date);
 span text:=coalesce(p->>'span','month');lo date;hi date; captured timestamptz; raw jsonb;
 manager boolean:=monc_access.allowed('mvp'); finance boolean:=monc_access.allowed('finance');
begin
 if not isfinite(d) or span not in ('day','week','month') then raise exception 'date_range';end if;
 lo:=case span when 'week' then d-((extract(dow from d)::integer+5)%7) when 'month' then date_trunc('month',d)::date else d end;
 hi:=case span when 'week' then lo+6 when 'month' then (lo+interval '1 month - 1 day')::date else d end;
 if span='day' then select created_at,summary into captured,raw from operations_private.daily where day=d;end if;
 if raw is null then select coalesce(jsonb_agg(to_jsonb(z)),'[]') into raw from operations_private.metrics(lo,hi) z;end if;
 return jsonb_build_object('lo',lo,'hi',hi,'captured',captured,'rows',(
  select coalesce(jsonb_agg(case when manager or z->>'staff_id'=who::text then
    case when finance then z else z-'revenue' end
   else jsonb_build_object('staff_id',z->'staff_id','rate',z->'rate') end order by z->>'staff_id'),'[]')
   from jsonb_array_elements(raw) z),
  'mvp',case when span='month' then (select coalesce(jsonb_agg(z->'staff_id'),'[]') from jsonb_array_elements(raw) z
    where (z->>'score')::int>0 and (z->>'score')::int=(select max((v->>'score')::int) from jsonb_array_elements(raw) v)) else '[]'::jsonb end,
  'pending',case when manager then (select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'title',i.title,'staff_id',i.assignee_id,
    'weight',i.weight,'revision',i.revision,'completed_at',i.completed_at) order by i.completed_at desc),'[]')
    from operations_private.items i where i.voluntary and i.type='task' and i.status='done'
    and i.completed_at>=(lo::timestamp at time zone 'Asia/Seoul') and i.completed_at<((hi+1)::timestamp at time zone 'Asia/Seoul')
    and i.credit_root is null and operations_private.can_read(i,who)
    and not exists(select 1 from operations_private.recognition z where z.item_id=i.id)) else '[]'::jsonb end,
  'sales',case when finance then (select coalesce(jsonb_agg(to_jsonb(s) order by s.sold_on desc,s.created_at desc),'[]')
   from operations_private.sales s where s.sold_on between lo and hi) else '[]'::jsonb end);
end $$;
create function operations_private.record_performance(a text,p jsonb,who uuid)
returns jsonb language plpgsql set search_path='' as $$
declare s operations_private.sales; w operations_private.items; delta bigint:=(p->>'amount')::bigint;
begin
 if a='work_recognize' then
  if not monc_access.allowed('mvp') then raise exception 'forbidden' using errcode='42501';end if;
  select * into w from operations_private.items i where i.id=(p->>'id')::uuid and operations_private.can_read(i,who) for update;
  if w.id is null or not w.voluntary or w.status<>'done' or w.credit_root is not null or w.revision is distinct from (p->>'revision')::int
     then raise exception 'conflict';end if;
  insert into operations_private.recognition(item_id,staff_id,approver,approved_at) values(w.id,w.assignee_id,who,now())
    on conflict(item_id) do nothing;
  if found then
    insert into operations_private.history(target_id,kind,actor_id,action) values(w.id,'work',who,a);
  end if;
  return '{"ok":true}';
 end if;
 if not monc_access.allowed('finance') then raise exception 'forbidden' using errcode='42501';end if;
 if a='work_sale' then
  if not exists(select 1 from monc_access.active_staff b join monc_access.grants g on g.staff_id=b.id and g.member_id=b.member_id
   where b.id=(p->>'counselor')::uuid and b.work and g.capability='consult' and g.granted_at<=now()
   and g.revoked_at is null and (g.expires_at is null or g.expires_at>now()))
   then raise exception 'counselor_required';end if;
  if (p->>'months')::int not in (6,12) or (p->>'sold_on')::date>(now() at time zone 'Asia/Seoul')::date
   or not isfinite((p->>'sold_on')::date) or delta<=0 then raise exception 'sale_invalid';end if;
  insert into operations_private.sales(receipt,counselor,months,sold_on,amount,author_id,created_at)
   values(upper(trim(p->>'receipt')),(p->>'counselor')::uuid,(p->>'months')::int,(p->>'sold_on')::date,delta,who,now())
   on conflict(receipt) do nothing returning * into s;
  if not found then raise exception 'duplicate_sale';end if;
 elsif a='work_refund' then
  select * into s from operations_private.sales where id=(p->>'id')::uuid for update;
  if s.id is null or s.revision is distinct from (p->>'revision')::int then raise exception 'conflict';end if;
  if delta is null or delta<=0 or delta>s.amount-s.refunded then raise exception 'refund_invalid';end if;
  insert into operations_private.refund_log(sale_id,amount,recorded_by,created_at) values(s.id,delta,who,now());
  update operations_private.sales set refunded=refunded+delta,revision=revision+1 where id=s.id;
 else raise exception 'unknown_action';end if;
 return jsonb_build_object('id',s.id);
end $$;

revoke all on function operations_private.metrics(date,date),operations_private.close_day(),
 operations_private.report(uuid,jsonb),operations_private.record_performance(text,jsonb,uuid) from public,anon,authenticated,service_role;

do $patch$
declare f text:=pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure);
begin
 f:=replace(f,'elsif a=''work_library'' then',$new$
 elsif a='work_report' then return operations_private.report(actor.id,p);
 elsif a='work_library' then$new$);
 f:=replace(f,'elsif a=''work_read'' then',$new$
 elsif a in ('work_recognize','work_sale','work_refund') then
   result:=operations_private.record_performance(a,p,actor.id);
 elsif a='work_read' then$new$);
 if strpos(f,'operations_private.record_performance(a,p,actor.id)')=0 or strpos(f,'operations_private.report(actor.id,p)')=0 then
  raise exception '업무 보고 구간 확인 필요';
 end if;
 execute f;
end $patch$;

-- 실제 프로젝트는 UTC 기준 pg_cron을 사용한다. 로컬 합성 DB는 함수를 직접 실행한다.
do $install$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
   perform cron.schedule('monc-work-routines','*/10 * * * *','select operations_private.run_routines()');
   perform cron.schedule('monc-work-2200','0 13 * * *','select operations_private.close_day()');
 end if;
end $install$;
commit;
notify pgrst,'reload schema';
