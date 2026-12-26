-- 기존 접수 건과 결제 원장은 그대로 둔다. 상담 권한이 있는 직원만 연락처와 기록을 연다.
begin;
create table academy_private.consult_contacts (
 admission_id uuid primary key references academy_private.admissions(id),
 display_name text not null check(length(display_name) between 1 and 50),
 phone text check(phone ~ '^[0-9]{8,15}$'),
 background jsonb not null default '{}'::jsonb,
 likelihood text check(likelihood in ('high','medium','low')),
 assigned_to uuid not null references operations_private.staff(id),
 next_at timestamp,
 changed_at timestamptz not null default now()
);
create table academy_private.consult_notes (
 request_id uuid primary key references academy_private.admission_events(id),
 admission_id uuid not null references academy_private.admissions(id),
 actor_id uuid not null references operations_private.staff(id),
 at_time timestamptz not null default now(),
 body text check(length(body) between 1 and 3000),
 scheduled timestamp, assigned_to uuid not null references operations_private.staff(id),
 kind text not null check(kind in ('open','record','done','cleared','schedule','update'))
);
create index consult_notes_recent on academy_private.consult_notes(admission_id,at_time desc);
create index consult_appointments on academy_private.consult_contacts(next_at) where next_at is not null;
alter table academy_private.consult_contacts enable row level security;
alter table academy_private.consult_notes enable row level security;
revoke all on academy_private.consult_contacts,academy_private.consult_notes from public,anon,authenticated,service_role;

-- 실제 상담 직무가 남아 있는 직원만 예약 담당자로 선택한다. 등록 성사자는 기존 최종 상담 단계에서 따로 확정한다.
create view academy_private.consult_team with (security_invoker=true) as
 select s.id,s.name from operations_private.staff s join monc_access.active_staff a on a.id=s.id
 where a.work and exists(select 1 from monc_access.grants g where g.staff_id=a.id and g.member_id=a.member_id
  and g.capability='consult' and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now()));
revoke all on academy_private.consult_team from public,anon,authenticated,service_role;

create function academy_private.consult_record(arg_action text, p jsonb) returns jsonb
 language plpgsql set search_path='' as $$
declare
 uid uuid:=auth.uid(); who uuid; req uuid:=(p->>'request_id')::uuid; cid uuid:=(p->>'id')::uuid;
 entry academy_private.admissions; contact academy_private.consult_contacts;
 nm text:=btrim(p->>'name'); tel text:=nullif(regexp_replace(p->>'phone','[ ()-]','','g'),'');
 body_text text:=nullif(btrim(p->>'note'),''); interest text:=nullif(p->>'likelihood','');
 moment text:=nullif(p->>'next',''); appointment timestamp; owner_id uuid; response jsonb; kind text;
 info jsonb; field_name text;
