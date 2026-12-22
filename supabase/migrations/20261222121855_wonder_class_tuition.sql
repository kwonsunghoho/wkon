begin;
set local lock_timeout='3s';

-- 수강료만 집계한다. 신청비, 외부 결제, 환급 기록은 다루지 않는다.
create index wonder_tuition_history on wonder_private.events (program_id,app_id,id desc)
where action in ('payment','tuition_method','tuition_payment_plan') and detail->>'kind'='tuition';

create function wonder_private.class_tuition(act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  program uuid:=(p->>'program')::uuid;
  g wonder_private.programs;
  a wonder_private.applications;
  last_id bigint;
  method text:=p->>'method';
  items jsonb;
begin
  if public.is_admin() is not true then
    raise exception '관리자만 수강료를 관리할 수 있습니다.' using errcode='42501';
  end if;
  if act='confirm' then
    select * into strict g from wonder_private.programs where id=program for update;
    select * into a from wonder_private.applications
      where id=(p->>'app')::uuid and program_id=g.id for update;
    if not found or a.enrollment_id is null or a.enrollment_id is distinct from (p->>'enrollment')::uuid
      or a.class_id is distinct from (p->>'group')::uuid or a.final_result is distinct from 'passed'
      or a.reply='declined' or a.refund_state is not null or not exists (
        select 1 from wonder_private.groups gr join academy_private.enrollments e on e.course_id=gr.course_id
        where gr.id=a.class_id and gr.kind='class' and gr.program_id=g.id and e.id=a.enrollment_id
        and e.member_id=a.member_id and e.status='active'
      ) then raise exception '수강 등록이나 반이 변경됐습니다. 명단을 다시 확인해 주세요.'; end if;
    if method is null or method not in ('card','transfer') then raise exception '결제수단을 선택해 주세요.'; end if;
    select id into last_id from wonder_private.events
      where program_id=g.id and app_id=a.id and action in ('payment','tuition_method','tuition_payment_plan')
      and detail->>'kind'='tuition' order by id desc limit 1;
    if a.tuition_pay<>'pending' or coalesce(last_id,0)::text is distinct from p->>'revision'
      or (g.policy->>'tuition') is distinct from p->>'amount' then
      raise exception '수강료 기록이 변경됐습니다. 명단을 새로고침해 주세요.' using errcode='40001';
    end if;
    -- 기존 관리자 수강료 처리와 동일한 승인 검사 및 담당자 이력을 사용한다.
    perform wonder_private.decision('payment',jsonb_build_object(
      'app',a.id,'kind','tuition','value','confirmed','method',method,'previous','pending',
      'source','class_list','amount',g.policy->'tuition','previous_event',last_id),u);
  elsif act='list' then
    select * into strict g from wonder_private.programs where id=program;
  else raise exception '수강료 요청을 확인해 주세요.';
  end if;

  select coalesce(jsonb_object_agg(x.id,jsonb_build_object(
    'status',x.tuition_pay,'revision',coalesce(ev.id,0)::text,
    'method',case when ev.detail->>'value'=x.tuition_pay and ev.detail->>'method' in ('card','transfer')
                  then ev.detail->>'method' end,
    'planned',case when x.tuition_pay='pending' and ev.action='tuition_payment_plan'
                   then ev.detail->>'planned_on' end,
    'group',x.class_id,'enrollment',x.enrollment_id,
    'can_confirm',x.tuition_pay='pending' and x.final_result='passed' and x.reply is distinct from 'declined'
      and x.refund_state is null and e.status='active'
  )),'{}'::jsonb) into items
  from wonder_private.applications x
  join wonder_private.groups gr on gr.id=x.class_id and gr.program_id=x.program_id and gr.kind='class'
  join academy_private.enrollments e on e.id=x.enrollment_id and e.member_id=x.member_id and e.course_id=gr.course_id
  left join lateral (
    select v.id,v.action,v.detail from wonder_private.events v
    where v.program_id=x.program_id and v.app_id=x.id
      and v.action in ('payment','tuition_method','tuition_payment_plan') and v.detail->>'kind'='tuition'
    order by v.id desc limit 1
  ) ev on true
  where x.program_id=g.id;
  return jsonb_build_object('amount',g.policy->>'tuition','items',items);
end $$;
create function public.wonder_class_tuition(act text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select wonder_private.class_tuition(act,p)
$$;
revoke all on function wonder_private.class_tuition(text,jsonb),public.wonder_class_tuition(text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function wonder_private.class_tuition(text,jsonb),public.wonder_class_tuition(text,jsonb) to authenticated;
commit;
