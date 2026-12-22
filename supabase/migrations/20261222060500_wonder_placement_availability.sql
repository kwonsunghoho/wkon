-- 반 편성 관리자에게만 제출한 희망 요일 한 항목을 제공한다. 전체 추가 답변은 반환하지 않는다.
begin;
set local lock_timeout='3s';
do $$
declare
  src text := pg_get_functiondef('wonder_private.placement(jsonb)'::regprocedure);
  old_fields text := $before$jsonb_build_object('seq',m.seq,'planned',m.planned)$before$;
  new_fields text := $after$jsonb_build_object('seq',m.seq,'planned',m.planned,
          'preferred_day',case when first_cohort then (
            select nullif(btrim(v.answers->'extra'->>'수업 희망 요일 : 화요일  or 토요일 중 택1 (복수 선택가능합니다)'),'')
            from wonder_private.versions v where v.app_id=a.id and v.version=a.version
          ) end)$after$;
begin
  if strpos(src,old_fields)=0 then raise exception '반 편성 조회 함수의 변경 내역을 확인해 주세요.'; end if;
  execute replace(src,old_fields,new_fields);
end $$;
commit;
