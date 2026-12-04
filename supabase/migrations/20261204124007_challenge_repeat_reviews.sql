-- 챌린지 참가자가 같은 기수에도 새 후기를 추가할 수 있게 한다.
begin;

drop index if exists public.reviews_member_non_ke20_uidx;

-- 기존 화면은 마지막 선택 인자 없이 계속 호출할 수 있다.
drop function if exists public.submit_challenge_review(text, text, text, text);

create or replace function public.submit_challenge_review(
  p_challenge text,
  p_quote text,
  p_name text default null,
  p_image_path text default null,
  p_request_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ch_kr text;
  v_round smallint;
  v_quote text := nullif(btrim(coalesce(p_quote, '')), '');
  v_name text := left(nullif(btrim(coalesce(p_name, '')), ''), 40);
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'auth');
  end if;

  v_ch_kr := case p_challenge
    when 'voice' then '보신각'
    when 'expression' then '영합각'
    when 'spinning' then '스피닝'
    when 'answer' then '승자각'
    when 'culture' then '댄특완'
  end;
  if v_ch_kr is null then
    return jsonb_build_object('ok', false, 'code', 'bad_challenge');
  end if;

  if v_quote is null or length(v_quote) < 10 then
    return jsonb_build_object('ok', false, 'code', 'quote_short');
  end if;
  if length(v_quote) > 500 then
    return jsonb_build_object('ok', false, 'code', 'quote_long');
  end if;

  if not public.is_challenge_participant(p_challenge) then
    return jsonb_build_object('ok', false, 'code', 'not_participant');
  end if;
  if p_image_path is not null
     and p_image_path not like ('submissions/' || v_uid::text || '/%') then
    return jsonb_build_object('ok', false, 'code', 'bad_image');
  end if;

  -- 같은 챌린지에 여러 번 참가했다면 유효한 신청의 최신 기수로 접수한다.
  select max((c->>'round')::int)::smallint into v_round
    from public.applications a,
         jsonb_array_elements(coalesce(a.challenges, '[]'::jsonb)) c
   where a.member_id = v_uid
     and (a.paid is true or a.payment_status in ('paid', 'free', 'partial_refunded'))
     and coalesce(a.refunded, false) = false
     and c->>'challenge' = p_challenge
     and (c->>'round') ~ '^[0-9]+$';

  insert into public.reviews
    (kind, challenge, cohort, reviewer_name, review_date, quote, image_path,
     visible, sort_order, member_id, submission_request_id)
  values
    ('challenge', v_ch_kr, v_round, v_name, current_date, v_quote, p_image_path,
     false, 0, v_uid, p_request_id)
  on conflict (member_id, submission_request_id)
    where submission_request_id is not null do nothing;

  return jsonb_build_object('ok', true);
end;
$$;

comment on function public.submit_challenge_review(text, text, text, text, uuid) is
  '챌린지 참가자의 후기 제출. 같은 회원의 동일 요청은 한 건만 저장하며 새 후기는 승인 대기 상태로 접수한다.';

revoke all on function public.submit_challenge_review(text, text, text, text, uuid) from public, anon;
grant execute on function public.submit_challenge_review(text, text, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