begin
 if arg_action='term_consult_save' then perform pg_advisory_xact_lock(hashtextextended('monc-operations-write',0));end if;
 select a.id into who from monc_access.active_staff a where a.member_id=uid and a.work;
 if who is null or not monc_access.allowed('consult') then raise exception 'forbidden';end if;
 if arg_action='term_consult_detail' then
  -- 매출 목록과 동일하게 결제 완료 후에는 최종 상담자와 전체 실적 권한이 있는 경영관리자만 조회한다.
  select * into entry from academy_private.admissions a where a.id=cid
   and (a.sale_id is null or a.counselor=who or (monc_access.management() and monc_access.feature('sales_all')));
  if not found then raise exception 'forbidden';end if;
  select * into contact from academy_private.consult_contacts c where c.admission_id=cid;
  return jsonb_build_object('revision',entry.revision,'name',contact.display_name,'phone',contact.phone,
    'likelihood',contact.likelihood,'assigned',contact.assigned_to,'next',to_char(contact.next_at,'YYYY-MM-DD"T"HH24:MI'),
    'background',contact.background,
    'history',coalesce((select jsonb_agg(jsonb_build_object('by',s.name,'when',n.at_time,'note',n.body,'kind',n.kind,
      'next',to_char(n.scheduled,'YYYY-MM-DD"T"HH24:MI'),'assigned',t.name) order by n.at_time desc,n.request_id)
      from academy_private.consult_notes n join operations_private.staff s on s.id=n.actor_id
       join operations_private.staff t on t.id=n.assigned_to where n.admission_id=cid),'[]'::jsonb));
 end if;
 if arg_action is distinct from 'term_consult_save' or req is null then raise exception 'missing_request';end if;
 select e.result into response from academy_private.admission_events e where e.id=req and e.actor=who and e.action=arg_action;
 if found then return response;end if;
 if cid is not null then
  select * into entry from academy_private.admissions a where a.id=cid for update;
  if not found or entry.closed or entry.sale_id is not null or entry.revision is distinct from (p->>'revision')::int then
    raise exception 'stale_case';
  end if;
  select * into contact from academy_private.consult_contacts c where c.admission_id=cid;
 end if;
 owner_id:=coalesce(nullif(p->>'assigned','')::uuid,who);
 if not exists(select 1 from academy_private.consult_team t where t.id=owner_id) then raise exception 'consult_owner';end if;
 if coalesce(nm,'')='' or length(nm)>50 or length(body_text)>3000
    or coalesce(p->>'channel','') not in ('naver','kakao','visit','etc')
    or interest not in ('high','medium','low') then raise exception 'consult_invalid';end if;
 if tel is not null and tel !~ '^[0-9]{8,15}$' then raise exception 'consult_phone';end if;
 info:=coalesce(contact.background,'{}'::jsonb);
 foreach field_name in array array['school','major','age','gpa','source'] loop
  if not p ? field_name then continue;end if;
  if length(p->>field_name)>80 then raise exception 'consult_invalid';end if;
  info:=jsonb_strip_nulls(info||jsonb_build_object(field_name,nullif(trim(p->>field_name),'')));
 end loop;
 if moment is not null then
  if not exists(select 1 from monc_access.active_staff s where s.id=owner_id and s.schedule) then raise exception 'consult_owner';end if;
  if moment !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then raise exception 'consult_time';end if;
  appointment:=moment::timestamp;
  if to_char(appointment,'YYYY-MM-DD"T"HH24:MI')<>moment then raise exception 'consult_time';end if;
 end if;
 if cid is null then
  insert into academy_private.admissions(code,channel,opened_by)
    values('C-'||upper(left(replace(req::text,'-',''),12)),p->>'channel',who) returning * into entry;
  kind:='open';
 else
  update academy_private.admissions set revision=revision+1,channel=p->>'channel' where id=cid returning * into entry;
  kind:=case when appointment is null and contact.next_at is not null then
    case when p->'contacted'='true'::jsonb then 'done' else 'cleared' end
   when appointment is distinct from contact.next_at then 'schedule'
   when body_text is not null then 'record' else 'update' end;
 end if;
 insert into academy_private.consult_contacts(admission_id,display_name,phone,likelihood,assigned_to,next_at,background)
 values(entry.id,nm,tel,interest,owner_id,appointment,info)
 on conflict(admission_id) do update set display_name=excluded.display_name,phone=excluded.phone,
  likelihood=excluded.likelihood,assigned_to=excluded.assigned_to,next_at=excluded.next_at,background=excluded.background,changed_at=now();
 response:=jsonb_build_object('id',entry.id,'revision',entry.revision,'code',entry.code);
 insert into academy_private.admission_events(id,actor,action,admission_id,result) values(req,who,arg_action,entry.id,response);
 insert into academy_private.consult_notes(request_id,admission_id,actor_id,body,scheduled,assigned_to,kind)
 values(req,entry.id,who,body_text,appointment,owner_id,kind);
 return response;
end $$;
revoke all on function academy_private.consult_record(text,jsonb) from public,anon,authenticated,service_role;

