-- 기존 수업 조회 범위 안에서만 회원카드를 연결한다. 강사 화면에는 계정 번호를 추가하지 않는다.
do $migration$
declare
 f text;
 anchor text;
begin
 f := pg_get_functiondef('academy_private.student_center()'::regprocedure);
 anchor := $a$jsonb_build_object('name',r.display_name,'classes',r.classes,'tail',a.tail)$a$;
 if strpos(f,anchor)=0 then raise exception 'student_center changed'; end if;
 execute replace(f,anchor,$b$jsonb_build_object('name',r.display_name,'classes',r.classes,'tail',a.tail)
     || case when monc_access.management() is true and exists (
        select 1 from public.members actor where actor.id=auth.uid() and actor.role='admin' and actor.archived_at is null
     ) then jsonb_build_object('member',r.member_id) else '{}'::jsonb end$b$);
 -- 기존 상담 권한과 매출 열람 조건을 그대로 적용한 뒤 연결된 계정으로만 좁힌다.
 f := pg_get_functiondef('academy_private.admission_board(uuid,jsonb)'::regprocedure);
 anchor := $a$and (q='' or strpos(a.code,q)>0$a$;
 if strpos(f,anchor)=0 then raise exception 'admission_board changed'; end if;
 execute replace(f,anchor,$b$and (not (p ? 'card_member') or (
       monc_access.management() is true and public.is_admin() and a.member_id::text=p->>'card_member'))
    $b$||anchor);
end $migration$;
