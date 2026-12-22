-- 홈페이지 관리자와 학원 경영 권한은 별개다. 기존 직원 직무와 배정만 사용한다.
begin;
create function monc_access.management() returns boolean language sql stable set search_path='' as $$
 select monc_access.owner_staff() or (monc_access.allowed('personnel') and monc_access.allowed('finance'))
$$;
create function monc_access.workspace() returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
   'management',monc_access.management(),
   'researcher',exists(select 1 from operations_private.staff where member_id=auth.uid()) and not monc_access.management(),
   'intake',monc_access.allowed('consult') or monc_access.allowed('register') or monc_access.allowed('card')
      or monc_access.allowed('transfer') or (monc_access.management() and monc_access.allowed('refund')),
   'card',monc_access.allowed('card'),'transfer',monc_access.allowed('transfer'),
   'refund',monc_access.management() and monc_access.allowed('refund'))
$$;

-- 월 기준은 결제일. 실적은 결제 기록자가 아니라 최종 상담자에게 귀속한다.
create function operations_private.sales_month(who uuid,p jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare
 lo date:=date_trunc('month',coalesce((p->>'day')::date,(now() at time zone 'Asia/Seoul')::date))::date;
 team boolean:=monc_access.management();
begin
 if not isfinite(lo) or not exists(select 1 from monc_access.active_staff where member_id=auth.uid() and work and id=who)
   then raise exception 'forbidden' using errcode='42501';end if;
 return (with visible as (
    select s.counselor,s.sold_on,s.months,s.amount,s.refunded
    from operations_private.sales s
    where (team or s.counselor=who) and s.sold_on>=lo and s.sold_on<lo+interval '1 month'
 ), by_person as (
    select counselor,count(*) filter(where amount>refunded) as registrations,sum(amount-refunded) as net
    from visible group by counselor
 )
 select jsonb_build_object('team',team,'month',lo,
   'registrations',count(*) filter(where amount>refunded),'gross',coalesce(sum(amount),0),
   'refunds',coalesce(sum(refunded),0),'net',coalesce(sum(amount-refunded),0),
   'people',case when team then coalesce((select jsonb_agg(to_jsonb(z) order by z.net desc,z.counselor) from by_person z),'[]') else '[]'::jsonb end,
   'entries',coalesce(jsonb_agg(jsonb_build_object('day',sold_on,'months',months,'amount',amount,'refunded',refunded)
     ||case when team then jsonb_build_object('counselor',counselor) else '{}'::jsonb end
     order by sold_on desc,amount desc,refunded desc,months),'[]'))
 from visible);
end $$;
revoke all on function monc_access.management(),monc_access.workspace(),operations_private.sales_month(uuid,jsonb)
 from public,anon,authenticated,service_role;

-- 공지와 자신이 참여하는 업무만 공유한다. 민감 업무의 기존 참여자 조건은 유지한다.
create or replace function operations_private.can_read(t operations_private.items,who uuid) returns boolean
language sql stable set search_path='' as $$
 select (t.visibility='team' and (t.type='notice' or monc_access.management()))
   or (operations_private.scope_ok(who,t.visibility) and (who=t.author_id or who=t.assignee_id or who is not distinct from t.reviewer_id))
$$;

-- 기존 인증, 쓰기 잠금, 영수증 중복 검사와 환불 이력을 그대로 유지한다.
do $patch$
declare f text; k text;
begin
 f:=pg_get_functiondef('operations_private.dispatch(text,jsonb)'::regprocedure);
 if strpos(f,'monc_access.staff_context()')=0 or strpos(f,'elsif a=''work_report'' then')=0 then raise exception '직원 기준 확인';end if;
 f:=replace(f,'monc_access.staff_context()','monc_access.staff_context()||monc_access.workspace()');
 f:=replace(f,'elsif a=''work_report'' then',$s$elsif a='work_sales_month' then return operations_private.sales_month(actor.id,p);
 elsif a='work_report' then$s$);
 k:='adm:=monc_access.allowed(''personnel'');';
 if strpos(f,k)=0 then raise exception '업무 쓰기 기준 확인';end if;
 f:=replace(f,k,k||$s$
 if a in ('work_sale','work_refund') and not monc_access.management() then raise exception 'forbidden' using errcode='42501';end if;
 $s$);
 execute f;
 f:=pg_get_functiondef('operations_private.report(uuid,jsonb)'::regprocedure);
 k:='finance boolean:=monc_access.allowed(''finance'');';
 if strpos(f,k)=0 then raise exception '성과 보고 기준 확인';end if;
 f:=replace(f,k,'finance boolean:=monc_access.management() and monc_access.allowed(''finance'');');
 f:=replace(f,'manager boolean:=monc_access.allowed(''mvp'');','manager boolean:=monc_access.management() and monc_access.allowed(''mvp'');');
 execute f;

 f:=pg_get_functiondef('academy_private.admission_board(uuid,jsonb)'::regprocedure);
 k:='refund or money or (a.method=''card'' and card) or (a.method=''transfer'' and bank)';
 if strpos(f,k)=0 or strpos(f,'and (q='''' or strpos(a.code,q)>0)')=0 then raise exception '상담 목록 기준 확인';end if;
 f:=replace(f,k,'monc_access.management()');
 f:=replace(f,'refund boolean:=monc_access.allowed(''refund'')','refund boolean:=monc_access.management() and monc_access.allowed(''refund'')');
 f:=replace(f,'money boolean:=monc_access.allowed(''finance'')','money boolean:=monc_access.management()');
 f:=replace(f,'and (q='''' or strpos(a.code,q)>0)',$s$and (monc_access.management() or a.sale_id is null or a.counselor=actor)
    and (q='' or strpos(a.code,q)>0)$s$);
 execute f;
 f:=pg_get_functiondef('academy_private.intake_action(text,jsonb)'::regprocedure);
 k:='if a=''term_board'' then';
 if strpos(f,k)=0 then raise exception '환불 기준 확인';end if;
 f:=replace(f,k,$s$if a='term_refund' and not monc_access.management() then raise exception 'forbidden' using errcode='42501';end if;
 $s$||k);
 execute f;

 -- 강의 직무가 있는 경영진은 일반반 전체를 관리한다. 학생별 만료와 원더몬크 규칙은 보존한다.
 f:=replace(pg_get_functiondef('academy_private.can_teach(uuid)'::regprocedure),chr(13),'');
 k:='else monc_access.allowed(''teach'') and exists(';
 if strpos(f,k)=0 then raise exception '강사 기준 확인';end if;
 f:=replace(f,k,'else monc_access.allowed(''teach'') and (monc_access.management() or exists(');
 f:=replace(f,'member_id=auth.uid())'||chr(10)||'  end','member_id=auth.uid()))'||chr(10)||'  end');
 execute f;
 f:=replace(pg_get_functiondef('monc_access.can_review(uuid,uuid)'::regprocedure),chr(13),'');
 k:='where t.member_id=auth.uid() and t.course_id=p_course and e.id=p_enrollment';
 if strpos(f,k)=0 then raise exception '피드백 기준 확인';end if;
 f:=replace(f,'from academy_private.staff t'||chr(10)||'    join academy_private.enrollments e on e.course_id=t.course_id','from academy_private.enrollments e');
 if strpos(f,'from academy_private.enrollments e')=0 then raise exception '수강 기준 확인';end if;
 f:=replace(f,k,'where ((not monc_access.wonder(p_course) and monc_access.management()) or exists(select 1 from academy_private.staff s where s.course_id=p_course and s.member_id=auth.uid())) and e.course_id=p_course and e.id=p_enrollment');
 execute f;
 f:=pg_get_functiondef('academy_private.can_open_book(uuid,uuid)'::regprocedure);
 k:='join academy_private.staff s on s.course_id=t.course_id and s.member_id=auth.uid()';
 if strpos(f,k)=0 then raise exception '로그북 기준 확인';end if;
 f:=replace(f,k,'');
 f:=replace(f,'where e.id=eid and e.course_id=cid','where academy_private.can_teach(cid) and e.id=eid and e.course_id=cid');
 if strpos(f,'where academy_private.can_teach(cid)')=0 then raise exception '로그북 담당 확인';end if;
 execute f;
end $patch$;
commit;
notify pgrst,'reload schema';
