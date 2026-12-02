-- 첨삭 리포트의 원문·피드백은 그대로 보관하고 학생이 선택한 수정본을 연결한다.
create table if not exists public.answer_polish_edits (
  polish_id uuid primary key references public.answer_polishes(id) on delete cascade,
  member_id uuid not null references auth.users(id) on delete cascade,
  changes jsonb not null check (jsonb_typeof(changes)='array'),
  content text not null check (length(content) between 1 and 1500),
  version integer not null check(version>0),
  updated_at timestamptz not null default now()
);
alter table public.answer_polish_edits enable row level security;
revoke all on public.answer_polish_edits from public,anon,authenticated;
grant select,insert,update on public.answer_polish_edits to authenticated;
drop policy if exists polish_edits_self on public.answer_polish_edits;
create policy polish_edits_self on public.answer_polish_edits for all to authenticated
  using(member_id=(select auth.uid())) with check(member_id=(select auth.uid()) and exists (
    select 1 from public.answer_polishes r where r.id=polish_id and r.member_id=(select auth.uid())
  ));

create or replace function public.save_polish_edits(p_member uuid,p_polish uuid,p_version integer,p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  owner_id uuid := auth.uid();
  report public.answer_polishes%rowtype;
  saved public.answer_polish_edits%rowtype;
  answer_text text;
  question_key uuid;
  part jsonb;
  first_pos int;
  end_pos int;
  last_pos int := 0;
  rebuilt text := '';
begin
  if owner_id is null or owner_id is distinct from p_member then raise exception '로그인 계정을 확인해 주세요'; end if;
  select * into strict report from public.answer_polishes where id=p_polish and member_id=owner_id;
  select question_id into strict question_key from public.answers where id=report.answer_id and member_id=owner_id;
  -- 작성 화면과 같은 순서로 잠근다. 같은 학생의 다른 문항은 기다리지 않는다.
  perform 1 from public.discovery_sessions where member_id=owner_id and question_id=question_key for update;
  select content into strict answer_text from public.answers where id=report.answer_id and member_id=owner_id for update;
  select * into saved from public.answer_polish_edits where polish_id=p_polish and member_id=owner_id;
  if p_changes is null or jsonb_typeof(p_changes)<>'array' or jsonb_array_length(p_changes)>100 or (jsonb_array_length(p_changes)=0 and saved.version is null) or octet_length(p_changes::text)>64000 then raise exception '수정할 문장을 선택해 주세요'; end if;
  for part in select value from jsonb_array_elements(p_changes) order by (value->>'start')::int loop
    first_pos=(part->>'start')::int;
    end_pos=(part->>'end')::int;
    if first_pos is null or end_pos is null or first_pos<last_pos or end_pos<=first_pos or end_pos>length(report.content)
       or jsonb_typeof(part->'after') is distinct from 'string'
       or substr(report.content,first_pos+1,end_pos-first_pos) is distinct from part->>'before'
       then raise exception '수정할 원문 위치를 다시 확인해 주세요'; end if;
    rebuilt=rebuilt || substr(report.content,last_pos+1,first_pos-last_pos) || (part->>'after');
    last_pos=end_pos;
  end loop;
  rebuilt=rebuilt || substr(report.content,last_pos+1);
  if length(trim(rebuilt))=0 or length(rebuilt)>1500 then raise exception '수정한 답변을 1~1500자로 작성해 주세요'; end if;
  if saved.changes=p_changes and saved.content=answer_text then
    return jsonb_build_object('version',saved.version,'content',saved.content);
  end if;
  if p_version is distinct from coalesce(saved.version,0) or answer_text is distinct from coalesce(saved.content,report.content) then
    return jsonb_build_object('conflict',true);
  end if;
  insert into public.answer_polish_edits(polish_id,member_id,changes,content,version)
    values(p_polish,owner_id,p_changes,rebuilt,p_version+1)
    on conflict(polish_id) do update set changes=excluded.changes,content=excluded.content,version=excluded.version,updated_at=now();
  update public.answers set content=rebuilt,status='final' where id=report.answer_id and member_id=owner_id;
  update public.discovery_sessions set stage='done',updated_at=now(),writing_draft=coalesce(writing_draft,'{}'::jsonb) ||
    jsonb_build_object('version',coalesce((writing_draft->>'version')::int,0)+1,'polished',
      jsonb_build_object('base',report.content,'content',rebuilt,'changes',p_changes))
    where member_id=owner_id and question_id=question_key and exists (
      select 1 from public.questions where id=question_key and notebook_flow and level='mid'
    );
  return jsonb_build_object('version',p_version+1,'content',rebuilt);
end $$;
revoke all on function public.save_polish_edits(uuid,uuid,integer,jsonb) from public,anon;
grant execute on function public.save_polish_edits(uuid,uuid,integer,jsonb) to authenticated;

-- 안내한 금액보다 실제 차감이 크면 이 호출의 원장 기록도 함께 롤백한다.
create or replace function public.spend_quoted_polish(p_ref text,p_expected integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare receipt jsonb;
begin
  if p_expected is null or p_expected<0 then raise exception 'quote_changed'; end if;
  receipt=public.spend_credit('polish',p_ref,null);
  if receipt->>'used'='paid' and (receipt->>'cost')::int>p_expected then raise exception 'quote_changed'; end if;
  return receipt;
end $$;
revoke all on function public.spend_quoted_polish(text,integer) from public,anon;
grant execute on function public.spend_quoted_polish(text,integer) to authenticated;
