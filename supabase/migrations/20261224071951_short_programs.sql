-- 기수별 무료 이용 범위. 원더몬크의 확정 명단은 복사하지 않고 수강 원장을 따른다.
begin;
set local lock_timeout='4s';

create table wonder_private.short_offers(
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(btrim(name)) between 1 and 48),
 cohort text not null check(length(btrim(cohort)) between 1 and 24),
 source_id uuid unique references wonder_private.programs on delete restrict,
 starts date, ends date,
 rounds uuid[] not null default '{}', courses text[] not null default '{}',
 revision int not null default 1,
 check ((starts is null and ends is null and source_id is not null)
     or (starts is not null and ends is not null and isfinite(starts) and isfinite(ends) and ends>=starts))
);
create unique index short_offer_name on wonder_private.short_offers(lower(btrim(name)),lower(btrim(cohort)));
create table wonder_private.short_members(
 offer_id uuid references wonder_private.short_offers on delete restrict,
 member_id uuid references public.members on delete cascade, primary key(offer_id,member_id)
);
create index short_by_member on wonder_private.short_members(member_id);
create table wonder_private.short_changes(
 id bigint generated always as identity primary key,offer_id uuid not null,operator_id uuid not null,
 changed_at timestamptz not null default now(),settings jsonb not null,added uuid[],removed uuid[]
);
alter table wonder_private.short_offers enable row level security;
alter table wonder_private.short_members enable row level security;
alter table wonder_private.short_changes enable row level security;
revoke all on wonder_private.short_offers,wonder_private.short_members,wonder_private.short_changes from public,anon,authenticated,service_role;

insert into wonder_private.short_offers(name,cohort,source_id,rounds,courses)
select '원더몬크','1기',p.id,array(select b.round_id from wonder_private.included_rounds b where b.program_id=p.id order by b.first_day),
  array['expression-advanced'] from wonder_private.programs p where p.slug='wonder-1';

-- 원래 개강/휴강 계산을 그대로 남겨 관리자가 날짜 자동 연동으로 돌아올 수 있다.
do $setup$
begin
 execute 'create view wonder_private.short_original with (security_invoker=true) as '||
    pg_get_viewdef('wonder_private.program_access'::regclass);
end $setup$;
create or replace view wonder_private.program_access with (security_invoker=true) as
 select a.app_id,a.member_id,a.group_id,a.program_id,
   greatest(a.opens_on,o.starts) opens_on,least(a.ends_on,o.ends) ends_on
 from wonder_private.short_original a left join wonder_private.short_offers o on o.source_id=a.program_id;
create view wonder_private.short_advanced with (security_invoker=true) as
 select p.* from wonder_private.program_access p left join wonder_private.short_offers o on o.source_id=p.program_id
 where o.id is null or 'expression-advanced'=any(o.courses);
create view wonder_private.short_roster with (security_invoker=true) as
 select o.id offer_id,p.member_id,p.opens_on,p.ends_on
 from wonder_private.short_offers o join wonder_private.program_access p on p.program_id=o.source_id
 union all
 select o.id,m.member_id,o.starts,o.ends from wonder_private.short_offers o
 join wonder_private.short_members m on m.offer_id=o.id
 join public.members u on u.id=m.member_id and u.archived_at is null and u.agreed_at is not null
 where o.source_id is null;
revoke all on wonder_private.short_original,wonder_private.short_advanced,wonder_private.short_roster from public,anon,authenticated,service_role;

-- 관리자 지정 이용권은 판매·좌석 예약과 구분한다. 정원제 및 전용 기수에는 직접 부여하지 않는다.
create view wonder_private.short_rounds with (security_invoker=true) as
 select s.member_id,o.id offer_id,o.name,o.cohort,r.id round_id,r.challenge,r.round,
   greatest(s.opens_on,r.program_start) opens_on,s.ends_on
 from wonder_private.short_roster s join wonder_private.short_offers o on o.id=s.offer_id and o.source_id is null
 join public.challenge_rounds r on r.id=any(o.rounds)
 where r.program_start is not null and r.admission_capacity is null
 and not exists(select from wonder_private.included_rounds b where b.round_id=r.id and b.exclusive_round);
revoke all on wonder_private.short_rounds from public,anon,authenticated,service_role;

