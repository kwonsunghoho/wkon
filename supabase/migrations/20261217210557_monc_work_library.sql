-- 2-4. 직무별 필수 교육은 활성 직원·회원·직무 부여 건에 귀속한다.
begin;
create table operations_private.guides(
 id uuid primary key default gen_random_uuid(), author_id uuid references operations_private.staff,
 title text not null check(length(trim(title)) between 1 and 100), instructions text not null check(length(trim(instructions)) between 1 and 10000),
 caution text not null default '' check(length(caution)<=4000), resource text, video text,
 steps jsonb not null check(jsonb_typeof(steps)='array' and jsonb_array_length(steps) between 1 and 30),
 audience text not null default 'none' check(audience in ('none','all','teach','plan_class','consult','register','card','transfer','refund','personnel','finance','mvp','assign_all','assign_one')),
 weight int not null default 1 check(weight in(1,3,5)),version int not null default 1,updated_at timestamptz not null default now(),
 unique(title)
);
create table operations_private.guide_versions(
 guide_id uuid not null references operations_private.guides,version int not null,editor uuid references operations_private.staff,
 snapshot jsonb not null,created_at timestamptz not null default now(),primary key(guide_id,version)
);
create table operations_private.learning(
 staff_id uuid not null references operations_private.staff,member_id uuid not null,guide_id uuid not null references operations_private.guides,
 grant_key uuid not null,version int not null,submitted_at timestamptz not null default now(),
 approved_at timestamptz,approved_by uuid references operations_private.staff,
 primary key(staff_id,member_id,guide_id,grant_key),check(approved_by<>staff_id)
);
create table operations_private.routines(
 id uuid primary key default gen_random_uuid(),guide_id uuid not null references operations_private.guides,
 title text not null check(length(trim(title)) between 1 and 160), body text not null default '' check(length(body)<=4000),
 author_id uuid not null references operations_private.staff,author_member uuid not null,
 assignee_id uuid not null references operations_private.staff,target_member uuid not null,
 reviewer_id uuid references operations_private.staff,review_member uuid,
 starts date not null, ends date, due_time time not null check(due_time<time '24:00'),
 weekdays integer[] not null default '{}',month_day int check(month_day between 1 and 31),
 active boolean not null default true,revision int not null default 0,created_at timestamptz not null default now(),
 check(ends is null or ends>=starts),check(assignee_id<>reviewer_id),
 check((month_day is null and cardinality(weekdays) between 1 and 7 and weekdays <@ array[0,1,2,3,4,5,6])
    or (month_day is not null and cardinality(weekdays)=0))
);
alter table operations_private.items
 add column guide_id uuid references operations_private.guides,add column guide_version int,
 add column weight int not null default 1 check(weight in (1,3,5)),
 add column routine_id uuid references operations_private.routines,add column cycle_day date,
 add column credit_root uuid references operations_private.items,
 add column voluntary boolean not null default false,add unique(routine_id,cycle_day);
do $$ declare k text;begin
 foreach k in array array['guides','guide_versions','learning','routines'] loop
  execute format('alter table operations_private.%I enable row level security',k);
  execute format('revoke all on operations_private.%I from anon,authenticated,public,service_role',k);
 end loop;
end $$;

