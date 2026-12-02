-- 고급 문항에서 불러온 회원 본인의 답변을 다음 방문에도 연결한다.
alter table public.discovery_sessions add column if not exists source_answer_ids uuid[];