create function wonder_private.has_short(student uuid,code text,rid uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select from wonder_private.short_rounds s where s.member_id=student and s.challenge=code
   and (rid is null or rid=s.round_id) and (now() at time zone 'Asia/Seoul')::date between s.opens_on and s.ends_on)
$$;
revoke all on function wonder_private.has_short(uuid,text,uuid) from public,anon,authenticated,service_role;

do $patch$
declare k text; src text;
begin
 src:=pg_get_functiondef('wonder_private.sync_advanced(uuid)'::regprocedure);
 if strpos(src,'from wonder_private.program_access')=0 then raise exception '심화 동기화 확인 필요'; end if;
 execute replace(src,'from wonder_private.program_access','from wonder_private.short_advanced');

 src:=pg_get_functiondef('wonder_private.can_open_included(uuid,uuid,text,uuid)'::regprocedure);
 k:='where z.registration_id=reg';
 if strpos(src,k)=0 then raise exception '지정 기수 확인 필요'; end if;
 execute replace(src,k,k||' and not exists(select from wonder_private.short_offers o
   where o.source_id=z.program_id and not (z.round_id=any(o.rounds)))');

 src:=pg_get_functiondef('wonder_private.my_program_access()'::regprocedure);
 k:='w.app_id=z.app_id and w.member_id=a.member_id';
 if strpos(src,k)=0 then raise exception '본인 기간 확인 필요'; end if;
 execute replace(src,k,k||' and not exists(select from wonder_private.short_offers o
   where o.source_id=z.program_id and not (z.round_id=any(o.rounds)))');

 src:=pg_get_functiondef('challenge_room_data.eligible(uuid,uuid)'::regprocedure);
 k:='(m.role=''admin'' and exists';
 if strpos(src,k)=0 then raise exception '챌린지 입장 확인 필요'; end if;
 execute replace(src,k,'wonder_private.has_short(m.id,r.challenge,r.id) or '||k);

 src:=pg_get_functiondef('public.is_challenge_participant(text)'::regprocedure);
 k:='  ) or exists (';
 if strpos(src,k)=0 then raise exception '제출 자격 확인 필요'; end if;
 execute replace(src,k,'  ) or wonder_private.has_short(auth.uid(),p_challenge,null) or exists (');
end $patch$;

-- 온라인 강의는 단기 기수별 발급 근거를 분리하고 기존 결제·재학생·원더몬크 수강권은 보존한다.
alter table public.online_enrollments add column short_offer_id uuid references wonder_private.short_offers;
create unique index short_course_once on public.online_enrollments(short_offer_id,member_id,course_id) where short_offer_id is not null;
do $patch$
declare origin text; src text; k text;
begin
 select pg_get_expr(conbin,conrelid) into strict origin from pg_constraint
 where conrelid='public.online_enrollments'::regclass and conname='online_enrollment_origin';
 alter table public.online_enrollments drop constraint online_enrollment_origin;
 execute 'alter table public.online_enrollments add constraint online_enrollment_origin check(
  case when short_offer_id is not null then not wonder_free and not academy_free and not admin_preview
    and payment_id is null and started_at is not null and expires_at is not null and started_at<expires_at
  else ('||origin||') end)';
 src:=pg_get_functiondef('public.oc_feedback_eligible(uuid,uuid)'::regprocedure);
 k:='where not e.wonder_free';
 if strpos(src,k)=0 then raise exception '개별 피드백 확인 필요'; end if;
 execute replace(src,k,k||' and e.short_offer_id is null');
end $patch$;

create function wonder_private.sync_short(target uuid default null) returns void language plpgsql set search_path='' as $$
declare today date:=(now() at time zone 'Asia/Seoul')::date;
begin
 perform pg_advisory_xact_lock(hashtextextended('monc:short-courses',0));
 update public.online_enrollments e set revoked_at=now()
 where e.short_offer_id is not null and (target is null or e.short_offer_id=target) and e.revoked_at is null
 and not exists(select from wonder_private.short_roster s join wonder_private.short_offers o on o.id=s.offer_id
   where o.source_id is null and s.offer_id=e.short_offer_id and s.member_id=e.member_id and e.course_id=any(o.courses)
     and today>=s.opens_on and (today<=s.ends_on or e.expires_at<=now()));
 insert into public.online_enrollments as e(short_offer_id,member_id,course_id,started_at,expires_at,access_days)
 select o.id,s.member_id,c.id,s.opens_on::timestamp at time zone 'Asia/Seoul',
   (s.ends_on+1)::timestamp at time zone 'Asia/Seoul',s.ends_on-s.opens_on+1
 from wonder_private.short_roster s join wonder_private.short_offers o on o.id=s.offer_id and o.source_id is null
 join public.online_courses c on c.id=any(o.courses) and c.published
 where (target is null or s.offer_id=target) and today between s.opens_on and s.ends_on
 on conflict(short_offer_id,member_id,course_id) where short_offer_id is not null do update set
   started_at=excluded.started_at,expires_at=excluded.expires_at,access_days=excluded.access_days,revoked_at=null
 where (e.started_at,e.expires_at) is distinct from (excluded.started_at,excluded.expires_at) or e.revoked_at is not null;
