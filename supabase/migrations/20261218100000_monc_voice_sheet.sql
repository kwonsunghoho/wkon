-- 원본 스크립트는 양식과 같은 권한으로만 읽는다.
begin;
create table academy_private.voice_images (
 pos int primary key check(pos between 1 and 4),
 png text not null check(length(png) between 1 and 900000 and png ~ '^[A-Za-z0-9+/]+=*$')
);
alter table academy_private.voice_images enable row level security;
revoke all on academy_private.voice_images from public,anon,authenticated,service_role;
create function academy_private.attach_voice(payload jsonb) returns jsonb language sql stable set search_path='' as $$
 select case when payload#>>'{units,1,voice}'='true'
 then payload || jsonb_build_object('voiceImages',(select jsonb_agg(png order by pos) from academy_private.voice_images))
 else payload end
$$;
revoke all on function academy_private.attach_voice(jsonb) from public,anon,authenticated,service_role;
do $patch$
declare f text; g text;
begin
 f:=pg_get_functiondef('academy_private.edit_book(jsonb,boolean)'::regprocedure);
 g:=replace(f,$old$'teacher','sheet']<>'{}'::jsonb$old$,$new$'teacher','sheet','voice']<>'{}'::jsonb
    or (w ? 'voice' and (k<>1 or w->'voice'<>'true'::jsonb or jsonb_array_length(w->'teacher')<>2 or jsonb_array_length(w->'questions')<>7))$new$);
 if g=f then raise exception 'voice_shape';end if;
 g:=replace(g,'return coalesce((select jsonb_build_object','return academy_private.attach_voice(coalesce((select jsonb_build_object');
 g:=replace(g,$old$'{"revision":0}'::jsonb);$old$,$new$'{"revision":0}'::jsonb));$new$);
 if position('attach_voice' in g)=0 then raise exception 'voice_editor';end if;
 execute g;
 f:=pg_get_functiondef('academy_private.guided_book(jsonb,boolean)'::regprocedure);
 g:=replace(f,$old$return result||jsonb_build_object('units',units);$old$,$new$return academy_private.attach_voice(result||jsonb_build_object('units',units));$new$);
 if g=f then raise exception 'voice_reader';end if;
 execute g;
end $patch$;
commit;
