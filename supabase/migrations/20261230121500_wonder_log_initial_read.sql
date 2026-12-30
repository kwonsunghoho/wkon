-- 원더로그를 처음 열 때만 작은 변경을 묶어 읽는다. 이력 원문·순서·권한과 기존 저장 경로는 유지한다.
do $migration$
declare
  def text := pg_get_functiondef('wonder_private.log_api(text,jsonb)'::regprocedure);
  old_name text := $a$(select t.display_as from wonder_private.log_instructors t where t.group_id=m.grp and t.person=c.actor)$a$;
  new_name text := $a$((select jsonb_object_agg(t.person::text,t.display_as)
          from wonder_private.log_instructors t where t.group_id=m.grp) ->> c.actor::text)$a$;
  old_page text := $b$from (select * from wonder_private.log_changes where app=b and n>coalesce((p->>'after')::bigint,0) order by n limit 250) c
       left join public.members x on x.id=c.actor$b$;
  new_page text := $b$from (
       select batch.*, sum(octet_length(batch.delta) + 224) over (order by batch.n rows unbounded preceding) as page_bytes
       from (
         select n,field,delta,at,actor,kind from wonder_private.log_changes
          where app=b and n>coalesce((p->>'after')::bigint,0)
          order by n
          limit case when p->>'initial'='true' and (act='open' or (act='sync' and not (p ? 'changes')))
                     then 3000 else 250 end
       ) batch
     ) c left join public.members x on x.id=c.actor
     where c.page_bytes<=1048576$b$;
begin
  -- 휴강 반영 등 기설치 변경은 그대로 둔다. 예상과 다른 버전은 덮어쓰지 않는다.
  if strpos(def,new_name)>0 and strpos(def,new_page)>0 then return; end if;
  if strpos(def,old_name)=0 or strpos(def,old_page)=0 then
    raise exception '원더로그 이력 조회 버전을 확인해 주세요.';
  end if;
  execute replace(replace(def,old_name,new_name),old_page,new_page);
end
$migration$;
