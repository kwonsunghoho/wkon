-- 자기소개 영상에 붙인 장면 댓글은 촬영 종료 시각인 100초까지 허용한다.
-- 기존 권한, 반별 접근 검사, 전신 답변과 실전면접의 시간 처리 방식은 유지한다.
do $patch$
declare
  target regprocedure;
  before_sql text;
  after_sql text;
  src text;
begin
  for target, before_sql, after_sql in
    select * from (values
      ('wonder_private.daily_feed(text,jsonb)'::regprocedure,
       $old$wonder_private.intro_task(t) and (p->>'second')::integer<=60)$old$,
       $new$wonder_private.intro_task(t) and (p->>'second')::integer<=100)$new$),
      ('wonder_private.teacher_feed(text,jsonb)'::regprocedure,
       'not wonder_private.intro_task(t) or sec<=60)',
       'not wonder_private.intro_task(t) or sec<=100)')
    ) as changes(fn, old_limit, new_limit)
  loop
    src := pg_get_functiondef(target);
    if strpos(src,after_sql)>0 and strpos(src,before_sql)=0 then continue; end if;
    if length(src)-length(replace(src,before_sql,'')) <> length(before_sql) then
      raise exception '자기소개 장면 댓글 기준 확인 필요 %',target;
    end if;
    execute replace(src,before_sql,after_sql);
  end loop;
end $patch$;
