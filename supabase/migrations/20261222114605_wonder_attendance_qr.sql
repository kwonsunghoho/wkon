begin;
set local lock_timeout='3s';
-- 출석부에 반환되는 회차 정보와 QR 발급 값을 분리한다.
create table wonder_private.attendance_windows (
  session_id uuid primary key references wonder_private.class_sessions on delete cascade,
  code uuid unique not null default gen_random_uuid(),
  expires_at timestamptz not null
);
alter table wonder_private.attendance_windows enable row level security;
revoke all on wonder_private.attendance_windows from public,anon,authenticated,service_role;

create function wonder_private.clear_attendance_window() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from wonder_private.attendance_windows where session_id=old.id;
  return new;
end $$;
revoke all on function wonder_private.clear_attendance_window() from public,anon,authenticated,service_role;
create trigger invalidate_attendance_qr after update of starts_at,group_id,cancelled on wonder_private.class_sessions
for each row execute function wonder_private.clear_attendance_window();

create function wonder_private.attendance_qr(act text, sid uuid, ticket uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=wonder_private.user_id();
  teacher boolean:=act in ('open','status','close');
  gr wonder_private.groups;
  s wonder_private.class_sessions;
  a wonder_private.applications;
  win wonder_private.attendance_windows;
  mark text;
  ts timestamptz;
  info jsonb;
begin
  if teacher is null or not teacher and act not in ('preview','attend') then
    raise exception '요청을 확인해 주세요.';
  end if;
  if not teacher then
    select session_id into sid from wonder_private.attendance_windows
      where code=ticket and expires_at>clock_timestamp();
  end if;
  select g.* into gr from wonder_private.groups g join wonder_private.class_sessions c on c.group_id=g.id
    where c.id=sid and g.kind='class';
  if not found then raise exception '만료되었거나 사용할 수 없는 QR입니다. 선생님께 새 QR을 요청해 주세요.'; end if;
  -- 수동 출석과 환급 승인에 쓰는 잠금 순서를 지킨다.
  if act in ('attend','open','close') then
    perform 1 from wonder_private.programs where id=gr.program_id for update;
  end if;
  if teacher and not (coalesce(public.is_admin(),false) or wonder_private.teaches(gr.id,u)) then
    raise exception '담당 선생님만 출석 QR을 관리할 수 있습니다.' using errcode='42501';
  end if;
  select * into s from wonder_private.class_sessions where id=sid and group_id=gr.id;
  if not found then raise exception '수업을 다시 선택해 주세요.'; end if;
  if act='close' then
    delete from wonder_private.attendance_windows where session_id=s.id and code=ticket;
    return jsonb_build_object('closed',true);
  end if;
  ts:=clock_timestamp();
  if s.cancelled or ts<s.starts_at or ts>=s.starts_at+interval '2 hours' then
    raise exception 'QR 출석은 수업 시작부터 2시간 동안만 가능합니다.';
  end if;
  if act='open' then
    insert into wonder_private.attendance_windows(session_id,expires_at)
      values(s.id,least(ts+interval '10 minutes',s.starts_at+interval '2 hours'))
    on conflict(session_id) do update set code=excluded.code,expires_at=excluded.expires_at
      where wonder_private.attendance_windows.expires_at<=ts;
  end if;
  select * into win from wonder_private.attendance_windows where session_id=s.id
    and (act='open' or code=ticket) and expires_at>ts;
  if not found then raise exception 'QR 출석이 종료됐습니다. 선생님께 새 QR을 요청해 주세요.'; end if;
  info:=jsonb_build_object('group',gr.name,'title',s.title,'start',s.starts_at,
    'expires',win.expires_at,'now',ts);
  if teacher then
    return info||jsonb_build_object('code',win.code,'present',(select count(*) from
      wonder_private.session_attendance where session_id=s.id and status='present'));
  end if;
  -- 로그인한 본인만 허용한다. 과거 반 이력이나 다른 수강생 번호로 출석할 수 없다.
  select x.* into a from wonder_private.applications x
    join academy_private.enrollments e on e.id=x.enrollment_id and e.member_id=u
    join wonder_private.groups g on g.id=x.class_id and g.course_id=e.course_id
    where x.member_id=u and x.class_id=gr.id and x.program_id=gr.program_id
      and x.final_result='passed' and x.reply is distinct from 'declined'
      and e.status='active' and (s.starts_at at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on
      and (ts at time zone 'Asia/Seoul')::date between e.starts_on and e.ends_on;
  if not found then raise exception '이 수업에 배정된 수강생 계정으로 로그인해 주세요.'; end if;
  select status into mark from wonder_private.session_attendance where session_id=s.id and app_id=a.id;
  if mark is null and a.refund_state is not null then raise exception '환급 승인 후에는 출석을 바꿀 수 없습니다.'; end if;
  if mark is null and act='attend' then
    insert into wonder_private.session_attendance(session_id,app_id,status) values(s.id,a.id,'present');
    update wonder_private.class_sessions set revision=revision+1 where id=s.id;
    insert into wonder_private.events(program_id,app_id,actor,action,detail)
      values(gr.program_id,a.id,u,'qr_attendance',jsonb_build_object('session',s.id,'status','present'));
    mark:='present';
  end if;
  return info||jsonb_build_object('status',mark);
end $$;
create function public.wonder_attendance_qr(act text,sid uuid default null,ticket uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
  select wonder_private.attendance_qr(act,sid,ticket)
$$;
revoke all on function wonder_private.attendance_qr(text,uuid,uuid),public.wonder_attendance_qr(text,uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function wonder_private.attendance_qr(text,uuid,uuid),public.wonder_attendance_qr(text,uuid,uuid) to authenticated;
commit;