-- 초기 매뉴얼에는 합의된 기준만 넣는다. 직원과 이수 결과는 생성하지 않는다.
insert into operations_private.guides(title,instructions,caution,audience,steps) values
 ('업무 확인과 인계','업무를 읽고 확인했습니다를 누릅니다. 담당자와 마감을 확인하고 진행 상황을 댓글에 남깁니다.','휴무 전 팀 일정에서 겹치는 일정을 확인합니다.','all','["담당 업무 확인","마감과 검수자 확인","휴무 인계 방법 확인"]'),
 ('수업 피드백','담당 수업에서 과제 제출 여부를 확인하고 과목별 피드백을 남깁니다.','학생별 원문은 수업 화면에서만 확인합니다.','teach','["담당 반 확인","과제와 피드백 확인"]'),
 ('수업 편성','개강일과 수업 시간을 정한 뒤 담당 선생님과 일정을 대조합니다.','정규반은 8주, 회당 120분입니다.','plan_class','["일정 중복 확인","과목별 담당 확인"]'),
 ('학생 등록','몬크 회원 계정을 확인한 뒤 수강 반과 기간을 대조합니다.','이름만으로 기존 명부와 연결하지 않습니다.','register','["회원 구분","수강 반과 기간 확인"]'),
 ('상담 응대','문의 내용을 확인하고 이전 상담 기록과 다음 연락 담당자를 대조합니다. 최종 등록을 성사시킨 상담자를 구분합니다.','회원 개인정보를 일반 업무에 적지 않습니다.','consult','["중복 연락 방지 방법 확인","최종 상담자 구분"]'),
 ('카드 결제','현장 단말기에서 승인 상태와 수강 과정, 금액을 대조합니다.','카드 정보는 기록하지 않습니다.','card','["승인 상태 확인","금액과 과정 대조"]'),
 ('계좌이체 확인','실제 입금 내역을 확인하고 과정과 거래번호를 대조합니다.','송금 화면만으로 입금을 확정하지 않습니다.','transfer','["입금 내역 확인","거래번호 대조"]'),
 ('환불 관리','원거래를 확인하고 부분 환불과 전액 환불을 구분합니다.','전액 환불 시 해당 등록 실적만 회수합니다.','refund','["원거래 대조","부분·전액 구분"]'),
 ('콘텐츠 업로드','채널과 게시 일정을 확인한 뒤 검토한 콘텐츠를 올리고 게시 링크를 남깁니다.','개인정보 노출과 중복 게시를 확인합니다.','none','["게시 일정 확인","업로드 결과 확인"]'),
 ('미제출 현황 취합','과목별 제출 여부와 기존 연락 기록을 취합해 담당자가 한 번에 확인합니다.','학생에게 자동으로 메시지를 발송하지 않습니다.','none','["제출 현황 취합","중복 연락 확인"]');
insert into operations_private.guide_versions(guide_id,version,snapshot) select id,version,to_jsonb(g) from operations_private.guides g;

create view operations_private.required_guides as
 select s.id staff_id,s.member_id,g.id guide_id,g.version,g.audience,
   coalesce(r.id,'00000000-0000-0000-0000-000000000000'::uuid) grant_key,
   g.audience in ('consult','card','transfer','refund') critical,
   r.trained_at
 from monc_access.active_staff s cross join operations_private.guides g
 left join monc_access.grants r on r.staff_id=s.id and r.member_id=s.member_id and r.capability=g.audience
    and r.granted_at<=now() and r.revoked_at is null and (r.expires_at is null or r.expires_at>now())
 where s.work and (g.audience='all' or r.id is not null);
revoke all on operations_private.required_guides from public,anon,authenticated,service_role;

create function operations_private.task_type() returns trigger language plpgsql set search_path='' as $$
begin
 if new.type<>'task' then return new;end if;
 if new.parent_id is not null then
  select i.guide_id into new.guide_id from operations_private.items i where i.id=new.parent_id;
 end if;
 if new.guide_id is not null then
  select g.version,g.weight into strict new.guide_version,new.weight from operations_private.guides g where g.id=new.guide_id;
 end if;
 new.voluntary:=new.assignee_id=new.author_id;
 return new;
end $$;
create trigger ops_type before insert on operations_private.items for each row execute function operations_private.task_type();

