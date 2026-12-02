-- 중급 작성 초안과 완성본을 분리하고 다른 탭에서 바뀐 초안을 보호한다.
alter table public.discovery_sessions add column if not exists writing_draft jsonb;
create or replace function public.save_sojae_writing(p_member uuid, p_question uuid, p_version integer, p_draft jsonb, p_content text, p_final boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  member uuid := auth.uid();
  current_version integer;
  answer_id uuid;
begin
  if member is null or member is distinct from p_member or not exists (
    select 1 from public.questions where id=p_question and notebook_flow and level='mid'
  ) then raise exception '잘못된 문항입니다'; end if;
  if p_version is null or p_version<0 or p_final is null or p_content is null or p_draft is null
    or jsonb_typeof(p_draft) <> 'object' or octet_length(p_draft::text)>160000
    or (p_final and (length(trim(p_content))=0 or length(p_content)>1500)) then
    raise exception '답변 내용을 확인해 주세요'; end if;
  insert into public.discovery_sessions(member_id,question_id,stage) values(member,p_question,'ask')
    on conflict(member_id,question_id) do nothing;
  select coalesce((writing_draft->>'version')::integer,0) into strict current_version
    from public.discovery_sessions where member_id=member and question_id=p_question for update;
  if current_version<>p_version then return jsonb_build_object('conflict',true); end if;
  update public.discovery_sessions set writing_draft=jsonb_build_object('version',p_version+1,'data',p_draft),
    stage=case when p_final then 'done' else stage end, updated_at=now()
    where member_id=member and question_id=p_question;
  if p_final then
    insert into public.answers(member_id,question_id,content,status) values(member,p_question,p_content,'final')
      on conflict(member_id,question_id) do update set content=excluded.content,status='final',updated_at=now()
      returning id into answer_id;
  elsif length(p_content)<=1500 and (length(trim(p_content))>0 or exists(
    select 1 from public.answers where member_id=member and question_id=p_question and status='draft'
  )) then
    insert into public.answers(member_id,question_id,content,status) values(member,p_question,p_content,'draft')
      on conflict(member_id,question_id) do update set content=excluded.content,updated_at=now() where answers.status='draft';
  end if;
  return jsonb_build_object('version',p_version+1,'answer_id',answer_id);
end $$;
revoke all on function public.save_sojae_writing(uuid,uuid,integer,jsonb,text,boolean) from public,anon;
grant execute on function public.save_sojae_writing(uuid,uuid,integer,jsonb,text,boolean) to authenticated;
