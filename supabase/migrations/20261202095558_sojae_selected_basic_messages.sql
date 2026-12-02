-- 중급에서 학생이 직접 선택한 초급 발언만 재방문 시에도 이어간다.
alter table public.discovery_sessions add column if not exists source_message_ids uuid[];
