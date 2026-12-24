-- 일정은 팀이 조회하되, 일반 연구원의 쓰기는 단독 담당 일정으로 한정한다.
-- 수정·보관·복원·일괄 처리·인계 모두 같은 행을 거친다. 한 건이라도 거절되면 전체가 취소된다.
begin;
create function operations_private.guard_calendar_write() returns trigger
language plpgsql set search_path='' as $$
declare
  actor uuid;
begin
  -- 서버 내부 작업은 기존 권한을 유지한다. 회원 경로는 실제 로그인 계정으로만 판단한다.
  if auth.uid() is not null and monc_access.management() is not true then
    select id into actor from monc_access.active_staff where member_id=auth.uid() and schedule;
    if actor is null then raise exception 'calendar_read_only' using errcode='42501'; end if;
    if tg_op='INSERT' then
      -- 별도로 반 편성 권한을 받은 직원의 신규 수업 생성은 기존 수업 절차를 따른다.
      if new.staff_ids is distinct from array[actor] and not (
        monc_access.allowed('plan_class') is true and new.category='수업'
        and exists(select 1 from academy_private.terms t where t.course_id=new.series_id)
      ) then raise exception 'calendar_read_only' using errcode='42501'; end if;
    elsif old.staff_ids is distinct from array[actor] then
      raise exception 'calendar_read_only' using errcode='42501';
    end if;
    -- 본인 단독 일정 인계에는 기존 배정 권한을 다시 확인한다.
    if tg_op='UPDATE' and old.staff_ids is distinct from new.staff_ids then
      if cardinality(new.staff_ids)<>1 or not coalesce(monc_access.allowed('assign',new.staff_ids[1]),false)
      then raise exception 'calendar_read_only' using errcode='42501'; end if;
    end if;
  end if;
  if tg_op='DELETE' then return old;end if;
  return new;
end $$;
revoke all on function operations_private.guard_calendar_write() from public,anon,authenticated,service_role;
create trigger guard_calendar_write before insert or update or delete on operations_private.schedule
for each row execute function operations_private.guard_calendar_write();
commit;
