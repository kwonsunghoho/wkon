-- 기존 몬크 회원과 수업을 유지한 채 신규 편성과 상담 경로만 확대한다.
begin;
alter table academy_private.terms
 add column track text not null default 'regular' check(track in ('regular','short','one3','one6','ke20','pilot','care')),
 add column sessions int not null default 8 check(sessions between 1 and 8),
 add column valid_until date,
 add constraint term_access_window check((track='regular' and valid_until is null and sessions=8)
   or (track<>'regular' and valid_until is not null and isfinite(valid_until) and valid_until>=starts));
alter table academy_private.admissions add column track text not null default 'regular',
 drop constraint admissions_months_check,
 add constraint admissions_track_check check((track='regular' and (months is null or months in (6,12)))
  or (track in ('short','one3','one6','ke20','pilot','care') and months is not distinct from 0));
-- 0 表시는 기간 미입력이 아니라 등록 점수 제외 거래다.
alter table operations_private.sales drop constraint sales_months_check,
 add constraint sales_months_check check(months in (0,6,12));

-- 기존 권한 검사와 요청 중복 방지를 그대로 유지한다. 기준 함수가 달라졌으면 전체 변경을 중단한다.
do $expand$
declare f text; prior text;
begin
 f:=replace(pg_get_functiondef('operations_private.metrics(date,date)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$when x.months=6 then 7 else 9$old$,$new$when x.months=6 then 7 when x.months=12 then 9 else 0$new$);
 if prior=f then raise exception '기준 확인 · operations_private.metrics(date,date) 1';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.term_view(uuid)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$'title',c.title$old$,$new$'track',t.track,'sessions',t.sessions,'valid_until',t.valid_until,'title',c.title$new$);
 if prior=f then raise exception '기준 확인 · academy_private.term_view(uuid) 1';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.build_term(jsonb,uuid,boolean)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$old academy_private.terms; skip date;$old$,$new$old academy_private.terms; skip date;
 kind text:=coalesce(p->>'track','regular'); total int; expiry date;$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 1';end if;
 prior:=f;
 f:=replace(f,$old$cid:=old.course_id;$old$,$new$kind:=old.track;expiry:=old.valid_until;
  cid:=old.course_id;$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 2';end if;
 prior:=f;
 f:=replace(f,$old$pauses:='{}';$old$,$new$pauses:='{}';
  if kind<>'regular' then expiry:=(p->>'valid_until')::date;end if;$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 3';end if;
 prior:=f;
 f:=replace(f,$old$if coalesce(length(title)$old$,$new$total:=jsonb_array_length(slots);
 if kind not in ('regular','short','one3','one6','ke20','pilot','care') or total is null or total not between 1 and 8
  or total<>(case kind when 'regular' then 8 when 'care' then 8 when 'one3' then 3 when 'one6' then 6 when 'ke20' then 4 else total end)
 then raise exception 'invalid_timetable';end if;
 if coalesce(length(title)$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 4';end if;
 prior:=f;
 f:=replace(f,$old$ or jsonb_array_length(slots) is distinct from 8$old$,$new$$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 5';end if;
 prior:=f;
 f:=replace(f,$old$idx<8 loop$old$,$new$idx<total loop$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 6';end if;
 prior:=f;
 f:=replace(f,$old$if idx=0 then first_day$old$,$new$if kind<>'regular' and (expiry is null or not isfinite(expiry) or expiry<d) then raise exception 'expiry_short';end if;
  if idx=0 then first_day$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 7';end if;
 prior:=f;
 f:=replace(f,$old$starts,at_time,planner) values(cid,first_day,tm,actor)$old$,$new$starts,at_time,planner,track,sessions,valid_until) values(cid,first_day,tm,actor,kind,total,expiry)$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 8';end if;
 prior:=f;
 f:=replace(f,$old$'last',d-7$old$,$new$'last',d-7,'track',kind,'sessions',total,'valid_until',expiry$new$);
 if prior=f then raise exception '기준 확인 · academy_private.build_term(jsonb,uuid,boolean) 9';end if;
 f:=replace(f,'tm+interval ''2 hours''','tm+span');
 f:=replace(f,'total int; expiry date;','total int; expiry date; span interval;');
 f:=replace(f,'while idx<total loop',$time$span:=case when kind in ('one3','one6') then interval '90 minutes' else interval '2 hours' end;
 while idx<total loop$time$);
 -- 새 정규반은 최초 확정한 과목 순서를 공유한다. 담당 강사는 반별로 선택한다.
 f:=replace(f,'if skip is null or d>=skip then
   if exists(select 1 from operations_private.shared_days',$fixed$if kind='regular' and skip is null and exists(
    select 1 from academy_private.lessons a where a.seq=idx+1 and a.subject<>trim(slots->idx->>'subject')
      and a.course_id=(select r.course_id from academy_private.terms r where r.track='regular'
        and r.course_id is distinct from cid order by r.created_at,r.course_id limit 1)
  ) then raise exception 'common_curriculum';end if;
  if skip is null or d>=skip then
   if exists(select 1 from operations_private.shared_days$fixed$);
 if strpos(f,'common_curriculum')=0 then raise exception '공통 과목 기준 확인';end if;
 if strpos(f,'tm+span,array[teacher.id]')=0 then raise exception '수업 시간 기준 확인';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.admission_board(uuid,jsonb)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$'months',a.months$old$,$new$'track',a.track,'months',a.months$new$);
 if prior=f then raise exception '기준 확인 · academy_private.admission_board(uuid,jsonb) 1';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.intake_action(text,jsonb)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$months int; method text;$old$,$new$months int; method text; kind text:=coalesce(p->>'track','regular');$new$);
 if prior=f then raise exception '기준 확인 · academy_private.intake_action(text,jsonb) 1';end if;
 prior:=f;
 f:=replace(f,$old$if months is null or months not in(6,12)$old$,$new$if months is null or not ((kind='regular' and months in (6,12)) or (kind in ('short','one3','one6','ke20','pilot','care') and months=0))$new$);
 if prior=f then raise exception '기준 확인 · academy_private.intake_action(text,jsonb) 2';end if;
 prior:=f;
 f:=replace(f,$old$set counselor=actor,months=$old$,$new$set counselor=actor,track=tx.kind,months=$new$);
 if prior=f then raise exception '기준 확인 · academy_private.intake_action(text,jsonb) 3';end if;
 prior:=f;
 f:=replace(f,$old$if term.course_id is null or term.starts<today$old$,$new$if term.course_id is null or term.track<>x.track or term.starts<today$new$);
 if prior=f then raise exception '기준 확인 · academy_private.intake_action(text,jsonb) 4';end if;
 prior:=f;
 f:=replace(f,$old$l.seq=8 and$old$,$new$l.seq=term.sessions and$new$);
 if prior=f then raise exception '기준 확인 · academy_private.intake_action(text,jsonb) 5';end if;
 prior:=f;
 f:=replace(f,$old$if exists(select 1 from academy_private.admissions where id<>x.id$old$,$new$if term.track in ('one3','one6') and exists(select 1 from academy_private.admissions where id<>x.id and course_id=c and not closed)
    then raise exception 'private_full';end if;
   if exists(select 1 from academy_private.admissions where id<>x.id$new$);
 if prior=f then raise exception '기준 확인 · academy_private.intake_action(text,jsonb) 6';end if;
 prior:=f;
 f:=replace(f,$old$or term.starts+make_interval(months=>x.months)<=today$old$,$new$or term.track<>x.track or coalesce(term.valid_until,(term.starts+make_interval(months=>x.months))::date-1)<today$new$);
 if prior=f then raise exception '기준 확인 · academy_private.intake_action(text,jsonb) 7';end if;
 prior:=f;
 f:=replace(f,$old$student_name,term.starts,(term.starts+make_interval(months=>x.months))::date-1$old$,$new$student_name,term.starts,coalesce(term.valid_until,(term.starts+make_interval(months=>x.months))::date-1)$new$);
 if prior=f then raise exception '기준 확인 · academy_private.intake_action(text,jsonb) 8';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.final_class(uuid)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$and l.seq=8$old$,$new$order by l.seq desc limit 1$new$);
 if prior=f then raise exception '기준 확인 · academy_private.final_class(uuid) 1';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.assign_daily(jsonb)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$where t.course_id=cid) then raise exception 'forbidden'$old$,$new$where t.course_id=cid and t.track='regular') then raise exception 'forbidden'$new$);
 if prior=f then raise exception '기준 확인 · academy_private.assign_daily(jsonb) 1';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.my_learning()'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$'title',c.title$old$,$new$'title',c.title,'track',t.track,'sessions',t.sessions$new$);
 if prior=f then raise exception '기준 확인 · academy_private.my_learning() 1';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.access_end(academy_private.enrollments)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$where r.member_id=e.member_id$old$,$new$where t.track='regular' and exists(select 1 from academy_private.terms orig where orig.course_id=e.course_id and orig.track='regular')
    and r.member_id=e.member_id$new$);
 if prior=f then raise exception '기준 확인 · academy_private.access_end(academy_private.enrollments) 1';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.extend_media()'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$where course_id=new.course_id$old$,$new$where course_id=new.course_id and track='regular'$new$);
 if prior=f then raise exception '기준 확인 · academy_private.extend_media() 1';end if;
 prior:=f;
 f:=replace(f,$old$where m.work_id=w.id$old$,$new$where t.track='regular' and m.work_id=w.id$new$);
 if prior=f then raise exception '기준 확인 · academy_private.extend_media() 2';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.regular_access()'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$t.course_id=e.course_id$old$,$new$t.course_id=e.course_id and t.track='regular'$new$);
 if prior=f then raise exception '기준 확인 · academy_private.regular_access() 1';end if;
 execute f;

 f:=replace(pg_get_functiondef('academy_private.resource_usage(jsonb)'::regprocedure),chr(13),'');
 prior:=f;
 f:=replace(f,$old$t.course_id=e.course_id$old$,$new$t.course_id=e.course_id and t.track='regular'$new$);
 if prior=f then raise exception '기준 확인 · academy_private.resource_usage(jsonb) 1';end if;
 execute f;

 -- 미제출 목록을 실제로 볼 수 있는 담당자에게만 인계한다.
 f:=pg_get_functiondef('academy_private.follow_list()'::regprocedure);
 prior:=f;
 f:=replace(f,'join academy_private.terms r on r.course_id=y.course_id where y.member_id=x.member_id',$follow$join academy_private.practice r on r.enrollment_id=y.id
       where r.day=(now() at time zone 'Asia/Seoul')::date-1 and r.submitted_at is null
       and now()<academy_private.final_class(y.course_id)
       and monc_access.can_review(y.course_id,y.id) and y.member_id=x.member_id$follow$);
 if prior=f then raise exception '미제출 인계 기준 확인';end if;
 execute f;
end $expand$;
commit;
