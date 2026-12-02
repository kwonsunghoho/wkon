-- 문항 개편 후에도 학생이 시작한 질문을 카드에서 읽을 수 있게 보관한다.
alter table public.sojae_materials add column if not exists start_question text;
