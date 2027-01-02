-- 신청 마감과 최종 개강 판정은 별개다. 인원은 기존 판정과 동일하게 운영자를 제외한다.
create or replace function monc_community.open_monstudy_room_on_manual_close()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if exists (select from monc_community.studies s where s.id=new.study_id and s.status='open')
     and monc_community.study_seats(new.study_id)>=5 then
    insert into monc_community.study_rooms(study_id) values(new.study_id)
      on conflict(study_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function monc_community.open_monstudy_room_on_manual_close() from public,anon,authenticated;

-- 기존 수동 마감 처리에서 모집글과 기수를 잠근 뒤에만 실행한다.
create trigger open_monstudy_room_on_manual_close
after update of manual_closed on monc_community.monthly_rounds
for each row when (new.manual_closed and not old.manual_closed and new.decision is null)
execute function monc_community.open_monstudy_room_on_manual_close();

-- 이미 수동 마감한 기수도 같은 조건으로 연결한다. 재모집·자동 확정 시 같은 방을 보존한다.
insert into monc_community.study_rooms(study_id)
select m.study_id from monc_community.monthly_rounds m
join monc_community.studies s on s.id=m.study_id
where s.status='open' and m.manual_closed and m.decision is null
  and m.opens_at<=now() and now()<m.closes_at
  and monc_community.study_seats(m.study_id)>=5
on conflict(study_id) do nothing;
