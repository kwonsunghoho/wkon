-- 수업 후기를 여러 번 쓸 수 있게 하고 동일한 제출 요청은 한 건만 저장한다.
begin;

alter table public.reviews
  add column if not exists submission_request_id uuid;

create unique index if not exists reviews_member_non_ke20_uidx
  on public.reviews (member_id, challenge, coalesce(cohort, -1))
  where member_id is not null and kind <> 'ke20';

drop index if exists public.reviews_member_submission_uidx;

create unique index if not exists reviews_member_request_uidx
  on public.reviews (member_id, submission_request_id)
  where submission_request_id is not null;

-- 예전 화면은 선택 인자를 생략해 같은 이름으로 계속 호출할 수 있다.
drop function if exists public.submit_ke20_review(text, text, text);

create or replace function public.submit_ke20_review(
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
  v_quote text := nullif(btrim(replace(coalesce(p_quote, ''), E'\r', ''), E' \n\t'), '');
  v_name text := left(nullif(btrim(coalesce(p_name, '')), ''), 40);
  v_line text;
  v_body integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'auth');
  end if;

  -- 본문 글자 수에서 줄 앞 소제목을 제외한다.
  if v_quote is not null then
    foreach v_line in array string_to_array(v_quote, E'\n') loop
      v_body := v_body + length(btrim(regexp_replace(v_line, '^\s*\[[^][]{1,20}\]', ''), E' \t'));
    end loop;
  end if;
  if v_body < 10 then
    return jsonb_build_object('ok', false, 'code', 'quote_short');
  end if;
  if length(v_quote) > 1500 then
    return jsonb_build_object('ok', false, 'code', 'quote_long');
  end if;

  if p_image_path is not null
     and p_image_path not like ('submissions/' || v_uid::text || '/%') then
    return jsonb_build_object('ok', false, 'code', 'bad_image');
  end if;

  insert into public.reviews
    (kind, challenge, cohort, reviewer_name, review_date, quote, image_path,
     visible, sort_order, member_id, submission_request_id)
  values
    ('ke20', 'KE20', null, v_name, current_date, v_quote, p_image_path,
     false, 0, v_uid, p_request_id)
  on conflict (member_id, submission_request_id)
    where submission_request_id is not null do nothing;

  return jsonb_build_object('ok', true);
end;
$$;

comment on function public.submit_ke20_review(text, text, text, uuid) is
  '수업 후기 제출. 같은 회원의 동일 요청은 한 건만 저장하며 새 후기는 승인 대기 상태로 접수한다.';

revoke all on function public.submit_ke20_review(text, text, text, uuid) from public, anon;
grant execute on function public.submit_ke20_review(text, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