end $$;
revoke all on function wonder_private.sync_short(uuid) from public,anon,authenticated,service_role;
select cron.schedule('monc-short-daily','0 15 * * *','select wonder_private.sync_short()');

-- 보관·동의 철회 시 자정 전에 이용권을 회수하고 복구 시 남은 기간만 다시 연다.
create function wonder_private.short_member_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 for target in select offer_id from wonder_private.short_members where member_id=new.id loop
   perform wonder_private.sync_short(target);
 end loop;
 return new;
end $$;
revoke all on function wonder_private.short_member_changed() from public,anon,authenticated,service_role;
create trigger short_member_status after update of archived_at,agreed_at on public.members
 for each row when ((old.archived_at is null)<>(new.archived_at is null) or (old.agreed_at is null)<>(new.agreed_at is null))
 execute function wonder_private.short_member_changed();

create function wonder_private.short_api(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); target uuid; oldrow wonder_private.short_offers; offer wonder_private.short_offers;
 chosen uuid[]; added uuid[]; removed uuid[]; before_ids uuid[]; bounds record;
begin
 if actor is null then raise exception '로그인이 필요합니다' using errcode='42501'; end if;
 if action='mine' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',s.offer_id,'name',s.name,'cohort',s.cohort,
     'challenge',s.challenge,'round',s.round,'start',s.opens_on,'end',s.ends_on,
     'active',(now() at time zone 'Asia/Seoul')::date between s.opens_on and s.ends_on))
     from wonder_private.short_rounds s where s.member_id=actor),'[]');
 end if;
 if public.is_admin() is not true then raise exception '관리자 전용' using errcode='42501'; end if;
 if action='save' then
   target:=(p->>'id')::uuid;
   if target is not null then
     select * into oldrow from wonder_private.short_offers where id=target for update;
     if not found or (p->>'revision')::int is distinct from oldrow.revision then
       raise exception '다른 관리자가 먼저 변경했습니다. 새로고침 후 다시 확인해 주세요.';
     end if;
   end if;
   offer:=oldrow;
   offer.name:=btrim(p->>'name'); offer.cohort:=btrim(p->>'cohort');
   offer.starts:=(p->>'start')::date; offer.ends:=(p->>'end')::date;
   if offer.name is null or offer.cohort is null or offer.name='' or offer.cohort='' then raise exception '프로그램명과 기수를 입력해 주세요.'; end if;
   if jsonb_typeof(p->'rounds') is distinct from 'array' or jsonb_typeof(p->'courses') is distinct from 'array'
     or jsonb_typeof(p->'members') is distinct from 'array' then raise exception '설정 항목을 확인해 주세요.'; end if;
   offer.rounds:=array(select distinct v::uuid from jsonb_array_elements_text(p->'rounds') v);
   offer.courses:=array(select distinct v from jsonb_array_elements_text(p->'courses') v);
   chosen:=array(select distinct v::uuid from jsonb_array_elements_text(p->'members') v);
   if offer.source_id is null then
     if offer.starts is null or offer.ends is null then raise exception '이용 기간을 입력해 주세요.'; end if;
     if exists(select from unnest(chosen) x where not exists(select from public.members m
       where m.id=x and m.agreed_at is not null and m.archived_at is null)) then raise exception '선택한 회원의 가입 상태를 확인해 주세요.'; end if;
   else
     if cardinality(chosen)>0 or (offer.name,offer.cohort) is distinct from (oldrow.name,oldrow.cohort)
       then raise exception '자동 연동 기수는 원래 확정 명단을 사용합니다.'; end if;
     select min(opens_on) lo,max(ends_on) hi into bounds from wonder_private.short_original where program_id=offer.source_id;
     if offer.starts<bounds.lo or offer.ends>bounds.hi then raise exception '원래 수강 기간 안에서 설정해 주세요.'; end if;
   end if;
   if (offer.starts is null)<>(offer.ends is null) or offer.ends<offer.starts then raise exception '이용 기간을 확인해 주세요.'; end if;
   if exists(select from unnest(offer.rounds) x where not exists(
     select from public.challenge_rounds r where r.id=x and r.program_start is not null and
       ((offer.source_id is not null and exists(select from wonder_private.included_rounds b where b.program_id=offer.source_id and b.round_id=x))
       or (offer.source_id is null and r.admission_capacity is null and r.challenge in ('voice','expression','culture','answer','spinning')
         and r.program_start<=offer.ends and not exists(select from wonder_private.included_rounds b where b.round_id=x and b.exclusive_round)))))
     then raise exception '선택할 수 없는 챌린지 기수이거나 시작일이 이용 기간 이후입니다.'; end if;
   if exists(select from unnest(offer.courses) x where not exists(select from public.online_courses c
     where c.id=x and c.published and (offer.source_id is null or x='expression-advanced')))
     then raise exception '공개 강의를 확인해 주세요.'; end if;
   if target is null then
     insert into wonder_private.short_offers(name,cohort,starts,ends,rounds,courses)
       values(offer.name,offer.cohort,offer.starts,offer.ends,offer.rounds,offer.courses) returning * into offer;
     target:=offer.id;
   else
     update wonder_private.short_offers set name=offer.name,cohort=offer.cohort,starts=offer.starts,ends=offer.ends,
       rounds=offer.rounds,courses=offer.courses,revision=revision+1 where id=target returning * into offer;
   end if;
   before_ids:=array(select sm.member_id from wonder_private.short_members sm join public.members m on m.id=sm.member_id
     where sm.offer_id=target and m.archived_at is null and m.agreed_at is not null);
   added:=array(select unnest(chosen) except select unnest(before_ids));
   removed:=array(select unnest(before_ids) except select unnest(chosen));
   delete from wonder_private.short_members where offer_id=target and member_id=any(removed);
   insert into wonder_private.short_members(offer_id,member_id) select target,unnest(added);
   insert into wonder_private.short_changes(offer_id,operator_id,settings,added,removed) values(target,actor,to_jsonb(offer),added,removed);
   if offer.source_id is null then perform wonder_private.sync_short(target);
   else perform wonder_private.sync_advanced(); end if;
 elsif action is distinct from 'list' then raise exception '지원하지 않는 요청입니다.'; end if;

 return jsonb_build_object('saved',target,
  'offers',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'name',o.name,'cohort',o.cohort,
    'revision',o.revision,'linked',o.source_id is not null,'rounds',o.rounds,'courses',o.courses,
    'start',o.starts,'end',o.ends,'originalStart',bounds0.lo,'originalEnd',bounds0.hi,
    'available',array(select b.round_id from wonder_private.included_rounds b where b.program_id=o.source_id),
    'people',coalesce((select jsonb_agg(jsonb_build_object('id',s.member_id,'start',s.opens_on,'end',s.ends_on))
       from wonder_private.short_roster s where s.offer_id=o.id),'[]'))
    order by coalesce(o.starts,bounds0.lo) desc,o.name,o.cohort)
    from wonder_private.short_offers o left join lateral (select min(opens_on) lo,max(ends_on) hi
      from wonder_private.short_original where program_id=o.source_id) bounds0 on true),'[]'),
  'rounds',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'challenge',r.challenge,'round',r.round,
    'start',r.program_start,'reserved',r.admission_capacity is not null or exists(
      select from wonder_private.included_rounds b where b.round_id=r.id and b.exclusive_round))
    order by r.program_start desc,r.challenge) from public.challenge_rounds r where r.program_start is not null
    and r.challenge in ('voice','expression','culture','answer','spinning')),'[]'),
  'courses',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'title',c.title) order by c.title)
    from public.online_courses c where c.published),'[]'));
end $$;
create function public.short_programs(p_action text,p_data jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$ select wonder_private.short_api(p_action,p_data) $$;
revoke all on function public.short_programs(text,jsonb),wonder_private.short_api(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.short_programs(text,jsonb),wonder_private.short_api(text,jsonb) to authenticated;
commit;
