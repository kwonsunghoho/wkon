-- 여러 날을 한 번에 공유하면 각 날짜에 같은 사유를 보관한다.
begin;
alter table operations_private.shared_days add column reason text check (char_length(reason)<=200);

create or replace function operations_private.share_day(who uuid,a text,p jsonb) returns void
language plpgsql set search_path='' as $$
declare shared_reason text; d date; first_day date; last_day date; rec operations_private.shared_days;
begin
 if a='schedule_unshare' then
  update operations_private.shared_days set archived_at=now()
    where id=(p->>'id')::uuid and owner_id=who and archived_at is null returning * into rec;
  if rec.id is null then raise exception 'conflict' using errcode='40001';end if;
  insert into operations_private.history(target_id,kind,actor_id,action,after_data)
   values(rec.id,'shared_day',who,a,to_jsonb(rec));
  return;
 end if;
 first_day:=(p->>'start')::date; last_day:=(p->>'end')::date;
 if first_day is null or last_day is null or not isfinite(first_day) or not isfinite(last_day)
  or last_day<first_day or last_day-first_day>=366 then raise exception 'date_range';end if;
 if exists(select 1 from operations_private.shared_days s where s.owner_id=who and s.archived_at is null and s.day between first_day and last_day)
 then raise exception 'already_shared';end if;
 if p->>'kind' in ('off','field','trip') then
  shared_reason:=nullif(btrim(p->>'reason',E' \t\n\r'),'');
  if char_length(shared_reason)>200 then raise exception 'reason_too_long';end if;
 end if;
 for d in select first_day+i from generate_series(0,last_day-first_day) g(i) loop
  insert into operations_private.shared_days(owner_id,day,kind,shift_from,created_at,reason)
   values(who,d,p->>'kind',case when p->>'kind'='early' then coalesce((p->>'shift_from')::time,time '12:00') else time '13:00' end,now(),shared_reason) returning * into rec;
  insert into operations_private.history(target_id,kind,actor_id,action,after_data)
    values(rec.id,'shared_day',who,a,to_jsonb(rec));
 end loop;
end $$;
commit;
