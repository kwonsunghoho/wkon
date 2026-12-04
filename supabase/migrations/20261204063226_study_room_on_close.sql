begin;

-- 조장·관리자의 실제 모집 마감과 같은 트랜잭션에 방을 연결한다.
create or replace function monc_community.open_room_on_study_close()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into monc_community.study_rooms(study_id)
  select id from monc_community.studies where id=new.target_id and status='closed'
  on conflict (study_id) do nothing;
  return new;
end;
$$;

revoke all on function monc_community.open_room_on_study_close() from public, anon, authenticated;

drop trigger if exists open_room_on_study_close on monc_community.audit;
create trigger open_room_on_study_close
after insert on monc_community.audit for each row
when (new.action='study-close')
execute function monc_community.open_room_on_study_close();

-- 마지막 운영 이력이 모집 마감인 기존 스터디에 누락된 방을 연결한다.
insert into monc_community.study_rooms(study_id)
select s.id from monc_community.studies s
where s.status='closed'
  and exists (select 1 from monc_community.study_members m where m.study_id=s.id and m.user_id=s.owner_id and m.role='owner')
  and (select a.action from monc_community.audit a where a.target_id=s.id
       and a.action in ('study-close','ops:delete-unrecruited-room') order by a.id desc limit 1)='study-close'
on conflict (study_id) do nothing;

commit;
