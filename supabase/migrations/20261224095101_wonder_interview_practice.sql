-- 관리자 테스트반에만 별도 실전면접을 만든다. 실제 강좌·챌린지·수강권과 연결하지 않는다.
do $practice$
declare
  f text := pg_get_functiondef('wonder_private.enter_practice()'::regprocedure);
  marker text := $m$('보신각 · 음성 제출',$m$;
begin
  if cardinality(string_to_array(f,marker))<>2 or strpos(f,'3분 실전 영상면접')>0 then
    raise exception '테스트반 과제 생성 경로 확인 필요';
  end if;
  execute replace(f,marker,$row$('3분 실전 영상면접','자기소개와 선택 문항을 이어서 3분 안에 답변해 주세요.','video'),
      $row$||marker);
end $practice$;

-- 180초 영상도 기존 영상 압축·임시 제출·장면 댓글·테스트반 삭제 규칙을 쓴다.
create or replace function wonder_private.fullbody_task(t academy_private.tasks)
returns boolean language sql stable set search_path='' as $$
 select t.kind='video' and coalesce(t.prompt,'') not like '[%각 DAY %'
   and ((regexp_replace(t.title,'[[:space:]]','','g')='전신답변영상'
    and exists(select 1 from wonder_private.groups g where g.kind='class' and g.course_id=t.course_id))
   or (t.title='3분 실전 영상면접' and exists(
     select 1 from wonder_private.groups g join wonder_private.programs p on p.id=g.program_id
     where g.kind='class' and g.course_id=t.course_id and p.slug='wonder-qa-missions' and p.phase='draft'))
   or exists(select 1 from wonder_private.advanced_days where task_id=t.id and day_no in (9,10)))
$$;