-- 상담 목록만 확장한다. 기존 과정·담당 권한·완료 매출의 조회 조건을 통과한 행에만 표시한다.
do $patch$
declare f text; anchor text;
begin
 f:=pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
 anchor:='elsif p_action in (''term_board'',';
 if strpos(f,anchor)=0 then raise exception '상담 진입점 확인';end if;
 execute replace(f,anchor,$new$elsif p_action in ('term_consult_save','term_consult_detail') then
    return academy_private.consult_record(p_action,p);
  $new$||anchor);
 f:=replace(pg_get_functiondef('academy_private.admission_board(uuid,jsonb)'::regprocedure),chr(13),'');
 if strpos(f,'monc_access.feature(''sales_all'')')=0 or strpos(f,'a.counselor=actor')=0 or
    strpos(f,'and (q='''' or strpos(a.code,q)>0)')=0 or strpos(f,'from academy_private.admissions a join')=0 or
    strpos(f,'select a.created_at,jsonb_build_object')=0 or strpos(f,'x.payload order by x.created_at desc')=0 or
    strpos(f,'order by a.created_at desc limit 51')=0 or strpos(f,'''cases'',coalesce')=0 then
  raise exception '상담 목록 또는 직원 권한 기준 확인';
 end if;
 f:=replace(f,'''cases'',coalesce',$new$'consult_ready',true,
 'self',case when consult and p->>'desk'='consult' then actor end,
 'team',case when consult and p->>'desk'='consult' then
   (select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) order by t.name) from academy_private.consult_team t) end,
 'cases',coalesce$new$);
 f:=replace(f,'from academy_private.admissions a join',$new$from academy_private.admissions a
    left join academy_private.consult_contacts cc on cc.admission_id=a.id and p->>'desk'='consult'
      and (consult or (reg and a.counselor is not null))
    left join operations_private.staff assigned on assigned.id=cc.assigned_to
    join$new$);
 f:=replace(f,'select a.created_at,jsonb_build_object',$new$select a.id,coalesce(cc.changed_at,a.created_at) as touched,
    case when consult and not a.closed and a.sale_id is null and a.counselor is null
      and (p->>'filter'='scheduled' or cc.next_at::date<=(now() at time zone 'Asia/Seoul')::date) then cc.next_at end as due,
    (case when cc.admission_id is null then '{}'::jsonb
      when consult then jsonb_build_object('contact',cc.display_name,'owner',assigned.name,
       'phone_end',right(cc.phone,4),'likelihood',cc.likelihood,
       'next',case when a.counselor is null and a.sale_id is null and not a.closed then to_char(cc.next_at,'YYYY-MM-DD"T"HH24:MI') end,
       'snippet',(select left(n.body,90) from academy_private.consult_notes n
         where n.admission_id=a.id and n.body is not null order by n.at_time desc,n.request_id limit 1))
      else jsonb_build_object('contact',cc.display_name) end) || jsonb_build_object$new$);
 f:=replace(f,'and (q='''' or strpos(a.code,q)>0)',$new$and (q='' or strpos(a.code,q)>0 or strpos(upper(cc.display_name),q)>0)
    and (p->>'filter' is distinct from 'scheduled' or
      (consult and cc.next_at is not null and a.counselor is null and not a.closed and a.sale_id is null))
    and (p->>'appointment' is null or (consult and cc.assigned_to=actor and a.id::text=p->>'appointment'))$new$);
 f:=replace(f,'order by a.created_at desc limit 51','order by due nulls last,touched desc,a.id limit 51');
 f:=replace(f,'x.payload order by x.created_at desc','x.payload order by x.due nulls last,x.touched desc,x.id');
 execute f;
end $patch$;

-- 예약의 원본은 상담 한 건뿐이다. 공유 달력은 시간과 담당자만 읽고 담당자 본인만 상담을 연다.
create function academy_private.consult_calendar(first_day date,last_day date) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'date',cc.next_at::date,'start_time',to_char(cc.next_at,'HH24:MI'),'staff_ids',array[cc.assigned_to],
   'category','상담','appointment',true,
   'title',case when me.id=cc.assigned_to and monc_access.allowed('consult')
      then cc.display_name||' 상담' else '상담 예약' end,
   'target',case when me.id=cc.assigned_to and monc_access.allowed('consult') then a.id end
  ) order by cc.next_at,cc.assigned_to,a.id),'[]'::jsonb)
 from academy_private.consult_contacts cc
 join academy_private.admissions a on a.id=cc.admission_id
 join monc_access.active_staff me on me.member_id=auth.uid() and me.schedule
 where cc.next_at>=first_day and cc.next_at<last_day+1 and not a.closed and a.counselor is null and a.sale_id is null
$$;
revoke all on function academy_private.consult_calendar(date,date) from public,anon,authenticated,service_role;
do $calendar$
declare f text:=replace(pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure),chr(13),'');
 anchor text:=$s$return jsonb_build_object('items',(select coalesce(jsonb_agg(to_jsonb(t) order by t.date,t.start_time,t.id),'[]') from operations_private.schedule t$s$;
begin
 if strpos(f,anchor)=0 or strpos(f,'elsif a=''schedule_list'' then')=0 then raise exception '일정 목록 기준 확인';end if;
 execute replace(f,anchor,$s$return jsonb_build_object('appointments',case when p->'appointments'='true'::jsonb
   then academy_private.consult_calendar((p->>'start')::date,(p->>'end')::date) else '[]'::jsonb end,
   'items',(select coalesce(jsonb_agg(to_jsonb(t) order by t.date,t.start_time,t.id),'[]') from operations_private.schedule t$s$);
end $calendar$;
commit;
notify pgrst,'reload schema';