create function operations_private.run_routines() returns int
language plpgsql set search_path='' as $$
declare local_time timestamp:=now() at time zone 'Asia/Seoul'; d date:=local_time::date;
 r operations_private.routines; w operations_private.items; total int:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('monc-operations-write',0));
 for r in select q.* from operations_private.routines q
   join monc_access.active_staff a on a.id=q.author_id and a.member_id=q.author_member and a.work
   join monc_access.active_staff t on t.id=q.assignee_id and t.member_id=q.target_member and t.work
   where q.active and q.starts<=d and (q.ends is null or q.ends>=d) and q.due_time>=date_trunc('minute',local_time)::time
   and (q.reviewer_id is null or exists(select 1 from monc_access.active_staff v where v.id=q.reviewer_id and v.member_id=q.review_member and v.work))
   and (extract(dow from d)::int=any(q.weekdays) or q.month_day is not null and extract(day from d)=least(q.month_day,extract(day from date_trunc('month',d)+interval '1 month - 1 day')))
   and (a.id=t.id or exists(select 1 from monc_access.grants g where g.staff_id=a.id and g.member_id=a.member_id
     and g.revoked_at is null and g.granted_at<=now() and (g.expires_at is null or g.expires_at>now())
     and (g.capability='assign_all' or (g.capability='assign_one' and g.target_staff_id=t.id and g.target_member_id=t.member_id))))
 loop
  insert into operations_private.items(group_id,type,title,body,author_id,assignee_id,reviewer_id,due_date,due_time,assigned_at,guide_id,routine_id,cycle_day)
   values(gen_random_uuid(),'task',r.title,r.body,r.author_id,r.assignee_id,r.reviewer_id,d,r.due_time,now(),r.guide_id,r.id,d)
   on conflict(routine_id,cycle_day) do nothing returning * into w;
  if found then
   insert into operations_private.history(target_id,kind,actor_id,action,after_data) values(w.id,'work',r.author_id,'work_repeat',to_jsonb(w));
   total:=total+1;
  end if;
 end loop;
 return total;
end $$;

