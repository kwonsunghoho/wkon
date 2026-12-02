-- 새 초급·중급 문항만 개편 흐름을 사용한다.
alter table public.questions add column if not exists notebook_flow boolean not null default false;
-- 중급에서 고른 본인 소재와 확정된 뼈대를 다른 기기에서도 이어서 본다.
alter table public.discovery_sessions add column if not exists source_material_ids uuid[];
alter table public.discovery_sessions add column if not exists answer_outline jsonb;
