-- 개강 전 원본 양식에만 별도 문항 수를 허용한다. 교재 내용은 비공개 양식에만 저장한다.
begin;
do $migration$
declare original text; revised text;
begin
 original:=pg_get_functiondef('academy_private.edit_book(jsonb,boolean)'::regprocedure);
 revised:=replace(original,$old$'questions','teacher']<>'{}'::jsonb$old$,$new$'questions','teacher','sheet']<>'{}'::jsonb
    or (w ? 'sheet' and (k<>0 or w->>'task'<>'' or jsonb_typeof(w->'sheet') is distinct from 'array'
       or jsonb_array_length(w->'sheet')<>20
       or exists(select 1 from jsonb_array_elements(w->'sheet') s where jsonb_typeof(s)<>'string'
         or length(trim(s#>>'{}')) not between 1 and 1000)))$new$);
 if revised=original then raise exception 'guide_shape';end if;
 original:=revised;
 revised:=replace(original,'then jsonb_array_length(items)<>0 else',
   $new$then jsonb_array_length(items)<>0 when k=0 and w ? 'sheet' then jsonb_array_length(items)<>43 else$new$);
 if revised=original then raise exception 'guide_length';end if;
 execute revised;
 original:=pg_get_functiondef('academy_private.logbook(jsonb,boolean)'::regprocedure);
 revised:=replace(original,$old$a.key !~ '^f([0-9]|1[0-5])$'$old$,
   $new$a.key !~ (case when u=0 and mine and exists(
     select 1 from academy_private.book_editions b join academy_private.book_guides g using(revision)
      where b.course_id=e.course_id and (g.units->0) ? 'sheet')
     then '^f([0-9]|[1-3][0-9]|4[0-2])$' else '^f([0-9]|1[0-5])$' end)$new$);
 if revised=original then raise exception 'page_shape';end if;
 execute replace(revised,'octet_length(body::text)>100000','octet_length(body::text)>(case when u=0 then 1100000 else 100000 end)');
end $migration$;
commit;