create function operations_private.library(who uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('personnel',monc_access.allowed('personnel'),'mvp',monc_access.allowed('mvp'),'finance',monc_access.allowed('finance'),
  'guides',coalesce((select jsonb_agg(to_jsonb(g) order by g.title) from operations_private.guides g),'[]'),
  'routines',coalesce((select jsonb_agg(to_jsonb(q)-'author_member'-'target_member'-'review_member' order by q.active desc,q.created_at desc) from operations_private.routines q),'[]'),
  'learning',coalesce((select jsonb_agg(to_jsonb(a) order by a.staff_id,a.guide_id) from (
   select r.staff_id,r.guide_id,r.grant_key,r.critical,l.submitted_at,l.version,
      case when r.critical then r.trained_at else l.submitted_at end completed,
      l.approved_by, r.staff_id<>who and (monc_access.allowed('personnel') or monc_access.allowed('assign',r.staff_id)) can_sign
   from operations_private.required_guides r left join operations_private.learning l using(staff_id,member_id,guide_id,grant_key)
   where r.staff_id=who or monc_access.allowed('personnel') or monc_access.allowed('assign',r.staff_id)
  ) a),'[]'));
$$;
create function operations_private.edit_library(a text,p jsonb,who uuid) returns jsonb language plpgsql set search_path='' as $$
declare g operations_private.guides; r operations_private.required_guides; q operations_private.routines;
 m boolean:=monc_access.allowed('personnel'); gid uuid:=nullif(p->>'guide_id','')::uuid;
 dest uuid:=nullif(p->>'target','')::uuid; rev uuid:=nullif(p->>'reviewer','')::uuid;
 k text:=coalesce(p->>'audience','none'); u text; own operations_private.staff; old jsonb;
begin
 select * into strict own from operations_private.staff where id=who;
 if a='work_routine_toggle' then
  select * into q from operations_private.routines where id=(p->>'id')::uuid for update;
  if q.id is null or (not m and q.author_id<>who) then raise exception 'forbidden' using errcode='42501';end if;
  if q.revision is distinct from (p->>'revision')::int then raise exception 'conflict';end if;
  old:=to_jsonb(q);
  update operations_private.routines set active=not active,revision=revision+1 where id=q.id returning * into q;
  insert into operations_private.history(target_id,kind,actor_id,action,before_data,after_data)
    values(q.id,'routine',who,a,old,to_jsonb(q));
  if q.active then perform operations_private.run_routines();end if;
  return jsonb_build_object('active',q.active);
 end if;
 select * into g from operations_private.guides where id=gid for update;
 if gid is not null and g.id is null then raise exception 'not_found';end if;
 if a='work_guide' then
  if gid is not null and not m and g.author_id is distinct from who then raise exception 'forbidden' using errcode='42501';end if;
  if gid is not null and g.version is distinct from (p->>'version')::int then raise exception 'conflict';end if;
  if g.audience in ('consult','card','transfer','refund') then k:=g.audience;
  elsif k in ('consult','card','transfer','refund') then raise exception 'forbidden' using errcode='42501';end if;
  if not m then k:=coalesce(g.audience,'none');end if;
  foreach u in array array[p->>'resource',p->>'video'] loop
   if coalesce(trim(u),'')<>'' and (length(u)>2048 or trim(u)!~'^https://[^/[:space:]]+[^[:space:]]*$') then raise exception 'bad_link';end if;
  end loop;
  if p->'steps' is null or jsonb_typeof(p->'steps')<>'array' or exists(select 1 from jsonb_array_elements(p->'steps') v
     where jsonb_typeof(v)<>'string' or length(trim(v#>>'{}')) not between 1 and 300)
     then raise exception 'bad_steps';end if;
  if g.id is null then
   insert into operations_private.guides(author_id,title,instructions,caution,resource,video,steps,audience,weight)
    values(who,trim(p->>'title'),trim(p->>'instructions'),coalesce(trim(p->>'caution'),''),nullif(trim(p->>'resource'),''),
      nullif(trim(p->>'video'),''),p->'steps',k,case when m then coalesce((p->>'weight')::int,1) else 1 end) returning * into g;
  else
   update operations_private.guides set title=trim(p->>'title'),instructions=trim(p->>'instructions'),caution=coalesce(trim(p->>'caution'),''),
    resource=nullif(trim(p->>'resource'),''),video=nullif(trim(p->>'video'),''),steps=p->'steps',audience=k,
    weight=case when m then coalesce((p->>'weight')::int,g.weight) else g.weight end,
    updated_at=now(),version=version+1 where id=g.id returning * into g;
  end if;
  insert into operations_private.guide_versions(guide_id,version,editor,snapshot) values(g.id,g.version,who,to_jsonb(g));
  return jsonb_build_object('id',g.id,'version',g.version);
 end if;
 if g.id is null then raise exception 'not_found';end if;
 if a='work_routine' then
  if dest is null or not monc_access.allowed('assign',dest) or rev=dest
   or (rev is not null and not exists(select 1 from monc_access.active_staff b where b.id=rev and b.work))
  then raise exception 'forbidden' using errcode='42501';end if;
  if cardinality(array(select v from jsonb_array_elements_text(p->'weekdays') v))=0 and nullif(p->>'month_day','') is null then raise exception 'pick_days';end if;
  if not isfinite((p->>'starts')::date) or (p->>'starts')::date<(now() at time zone 'Asia/Seoul')::date
    or ((p->>'starts')::date=(now() at time zone 'Asia/Seoul')::date and (p->>'due_time')::time<date_trunc('minute',now() at time zone 'Asia/Seoul')::time)
  then raise exception 'new_due_required';end if;
  insert into operations_private.routines(guide_id,title,body,author_id,author_member,assignee_id,target_member,reviewer_id,review_member,
    starts,ends,due_time,weekdays,month_day)
   values(g.id,trim(p->>'title'),coalesce(p->>'body',''),who,own.member_id,dest,
    (select member_id from operations_private.staff where id=dest),rev,(select member_id from operations_private.staff where id=rev),
    (p->>'starts')::date,nullif(p->>'ends','')::date,(p->>'due_time')::time,array(select v::int from jsonb_array_elements_text(p->'weekdays') v),
    nullif(p->>'month_day','')::int) returning * into q;
  insert into operations_private.history(target_id,kind,actor_id,action,after_data) values(q.id,'routine',who,a,to_jsonb(q));
  perform operations_private.run_routines();
  return jsonb_build_object('id',q.id);
 end if;
 select * into r from operations_private.required_guides t where t.guide_id=gid and t.staff_id=dest and t.grant_key=(p->>'grant_key')::uuid;
 if r.guide_id is null or (p->>'version')::int is distinct from g.version then raise exception 'conflict';end if;
 if a='work_learn' then
  if who<>dest then raise exception 'forbidden' using errcode='42501';end if;
  if p->'checked' is distinct from g.steps then raise exception 'check_all';end if;
  insert into operations_private.learning(staff_id,member_id,guide_id,grant_key,version)
    values(who,own.member_id,g.id,r.grant_key,g.version)
    on conflict(staff_id,member_id,guide_id,grant_key) do update set version=g.version,submitted_at=now()
      where operations_private.learning.approved_at is null and operations_private.learning.version<>g.version;
 elsif a='work_sign' then
  if who=dest or not (m or monc_access.allowed('assign',dest)) or not r.critical then raise exception 'forbidden' using errcode='42501';end if;
  update operations_private.learning set approved_at=now(),approved_by=who
   where staff_id=dest and member_id=r.member_id and guide_id=g.id and grant_key=r.grant_key and version=g.version and approved_at is null;
  if not found then raise exception 'submission_required';end if;
  update monc_access.grants set trained_at=now(),trained_by=who
    where id=r.grant_key and staff_id=dest and member_id=r.member_id and capability=r.audience
      and trained_at is null and revoked_at is null and granted_at<=now() and (expires_at is null or expires_at>now());
  if not found then raise exception 'conflict';end if;
 else raise exception 'unknown_action';end if;
 insert into operations_private.history(target_id,kind,actor_id,action,after_data) values(g.id,'training',who,a,
    jsonb_build_object('staff',dest,'version',g.version,'grant',r.grant_key));
 return '{"ok":true}';
end $$;

revoke all on function operations_private.task_type(),operations_private.library(uuid),
 operations_private.run_routines(),operations_private.edit_library(text,jsonb,uuid) from public,anon,authenticated,service_role;
do $patch$
declare f text:=pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure);
begin
 f:=replace(f,'elsif a=''work_inbox'' then',$new$
 elsif a='work_library' then return operations_private.library(actor.id);
 elsif a='work_versions' then
  return jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(v) order by v.version desc) from operations_private.guide_versions v
    where v.guide_id=(p->>'id')::uuid),'[]'));
 elsif a='work_inbox' then$new$);
 f:=replace(f,'elsif a=''work_read'' then',$new$
 elsif a in ('work_guide','work_routine','work_routine_toggle','work_learn','work_sign') then
  result:=operations_private.edit_library(a,p,actor.id);
 elsif a='work_read' then$new$);
 f:=replace(f,'if reviewer=any(assigned) then',$new$
 if nullif(p->>'credit_root','') is not null and not exists(select 1 from operations_private.items i
    where i.id=(p->>'credit_root')::uuid and i.type='task' and i.credit_root is null and i.assignee_id=all(assigned)
    and i.visibility=scope_key and operations_private.can_read(i,actor.id)) then raise exception 'invalid_root';end if;
 if reviewer=any(assigned) then$new$);
 f:=replace(f,'due_time,visibility,assigned_at)'||chr(10)||' values(group_id,','due_time,visibility,assigned_at,guide_id,credit_root)'||chr(10)||' values(group_id,');
 f:=replace(f,'deadline,scope_key,now()) returning * into w;', $new$deadline,scope_key,now(),
   case when p->>'type'='task' then nullif(p->>'guide_id','')::uuid end,nullif(p->>'credit_root','')::uuid) returning * into w;$new$);
 if strpos(f,'operations_private.edit_library(a,p,actor.id)')=0 or strpos(f,'operations_private.library(actor.id)')=0
  or strpos(f,'assigned_at,guide_id,credit_root)')=0 or strpos(f,'invalid_root')=0 then raise exception '2-3 업무 저장 구간 확인 필요';end if;
 execute f;
end $patch$;
commit;
notify pgrst,'reload schema';
