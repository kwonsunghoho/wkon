-- 원더몬크 미션 관리에서 지정한 DAY만 연결한다. 반별 교육 주차는 개강일부터,
-- 챌린지 기수는 그 주 월요일부터 계산한다. 주말은 DAY에 포함하지 않는다.
begin;
set local lock_timeout = '3s';

create function wonder_private.challenge_plan(instruction text, planned date, first_day date)
returns table(code text, num int, monday date) language sql immutable set search_path='' as $$
  with tag as (
    select regexp_match(instruction,'^\[(보신각|영합각) DAY ([1-9]|10)\]') parts,
      first_day + ((planned-first_day)/7)*7 week_start
  )
  select case parts[1] when '보신각' then 'voice' else 'expression' end,
    parts[2]::int,week_start-(extract(isodow from week_start)::int-1)-7*((parts[2]::int-1)/5)
  from tag where parts is not null and planned>=first_day and extract(isodow from planned)<=5
    and extract(isodow from week_start)<=5
    and (parts[2]::int-1)%5=(extract(isodow from planned)::int-extract(isodow from week_start)::int+5)%5
    and (parts[2]::int-1)/5<=(planned-first_day)/7
$$;

-- 미션 식별자와 확정 시각만 반환한다. 답변, 녹음 주소, 공개 여부는 읽지 않는다.
create function wonder_private.challenge_link(tid uuid, student uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('day',p.num,'code',p.code,
    'mission',case when count(m.id)=1 then min(m.id::text) end,
    'at',case when count(m.id)=1 then min(ans.created_at) end)
  from wonder_private.mission_slots s
  join wonder_private.groups gr on gr.id=s.group_id and gr.kind='class'
  join wonder_private.programs g on g.id=gr.program_id
  join academy_private.tasks t on t.id=s.task_id and t.course_id=gr.course_id
  cross join lateral wonder_private.challenge_plan(t.prompt,s.planned_on,nullif(g.policy->>'training_start','')::date) p
  left join (
    challenge_room_data.missions first_m
    join public.challenge_rounds r on r.id=first_m.round_id
    join challenge_room_data.missions m on m.round_id=r.id
  ) on first_m.day_no=1 and first_m.release_date=p.monday and r.challenge=p.code and m.day_no=p.num
    and m.opens_at<=now() and challenge_room_data.eligible(student,r.id)
    and not challenge_room_data.admin_joined(student,r.id)
  left join challenge_room_data.answers ans on ans.mission_id=m.id and ans.member_id=student
    and ans.created_at between m.opens_at and now()
  where s.task_id=tid and s.planned_on=(t.due_at at time zone 'Asia/Seoul')::date
  group by p.num,p.code
$$;
revoke all on function wonder_private.challenge_plan(text,date,date),wonder_private.challenge_link(uuid,uuid)
  from public,anon,authenticated,service_role;

-- 기존 권한·예외·완주 처리는 보존한다. 설치된 함수의 교체 지점이 다르면 전체 중단한다.
do $migration$
declare
  def text;
  anchor text;
begin
  def := pg_get_functiondef('wonder_private.mission_progress(wonder_private.applications,wonder_private.programs)'::regprocedure);
  anchor := 'min(v.submitted_at) submitted_at';
  if strpos(def,anchor)=0 then raise exception '원더몬크 최초 제출 확인 필요'; end if;
  -- 같은 미션에 기존 수업 제출도 있으면 가장 이른 한 건으로 판정한다.
  execute replace(def,anchor,$src$least(min(v.submitted_at),
      case when bool_or((t.due_at at time zone 'Asia/Seoul')::date between en.starts_on and en.ends_on)
        and t.prompt like '[%각 DAY %' then (wonder_private.challenge_link(t.id,a.member_id)->>'at')::timestamptz end) submitted_at$src$);

  def := pg_get_functiondef('wonder_private.training(text,jsonb,uuid)'::regprocedure);
  anchor := 'jsonb_agg(t order by pos)';
  if strpos(def,anchor)=0 then raise exception '본인 미션 목록 확인 필요'; end if;
  execute replace(def,anchor,$src$jsonb_agg(t || jsonb_build_object('challenge',wonder_private.challenge_link((t->>'id')::uuid,u)) order by pos)$src$);

  def := pg_get_functiondef('wonder_private.daily_feed(text,jsonb)'::regprocedure);
  anchor := $src$to_jsonb(t)-'reason'$src$;
  if strpos(def,anchor)=0 then raise exception '본인 피드 확인 필요'; end if;
  execute replace(def,anchor,$src$(to_jsonb(t)-'reason') || jsonb_build_object('challenge',wonder_private.challenge_link(t.id,a.member_id))$src$);

  def := pg_get_functiondef('academy_private.dispatch(text,jsonb)'::regprocedure);
  anchor := 'select a.*,b.id work_id';
  if strpos(def,anchor)=0 then raise exception '내 수업 목록 확인 필요'; end if;
  def := replace(def,anchor,$src$select a.*,case when a.prompt like '[%각 DAY %' then wonder_private.challenge_link(a.id,uid) end challenge,b.id work_id$src$);
  anchor := $src$'task',to_jsonb(t)$src$;
  if strpos(def,anchor)=0 then raise exception '내 수업 상세 확인 필요'; end if;
  execute replace(def,anchor,anchor||$src$||case when e.member_id=uid and t.prompt like '[%각 DAY %'
    then jsonb_build_object('challenge',wonder_private.challenge_link(t.id,uid)) else '{}'::jsonb end$src$);

  def := replace(pg_get_functiondef('wonder_private.week_plan(text,jsonb)'::regprocedure),E'\r\n',E'\n');
  anchor := 'when exists(select 1 from academy_private.work w where w.task_id=t.id)';
  if strpos(def,anchor)=0 then raise exception '미션 수정 잠금 확인 필요'; end if;
  def := replace(def,anchor,$src$when t.prompt like '[%각 DAY %' and exists(
          select 1 from academy_private.enrollments en where en.course_id=t.course_id
            and s.planned_on between en.starts_on and coalesce(en.ends_on,s.planned_on)
            and wonder_private.challenge_link(t.id,en.member_id)->>'at' is not null
        ) then '챌린지 제출'
        $src$||anchor);
  anchor := E'if tid is null then\n';
  if strpos(def,anchor)=0 then raise exception '미션 등록 확인 필요'; end if;
  execute replace(def,anchor,$src$if entry->>'prompt' ~ '^\[(보신각|영합각) DAY' then
      if not exists(select 1 from wonder_private.challenge_plan(entry->>'prompt',planned,first_day)) then
        raise exception '챌린지 DAY 번호와 미션 날짜를 확인해 주세요. (%)',planned;
      end if;
      if exists(select 1 from wonder_private.mission_slots s join academy_private.tasks t on t.id=s.task_id
          where s.group_id=grp.id and s.planned_on=planned and t.id is distinct from tid
          and split_part(t.prompt,']',1)=split_part(entry->>'prompt',']',1)) then
        raise exception '같은 날짜에 같은 챌린지 DAY가 이미 있습니다.';
      end if;
    end if;
    $src$||anchor);
end $migration$;
commit;
