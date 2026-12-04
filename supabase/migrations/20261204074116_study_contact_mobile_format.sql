begin;

-- 신청과 재동의의 번호 검사만 바꾸고 배포된 RPC의 권한과 다른 분기를 유지한다.
do $migration$
declare
  definition text := pg_get_functiondef('public.community_member(text,jsonb)'::regprocedure);
  old_guard constant text := $guard$regexp_replace(coalesce(phone,''),'[^0-9]','','g') ~ '^01[0-9]{8,9}$'$guard$;
  new_guard constant text := $guard$public.monc_norm_phone(phone) ~ '^(0|82)1[0-9]{8,9}$'$guard$;
  old_count integer := (length(definition)-length(replace(definition,old_guard,'')))/length(old_guard);
  new_count integer := (length(definition)-length(replace(definition,new_guard,'')))/length(new_guard);
begin
  if old_count=0 and new_count=2 then return; end if;
  if old_count<>2 or new_count<>0 then
    raise exception '스터디 연락처 검사 변경 대상이 예상과 다릅니다.';
  end if;
  execute replace(definition,old_guard,new_guard);
end;
$migration$;

commit;
