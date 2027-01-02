-- 최종면접 합격을 별도로 심사한다. 기존 진출·임원면접 이력은 자동 승격하지 않는다.
alter table monc_community.certificates
 drop constraint certificates_pass_stage_check,
 add constraint certificates_pass_stage_check
 check (pass_stage in ('영상면접','임원면접','토론면접','최종면접'));

-- 기존 관리자 권한, 원본·검수 확인, 수정 이력 로직을 그대로 두고 허용 전형만 확장한다.
do $patch$
declare fn regprocedure; src text;
 needle text:=$v$not in ('영상면접','임원면접','토론면접')$v$;
begin
 foreach fn in array array['public.community_admin(text,jsonb)'::regprocedure,
                           'monc_community.badge_desk(text,jsonb)'::regprocedure] loop
   src:=pg_get_functiondef(fn);
   if array_length(string_to_array(src,needle),1) is distinct from 2 then
     raise exception '합격 전형 확인 필요 %',fn;
   end if;
   execute replace(src,needle,$v$not in ('영상면접','임원면접','토론면접','최종면접')$v$);
 end loop;
end $patch$;
