-- 제출 이력과 분리된 1기 직접 초대. 링크에 회원 식별자나 등록 권한을 담지 않는다.
begin;
set local lock_timeout='3s';
create table wonder_private.direct_invites (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references wonder_private.programs on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  accepted_at timestamptz,
  unique(program_id,member_id),
  check (accepted_at is null or revoked_at is null)
);
alter table wonder_private.direct_invites enable row level security;
revoke all on wonder_private.direct_invites from public,anon,authenticated;
alter table wonder_private.applications add column direct_joined_at timestamptz;
alter table wonder_private.applications add constraint direct_join_without_submission check (
  direct_joined_at is null or (version=0 and submitted_at is null and number is null and video_id is null
    and first_result is null and final_result is not distinct from 'passed' and final_at is not null)
);

-- 지원서와 영상 심사를 거치지 않은 레코드는 수강료 확인과 반 배정만 허용한다.
do $$
declare patch record; src text;
begin
  for patch in select * from (values
    ('number_selected(uuid)', $a$a.version>0 and a.final_result='passed'$a$,
     $b$(a.version>0 or a.direct_joined_at is not null) and a.final_result='passed'$b$),
    ('placement(jsonb)', $a$a.version>0 and a.first_result='passed' and a.final_result='passed'$a$,
     $b$((a.version>0 and a.first_result='passed') or a.direct_joined_at is not null) and a.final_result='passed'$b$),
    ('decision(text,jsonb,uuid)', $a$where id=(p->>'app')::uuid and version>0 for update;$a$,
     $b$where id=(p->>'app')::uuid and (version>0 or (direct_joined_at is not null
        and (act='place_class' or (act='payment' and p->>'kind'='tuition')))) for update;$b$),
    ('decision(text,jsonb,uuid)', $a$if a.first_result is distinct from 'passed' then raise exception '1차 합격자만 배정할 수 있습니다.';$a$,
     $b$if a.first_result is distinct from 'passed' and a.direct_joined_at is null then raise exception '1차 합격자만 배정할 수 있습니다.';$b$),
    ('roster(uuid)', $a$select a.id,a.number,a.version,$a$, $b$select a.id,a.number,a.version,a.direct_joined_at,$b$),
    ('announce()', $a$if old.submitted_at is null and new.submitted_at is not null then$a$,
     $b$if old.direct_joined_at is null and new.direct_joined_at is not null then return new; end if;
  if old.submitted_at is null and new.submitted_at is not null then$b$),
    ('application(text,jsonb,uuid)', $a$if act='start' then
    return wonder_private.mine(a) ||$a$,
     $b$if a.direct_joined_at is not null then
    if act='start' then return jsonb_build_object('direct',true,'id',a.id,'enrolled',a.enrollment_id is not null); end if;
    raise exception '직접 합류한 회원입니다. 내 원더몬크에서 확인해 주세요.';
  end if;
  if act='start' then
    return wonder_private.mine(a) ||$b$),
    ('video_action(text,jsonb,uuid)', $a$if not (wonder_private.is_open(g) and a.first_result is null$a$,
     $b$if a.direct_joined_at is not null or not (wonder_private.is_open(g) and a.first_result is null$b$),
    ('start_intake_invite(jsonb)', $a$where a.version=0 and a.intake_invite_id is distinct from excluded.intake_invite_id$a$,
     $b$where a.version=0 and a.direct_joined_at is null and a.intake_invite_id is distinct from excluded.intake_invite_id$b$)
  ) as patches(signature,needle,replacement) loop
    src:=replace(pg_get_functiondef(('wonder_private.'||patch.signature)::regprocedure),E'\r\n',E'\n');
    if array_length(string_to_array(src,patch.needle),1) is distinct from 2 then
      raise exception '직접 초대 변경 전 함수 확인 필요 %',patch.signature;
    end if;
    execute replace(src,patch.needle,patch.replacement);
  end loop;
end $$;

create function wonder_private.direct_join(act text,ticket uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=wonder_private.user_id();
  g wonder_private.programs;
  a wonder_private.applications;
  invite wonder_private.direct_invites;
  display_name text;
  result jsonb;
begin
  if act is null or act not in ('status','accept') then raise exception '초대 상태를 확인해 주세요.'; end if;
  if act='accept' then
    perform 1 from wonder_private.programs where slug='wonder-1' for update;
  end if;
  select * into strict g from wonder_private.programs where slug='wonder-1';
  select * into invite from wonder_private.direct_invites where program_id=g.id and member_id=actor for update;
  if not found then return '{"state":"unavailable"}'; end if;
  select nullif(btrim(name),'') into display_name from public.members where id=actor;
  select * into a from wonder_private.applications where program_id=g.id and member_id=actor for update;
  result:=jsonb_build_object('program',g.name,'name',display_name);
  if invite.accepted_at is null then
    if invite.revoked_at is not null or invite.expires_at<=clock_timestamp() or g.phase='draft'
      or display_name is null or a.version>0 or a.submitted_at is not null or a.number is not null
      or a.first_result is not null or a.final_result is not null or a.enrollment_id is not null
      or a.class_id is not null or a.reply is not null then return '{"state":"unavailable"}'; end if;
    if act='status' then
      return result||jsonb_build_object('state','invited','ticket',invite.id,'expires',invite.expires_at);
    end if;
    if ticket is distinct from invite.id then raise exception '계정이 바뀌었습니다. 초대 링크를 다시 열어 주세요.'; end if;
    if (select count(*) from wonder_private.applications where program_id=g.id and final_result='passed'
        and reply is distinct from 'declined') >= (g.policy->>'seats')::int then
      raise exception '선발 정원을 확인 중입니다. 선생님에게 문의해 주세요.';
    end if;
    if a.id is null then
      insert into wonder_private.applications(program_id,member_id) values(g.id,actor) returning * into a;
    end if;
    update wonder_private.applications set draft=jsonb_set(draft,'{name}',to_jsonb(display_name)),
      revision=revision+1,intake_invite_id=null,resubmit_until=null,direct_joined_at=now(),
      final_result='passed',final_at=now(),reply='accepted'
      where id=a.id returning * into a;
    update wonder_private.direct_invites set accepted_at=now() where id=invite.id;
    perform wonder_private.number_selected(g.id);
    insert into wonder_private.events(program_id,app_id,actor,action) values(g.id,a.id,actor,'direct_join');
  end if;
  if a.direct_joined_at is null then return '{"state":"unavailable"}'; end if;
  return result||jsonb_build_object('state',case when a.enrollment_id is null then 'joined' else 'enrolled' end,
    'app',a.id,'class_name',(select name from wonder_private.groups where id=a.class_id),
    'seq',(select seq from wonder_private.placements where app_id=a.id));
end $$;
revoke all on function wonder_private.direct_join(text,uuid) from public,anon,authenticated;
grant execute on function wonder_private.direct_join(text,uuid) to authenticated;
create function public.wonder_direct_join(act text,ticket uuid default null) returns jsonb
language sql security invoker set search_path='' as $$ select wonder_private.direct_join(act,ticket) $$;
revoke all on function public.wonder_direct_join(text,uuid) from public,anon,authenticated;
grant execute on function public.wonder_direct_join(text,uuid) to authenticated;
commit;
