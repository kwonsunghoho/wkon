-- 새 신청 직전 공개된 특강과 선택한 전체 일정을 한국 시각으로 다시 확인한다.
-- 확정된 신청·이미 승인된 주문의 복귀와 관리자 처리에는 영향을 주지 않는다.
create function public.lecture_selection_open(p_lecture uuid,p_slots uuid[])
returns boolean language sql stable security invoker set search_path='' as $$
  with clock as (select now() at time zone 'Asia/Seoul' as t),
       available as (
         select s.id from public.lecture_slots s,clock c
         where s.lecture_id=p_lecture and s.id=any(p_slots) and (s.seats_left is null or s.seats_left>0)
           and (s.slot_date is null or s.slot_date>c.t::date
             or (s.slot_date=c.t::date and (s.end_time is null or s.end_time>c.t::time)))
       )
  select exists(
    select 1 from public.special_lectures l,clock c
    where l.id=p_lecture and l.visible is true and (l.seats_left is null or l.seats_left>0)
      and (l.recruit_start is null or l.recruit_start<=c.t::date)
      and (l.recruit_end is null or l.recruit_end>=c.t::date)
      and case when cardinality(p_slots)=0 then
        not exists (select 1 from public.lecture_slots s where s.lecture_id=l.id)
        and (l.lecture_date is null or l.lecture_date>=c.t::date)
      else (select count(*) from available)=cardinality(p_slots) end
  )
$$;
revoke all on function public.lecture_selection_open(uuid,uuid[]) from public,anon;
grant execute on function public.lecture_selection_open(uuid,uuid[]) to authenticated;
