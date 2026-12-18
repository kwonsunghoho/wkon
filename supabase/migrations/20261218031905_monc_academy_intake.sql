-- 3단계. 기존 수업과 원더몬크는 변환하지 않고 새 객실 정규반에만 고정 시간표를 연결한다.
begin;
create table academy_private.terms(
 course_id uuid primary key references academy_private.courses,
 starts date not null, at_time time not null, pauses date[] not null default '{}',
 planner uuid not null references operations_private.staff, created_at timestamptz not null default now(),
 revision int not null default 0
);
create table academy_private.lessons(
 course_id uuid references academy_private.terms, seq int check(seq between 1 and 8),
 subject text not null check(length(subject) between 1 and 40),
 event_id uuid not null unique references operations_private.schedule,
 primary key(course_id,seq)
);
create table academy_private.admissions(
 id uuid primary key default gen_random_uuid(),
 code text not null unique check(code ~ '^[A-Z0-9_-]{3,40}$'),
 channel text not null check(channel in ('naver','kakao','visit','etc')),
 opened_by uuid not null references operations_private.staff, counselor uuid references operations_private.staff,
 months int check(months in(6,12)), method text check(method in ('card','transfer')),
 member_id uuid references public.members on delete set null, course_id uuid references academy_private.terms,
 registrar uuid references operations_private.staff, enrollment_id uuid references academy_private.enrollments on delete set null,
 receipt text unique check(receipt ~ '^[A-Z0-9_-]{3,80}$'), amount bigint check(amount between 1 and 1000000000),
 paid_on date, verifier uuid references operations_private.staff, sale_id uuid unique references operations_private.sales,
 created_at timestamptz not null default now(), revision int not null default 0, closed boolean not null default false
);
create unique index one_regular_seat on academy_private.admissions(course_id,member_id) where not closed;
create table academy_private.admission_events(
 id uuid primary key, actor uuid references operations_private.staff, action text not null,
 admission_id uuid references academy_private.admissions, course_id uuid references academy_private.terms,
 created_at timestamptz not null default now(), result jsonb not null
);
do $$ declare k text;begin
 foreach k in array array['terms','lessons','admissions','admission_events'] loop
  execute format('alter table academy_private.%I enable row level security',k);
  execute format('revoke all on academy_private.%I from anon,authenticated,public,service_role',k);
 end loop;
end $$;

-- 학원 달력과 같은 기준. 달력상 대체휴일만으로는 휴강하지 않는다.
create function academy_private.class_holiday(d date) returns text language sql immutable set search_path='' as $$
 select case when d between date '2026-02-16' and date '2026-02-18' or d between date '2027-02-06' and date '2027-02-08' then '설 연휴'
 when d between date '2026-09-24' and date '2026-09-26' or d between date '2027-09-14' and date '2027-09-16' then '추석 연휴'
 when d in ('2026-05-24','2027-05-13') then '부처님오신날' when d='2026-06-03' then '지방선거'
 when to_char(d,'MM-DD') in ('01-01','03-01','05-01','05-05','06-06','07-17','08-15','10-03','10-09','12-25') then '공휴일' end
$$;

