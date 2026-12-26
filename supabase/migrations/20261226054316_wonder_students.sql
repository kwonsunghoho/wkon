-- 교육·환급 명단에서는 학생별로 여러 DAY의 제출 여부를 확인한다.
-- 전체 기수에 수강 권한 검사를 반복하지 않도록 해당 DAY의 후보를 먼저 확정한다.
begin;
set local lock_timeout = '3s';

create or replace function wonder_private.challenge_link(tid uuid, student uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('day',p.num,'code',p.code,
    'mission',case when count(m.id)=1 then min(m.id::text) end,
    'at',case when count(m.id)=1 then min(ans.created_at) end)
  from wonder_private.mission_slots s
  join wonder_private.groups gr on gr.id=s.group_id and gr.kind='class'
  join wonder_private.programs g on g.id=gr.program_id
  join academy_private.tasks t on t.id=s.task_id and t.course_id=gr.course_id
  cross join lateral wonder_private.challenge_plan(t.prompt,s.planned_on,nullif(g.policy->>'training_start','')::date) p
  left join lateral (
    with candidates as materialized (
      select d.id,d.round_id,d.opens_at
      from challenge_room_data.missions first_m
      join public.challenge_rounds r on r.id=first_m.round_id
      join challenge_room_data.missions d on d.round_id=r.id
      where first_m.day_no=1 and first_m.release_date=p.monday and r.challenge=p.code
        and d.day_no=p.num and d.opens_at<=now()
    )
    select c.id,c.opens_at from candidates c
    where (challenge_room_data.eligible(student,c.round_id) or
      (wonder_private.registered(student,c.round_id) and exists(select from challenge_room_data.answers saved
        where saved.mission_id=c.id and saved.member_id=student)))
      and not challenge_room_data.admin_joined(student,c.round_id)
  ) m on true
  left join challenge_room_data.answers ans on ans.mission_id=m.id and ans.member_id=student
    and ans.created_at between m.opens_at and now()
  where s.task_id=tid and s.planned_on=(t.due_at at time zone 'Asia/Seoul')::date
  group by p.num,p.code
$$;
revoke all on function wonder_private.challenge_link(uuid,uuid) from public,anon,authenticated,service_role;
commit;
