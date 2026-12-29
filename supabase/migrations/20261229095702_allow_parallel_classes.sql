-- 신규 편성 시 기존 관리자 화면의 시간표 미리보기에만 경고를 붙인다.
-- 강사 이름 원본·수업 제목·일정은 유지한다. 휴강 변경에는 기존 차단 규칙을 적용한다.
do $patch$
declare
 original text:=pg_get_functiondef('academy_private.build_term(jsonb,uuid,boolean)'::regprocedure);
 updated text;
begin
 updated:=replace(original,'rows_out jsonb:=','conflict_note text; rows_out jsonb:=');
 updated:=replace(updated,'if skip is null or d>=skip then
   if exists(select 1 from operations_private.shared_days',
  'conflict_note:='''';
  if skip is null or d>=skip then
   if exists(select 1 from operations_private.shared_days');
 updated:=replace(updated,$a$then raise exception 'teacher_busy';end if;$a$,
  $b$then
     if skip is not null then raise exception 'teacher_busy';end if;
     conflict_note:=' · 강사 일정 겹침';
    end if;$b$);
 updated:=replace(updated,$a$then raise exception 'rooms_full';end if;$a$,
  $b$then
     if skip is not null then raise exception 'rooms_full';end if;
     conflict_note:=conflict_note||' · 강의실 확인';
    end if;$b$);
 updated:=replace(updated,$a$'teacher',teacher.name);$a$,$b$'teacher',teacher.name||conflict_note);$b$);
 if updated=original or original like '%conflict_note%' or updated not like '%conflict_note text;%'
    or position($a$conflict_note:='';$a$ in updated)=0 or updated not like '%강사 일정 겹침%'
    or updated not like '%강의실 확인%' or updated not like '%teacher.name||conflict_note%'
    then raise exception 'unexpected_build_term';end if;
 execute updated;
end $patch$;