-- 수업 일정은 운영 달력의 같은 행을 읽는다. 일정 인계는 수업 자료 접근 권한을 바꾸지 않는다.
create function academy_private.term_view(cid uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('course_id',t.course_id,'title',c.title,'starts',t.starts,'time',t.at_time,'revision',t.revision,
 'pauses',t.pauses,'lessons',(select jsonb_agg(jsonb_build_object('seq',l.seq,'subject',l.subject,'day',e.date,
 'teacher',s.name,'staff',s.id,'end',e.end_time) order by l.seq)
 from academy_private.lessons l join operations_private.schedule e on e.id=l.event_id
 join operations_private.staff s on s.id=e.staff_ids[1] where l.course_id=t.course_id))
 from academy_private.terms t join academy_private.courses c on c.id=t.course_id where t.course_id=cid
$$;
create function academy_private.protect_lesson() returns trigger language plpgsql set search_path='' as $$
begin
 if exists(select 1 from academy_private.lessons l where l.event_id=old.id) then
  if new.archived_at is not null or new.title<>old.title or new.start_time is distinct from old.start_time
    or new.end_time is distinct from old.end_time or (new.date<>old.date and not monc_access.allowed('plan_class'))
   then raise exception 'linked_lesson';end if;
  if new.staff_ids<>old.staff_ids and (cardinality(new.staff_ids)<>1 or not exists(
      select 1 from monc_access.teachers where id=new.staff_ids[1])) then raise exception 'teacher_required';end if;
 end if;
 return new;
end $$;
create trigger protect_lesson before update on operations_private.schedule for each row execute function academy_private.protect_lesson();

create function academy_private.build_term(p jsonb,actor uuid,saving boolean) returns jsonb
language plpgsql set search_path='' as $$
declare
 d date:=(p->>'starts')::date; tm time:=(p->>'time')::time; first_day date; cid uuid; event uuid;
 today date:=(now() at time zone 'Asia/Seoul')::date; subject text; teacher monc_access.teachers;
 title text:=trim(p->>'title'); slots jsonb:=p->'slots'; pauses date[]; idx int:=0; why text;
 rows_out jsonb:='[]'; held date[]:='{}'; old academy_private.terms; skip date;
begin
 if not monc_access.allowed('plan_class') then raise exception 'forbidden';end if;
 if p->>'course_id' is not null then
  select * into old from academy_private.terms t where t.course_id=(p->>'course_id')::uuid for update;
  skip:=(p->>'skip')::date;
  if old.course_id is null or old.revision is distinct from (p->>'revision')::int or skip<today or not exists(
    select 1 from academy_private.lessons l join operations_private.schedule e on e.id=l.event_id
    where l.course_id=old.course_id and e.date=skip and l.seq>1 and (e.date+e.start_time)>now() at time zone 'Asia/Seoul')
  then raise exception 'invalid_skip';end if;
  cid:=old.course_id; d:=old.starts; tm:=old.at_time;
  title:=academy_private.term_view(cid)->>'title'; slots:=academy_private.term_view(cid)->'lessons';
  pauses:=array_append(old.pauses,skip);
 else
  if d is null or not isfinite(d) or d<today or d+tm<=now() at time zone 'Asia/Seoul' then raise exception 'future_class';end if;
  pauses:='{}';
 end if;
 if coalesce(length(title),0) not between 1 and 96 or jsonb_array_length(slots) is distinct from 8 or
   extract(dow from d) in (0,1) or tm is null or tm<time '12:00' or tm>time '20:00' or extract(second from tm)<>0
 then raise exception 'invalid_timetable';end if;
 while idx<8 loop
  if d>date '2027-12-31' then raise exception 'calendar_missing';end if;
  why:=case when d=any(pauses) then coalesce(academy_private.class_holiday(d),'별도 휴강') else academy_private.class_holiday(d) end;
  if why is not null then
   rows_out:=rows_out||jsonb_build_object('day',d,'pause',why);held:=array_append(held,d);d:=d+7;continue;
  end if;
  if idx=0 then first_day:=d;end if;
  subject:=trim(slots->idx->>'subject');
  select * into teacher from monc_access.teachers where id=(slots->idx->>'staff')::uuid;
  if teacher.id is null or coalesce(length(subject),0) not between 1 and 40 then raise exception 'teacher_required';end if;
  if skip is null or d>=skip then
   if exists(select 1 from operations_private.shared_days h where h.owner_id=teacher.id and h.day=d and h.archived_at is null
       and (h.kind<>'early' or tm<h.shift_from or tm+interval '2 hours'>h.shift_from+interval '9 hours')) then raise exception 'teacher_away';end if;
   if exists(select 1 from operations_private.schedule e where e.date=d and e.archived_at is null and teacher.id=any(e.staff_ids)
       and (cid is null or e.series_id<>cid) and e.start_time<tm+interval '2 hours' and coalesce(e.end_time,e.start_time+interval '2 hours')>tm)
    then raise exception 'teacher_busy';end if;
   if exists(select 1 from operations_private.schedule a join operations_private.schedule b on a.id<>b.id and a.date=b.date
     where a.date=d and a.category='수업' and b.category='수업' and a.archived_at is null and b.archived_at is null
      and (cid is null or (a.series_id<>cid and b.series_id<>cid))
      and greatest(a.start_time,b.start_time,tm)<least(coalesce(a.end_time,a.start_time+interval '2 hours'),coalesce(b.end_time,b.start_time+interval '2 hours'),tm+interval '2 hours')
      and a.start_time is not null and b.start_time is not null)
    then raise exception 'rooms_full';end if;
  end if;
  idx:=idx+1;
  rows_out:=rows_out||jsonb_build_object('day',d,'seq',idx,'staff',teacher.id,'subject',subject,'teacher',teacher.name);
  if saving then
   if idx=1 and cid is null then
    insert into academy_private.courses(title) values(title) returning id into cid;
    insert into academy_private.terms(course_id,starts,at_time,planner) values(cid,first_day,tm,actor);
   end if;
   if skip is null then
    insert into operations_private.schedule(series_id,date,category,title,start_time,end_time,staff_ids)
     values(cid,d,'수업',title||' · '||idx||'회 '||subject,tm,tm+interval '2 hours',array[teacher.id]) returning id into event;
    insert into academy_private.lessons(course_id,seq,subject,event_id) values(cid,idx,subject,event);
    insert into academy_private.staff(course_id,member_id) values(cid,teacher.member_id) on conflict do nothing;
   elsif d>=skip then
    update operations_private.schedule e set date=d,revision=e.revision+1,updated_at=now()
     from academy_private.lessons l where l.event_id=e.id and l.course_id=cid and l.seq=idx returning e.id into event;
   end if;
   if skip is null or d>=skip then
    insert into operations_private.history(target_id,kind,actor_id,action,after_data)
    values(event,'schedule',actor,'academy_term',jsonb_build_object('date',d,'seq',idx,'skip',skip));
   end if;
  end if;
  d:=d+7;
 end loop;
 if saving then
  if rows_out is distinct from p->'preview' then raise exception 'preview_changed';end if;
  update academy_private.terms set pauses=held,revision=revision+1 where course_id=cid;
 end if;
 return jsonb_build_object('course_id',cid,'starts',first_day,'time',tm,'title',title,'lessons',rows_out,'last',d-7);
end $$;

-- 상담 및 입금 확인은 교육 승인된 직무에 한한다. 일반 등록 담당자에게는 금액을 내리지 않는다.
create function academy_private.admission_board(actor uuid,p jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare
 may_plan boolean:=monc_access.allowed('plan_class'); reg boolean:=monc_access.allowed('register');
 consult boolean:=monc_access.allowed('consult'); card boolean:=monc_access.allowed('card');
 bank boolean:=monc_access.allowed('transfer'); refund boolean:=monc_access.allowed('refund');
 money boolean:=monc_access.allowed('finance'); q text:=upper(trim(coalesce(p->>'query','')));
begin
 return jsonb_build_object('plan',may_plan,'register',reg,'consult',consult,'card',card,'transfer',bank,'refund',refund,
 'pending',(select coalesce(jsonb_agg(g.capability),'[]') from monc_access.grants g where g.staff_id=actor
     and g.member_id=auth.uid() and g.capability in ('consult','card','transfer','refund') and g.trained_at is null
     and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())),
 'teachers',case when may_plan then (select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from monc_access.teachers) end,
 'terms',coalesce((select jsonb_agg(academy_private.term_view(t.course_id) order by t.created_at desc) from academy_private.terms t
    where may_plan or reg or academy_private.can_teach(t.course_id)),'[]'),
 'cases',coalesce((select jsonb_agg(x.payload order by x.created_at desc) from (
   select a.created_at,jsonb_build_object('id',a.id,'revision',a.revision,'code',a.code,'channel',a.channel,'opened',s.name,
    'final',f.name,'months',a.months,'method',a.method,'course',c.title,'closed',a.closed,'registered',a.registrar is not null,'can_close',actor in (a.opened_by,a.counselor),
    'paid',a.sale_id is not null,'verified',v.name,'registrar',r.name,'created',a.created_at,
    'student',case when reg then m.name end,'refunded',z.refunded=z.amount,'partial',z.refunded between 1 and z.amount-1)
    ||case when refund or money or (a.method='card' and card) or (a.method='transfer' and bank)
      then jsonb_build_object('receipt',a.receipt,'balance',z.amount-z.refunded,'sale_version',z.revision)
      else '{}'::jsonb end payload
    from academy_private.admissions a join operations_private.staff s on s.id=a.opened_by
    left join operations_private.staff f on f.id=a.counselor left join operations_private.staff v on v.id=a.verifier
    left join operations_private.staff r on r.id=a.registrar left join public.members m on m.id=a.member_id
    left join academy_private.courses c on c.id=a.course_id left join operations_private.sales z on z.id=a.sale_id
    where (consult or reg or money or refund and a.sale_id is not null or card and a.method='card' or bank and a.method='transfer')
    and (q='' or strpos(a.code,q)>0) and (p->>'filter' is distinct from 'open' or (not a.closed and a.sale_id is null))
    order by a.created_at desc limit 51 offset greatest(0,coalesce((p->>'offset')::int,0))
 ) x),'[]'));
end $$;

-- 이미 실제 결제가 끝난 거래의 실적만 연결한다. 기존 보고 메뉴로 직무 승인을 우회할 수 없다.
create function academy_private.check_refund() returns trigger language plpgsql set search_path='' as $$
begin
 if new.refunded<>old.refunded and exists(select 1 from academy_private.admissions where sale_id=old.id)
 and not monc_access.allowed('refund') then raise exception 'refund_training';end if;
 return new;
end $$;
create trigger check_refund before update of refunded on operations_private.sales for each row execute function academy_private.check_refund();

create function academy_private.intake_action(a text,p jsonb) returns jsonb language plpgsql set search_path='' as $$
<<tx>>
declare
 actor uuid; x academy_private.admissions; term academy_private.terms; c uuid; m uuid; eid uuid;
 request uuid:=(p->>'request_id')::uuid; result jsonb; sale operations_private.sales;
 today date:=(now() at time zone 'Asia/Seoul')::date; paid date; amount bigint; receipt text; months int; method text; student_name text;
begin
 select id into actor from monc_access.active_staff where member_id=auth.uid() and work;
 if actor is null then raise exception 'forbidden';end if;
 if a='term_board' then return academy_private.admission_board(actor,p);end if;
 if a='term_preview' then return academy_private.build_term(p,actor,false);end if;
 if request is null then raise exception 'missing_request';end if;
 perform pg_advisory_xact_lock(hashtextextended('monc-operations-write',0));
 select e.result into result from academy_private.admission_events e where e.id=request and e.actor=tx.actor and e.action=a;
 if found then return result;end if;
 if a='term_create' then
  result:=academy_private.build_term(p,actor,true);c:=(result->>'course_id')::uuid;
  result:=jsonb_build_object('course_id',c);
 elsif a='term_inquiry' then
  if not monc_access.allowed('consult') then raise exception 'forbidden';end if;
  insert into academy_private.admissions(code,channel,opened_by)
   values(upper(trim(p->>'code')),p->>'channel',actor) on conflict(code) do nothing returning * into x;
  if not found then raise exception 'duplicate_code';end if;
 else
  select * into x from academy_private.admissions where id=(p->>'id')::uuid for update;
  if x.id is null or x.revision is distinct from (p->>'revision')::int or x.closed then raise exception 'stale_case';end if;
  if a='term_close' then
   if not monc_access.allowed('consult') or actor not in (x.opened_by,coalesce(x.counselor,x.opened_by))
     or x.sale_id is not null then raise exception 'forbidden';end if;
   update academy_private.admissions set closed=true,revision=revision+1 where id=x.id;
  elsif a='term_final' then
   if not monc_access.allowed('consult') or x.counselor is not null then raise exception 'forbidden';end if;
   months:=(p->>'months')::int; method:=p->>'method';
   if months is null or months not in(6,12) or method is null or method not in ('card','transfer') then raise exception 'invalid_sale';end if;
   update academy_private.admissions set counselor=actor,months=tx.months,method=tx.method,revision=revision+1 where id=x.id;
  elsif a='term_assign' then
   if not monc_access.allowed('register') or x.counselor is null or x.sale_id is not null then raise exception 'forbidden';end if;
   c:=(p->>'course_id')::uuid;m:=(p->>'member_id')::uuid;
   select * into term from academy_private.terms where course_id=c;
   if term.course_id is null or term.starts<today and not exists(select 1 from academy_private.lessons l join operations_private.schedule e on e.id=l.event_id
     where l.course_id=c and l.seq=8 and e.date>=today) then raise exception 'invalid_term';end if;
   if not exists(select 1 from public.members where id=m and archived_at is null and agreed_at is not null and nullif(trim(name),'') is not null) then raise exception 'member_unavailable';end if;
   if exists(select 1 from academy_private.admissions where id<>x.id and course_id=c and member_id=m and not closed) or exists(
     select 1 from academy_private.enrollments where course_id=c and member_id=m) then raise exception 'already_assigned';end if;
   update academy_private.admissions set course_id=c,member_id=m,registrar=actor,revision=revision+1 where id=x.id;
  elsif a='term_paid' then
   if x.method is null or not monc_access.allowed(x.method) or x.sale_id is not null or x.registrar is null then raise exception 'forbidden';end if;
   select * into term from academy_private.terms where course_id=x.course_id;
   select nullif(trim(name),'') into student_name from public.members where id=x.member_id and archived_at is null and agreed_at is not null for share;
   if student_name is null then raise exception 'member_unavailable';end if;
   paid:=(p->>'paid_on')::date; amount:=(p->>'amount')::bigint; receipt:=upper(trim(p->>'receipt'));
   if amount is null or amount not between 1 and 1000000000 or paid is null or not isfinite(paid) or paid>today
      or receipt is null or receipt!~'^[A-Z0-9_-]{3,80}$'
      or term.starts+make_interval(months=>x.months)<=today then raise exception 'invalid_sale';end if;
   insert into operations_private.sales(receipt,counselor,months,sold_on,amount,author_id)
     values(receipt,x.counselor,x.months,paid,amount,actor) on conflict do nothing returning * into sale;
   if not found then raise exception 'duplicate_sale';end if;
   insert into academy_private.enrollments(course_id,member_id,display_name,starts_on,ends_on)
    values(x.course_id,x.member_id,student_name,term.starts,(term.starts+make_interval(months=>x.months))::date-1)
    returning id into eid;
   update academy_private.admissions set enrollment_id=eid,receipt=tx.receipt,paid_on=paid,amount=tx.amount,
    verifier=actor,sale_id=sale.id,revision=revision+1 where id=x.id;
  elsif a='term_refund' then
   if not monc_access.allowed('refund') or x.sale_id is null then raise exception 'forbidden';end if;
   select * into sale from operations_private.sales where id=x.sale_id for update;
   amount:=(p->>'amount')::bigint;
   if sale.revision is distinct from (p->>'sale_version')::int or amount is null or amount<=0 or amount>sale.amount-sale.refunded then raise exception 'refund_invalid';end if;
   insert into operations_private.refund_log(sale_id,amount,recorded_by) values(sale.id,amount,actor);
   update operations_private.sales set refunded=refunded+tx.amount,revision=revision+1 where id=sale.id;
   update academy_private.admissions set revision=revision+1 where id=x.id;
  else raise exception 'unknown_action';end if;
 end if;
 result:=coalesce(result,jsonb_build_object('id',x.id));
 insert into academy_private.admission_events(id,actor,action,admission_id,course_id,result) values(request,actor,a,x.id,c,result);
 return result;
end $$;

revoke all on function academy_private.class_holiday(date),academy_private.term_view(uuid),academy_private.protect_lesson(),
 academy_private.build_term(jsonb,uuid,boolean),academy_private.admission_board(uuid,jsonb),
 academy_private.check_refund(),academy_private.intake_action(text,jsonb) from public,anon,authenticated,service_role;

-- 기존 로그인, 동의, 탈퇴 검사를 통과한 요청만 처리한다.
do $patch$
declare f text:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
begin
 f:=replace(f,'return monc_access.desk(p_action,p);',$new$
    if p_action='bootstrap' then
      result:=monc_access.desk(p_action,p);
      if p->>'scope'='desk' and exists(select 1 from monc_access.active_staff s where s.member_id=uid and s.work) then
        return result||jsonb_build_object('stage3',true,'teacher',true);
      elsif coalesce(p->>'scope','')='' then
        return result||jsonb_build_object('timetables',coalesce((select jsonb_object_agg(y.id::text,
          jsonb_build_object('starts',y.starts_on,'ends',y.ends_on,'time',tt.at_time,
           'pauses',tt.pauses,'lessons',(select jsonb_agg(j-'staff' order by (j->>'seq')::int)
            from jsonb_array_elements(academy_private.term_view(y.course_id)->'lessons') j)))
          from academy_private.enrollments y join academy_private.terms tt on tt.course_id=y.course_id
          where y.member_id=uid and y.status<>'revoked' and y.ends_on>=(now() at time zone 'Asia/Seoul')::date),'{}'::jsonb));
      end if;
      return result;
    end if;
    if p_action='enroll' and exists(select 1 from academy_private.terms where course_id=(p->>'course_id')::uuid)
      then raise exception 'use_admission';end if;
    if p_action='set_staff' and not coalesce((p->>'enabled')::boolean,false) and exists(
      select 1 from academy_private.lessons l join operations_private.schedule z on z.id=l.event_id
      join operations_private.staff s on s.id=z.staff_ids[1] where l.course_id=(p->>'course_id')::uuid and s.member_id=(p->>'member_id')::uuid)
      then raise exception 'linked_teacher';end if;
    return monc_access.desk(p_action,p);
  elsif p_action in ('term_board','term_preview','term_create','term_inquiry','term_final','term_assign','term_paid','term_refund','term_close') then
    return academy_private.intake_action(p_action,p);$new$);
 if strpos(f,'academy_private.intake_action(p_action,p)')=0 then raise exception '수업 권한 함수 확인 필요';end if;
 execute f;
end $patch$;
commit;
notify pgrst,'reload schema';
