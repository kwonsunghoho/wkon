-- 반 영상 댓글에 한 단계의 답글을 연결한다. 시점은 원댓글에서만 가져온다.
begin;
set local lock_timeout='3s';
alter table wonder_private.feed_comments add column parent_id uuid
  references wonder_private.feed_comments(id) on delete cascade;
create index feed_reply_parent on wonder_private.feed_comments(parent_id) where parent_id is not null;

do $patch$
declare f text; k text;
begin
  f:=pg_get_functiondef('wonder_private.daily_feed(text,jsonb)'::regprocedure);
  foreach k in array array['if p->>''clip'' is not null and not exists(',
    '''clip'',c.clip_share','where c.post_id=f.post_id','where b.class_id=grp and b.day=d and a.app_id<>b.app_id'] loop
    if array_length(string_to_array(f,k),1) is distinct from 2 then raise exception '피드 함수 기준 확인 필요 %',k; end if;
  end loop;
  -- 원댓글과 같은 게시글·반·활성 수강 기록을 확인하고, 현재 보이는 공유본만 허용한다.
  k:='if p->>''clip'' is not null and not exists(';
  f:=replace(f,k,$src$if p->>'parent' is not null then
      declare original wonder_private.feed_comments%rowtype;
      begin
        select c.* into original from wonder_private.feed_comments c
          join wonder_private.feed_active a on a.enrollment_id=c.enrollment_id and a.class_id=grp
          where c.id=(p->>'parent')::uuid and c.post_id=board and c.parent_id is null
            and exists(select 1 from wonder_private.feed_visible s
              join wonder_private.feed_shares sh on sh.id=s.id
              join academy_private.tasks t on t.id=sh.task_id
              where s.post_id=board and (c.clip_share is null or s.id=c.clip_share)
                and wonder_private.peer_video_task(t));
        if not found or p->>'clip' is not null or p->>'second' is not null then
          raise exception '현재 공유 중인 영상의 댓글을 확인해 주세요.' using errcode='42501';
        end if;
        insert into wonder_private.feed_comments(post_id,enrollment_id,request_id,body,parent_id,clip_share,clip_second)
          values(board,me.enrollment_id,(p->>'request')::uuid,msg,original.id,original.clip_share,original.clip_second)
          on conflict(enrollment_id,request_id) do nothing;
        return '{}'::jsonb;
      end;
    end if;
    $src$||k);

  -- 원댓글 작성자의 반 이동·수강 종료 시 답글만 남지 않도록 한다.
  k:='where c.post_id=f.post_id';
  f:=replace(f,k,k||$src$ and (c.parent_id is null or exists(
          select 1 from wonder_private.feed_comments pc
          join wonder_private.feed_active pa on pa.enrollment_id=pc.enrollment_id and pa.class_id=grp
          where pc.id=c.parent_id and pc.post_id=c.post_id and pc.parent_id is null
            and pc.clip_share is not distinct from c.clip_share))$src$);
  k:='''clip'',c.clip_share';
  f:=replace(f,k,'''id'',c.id,''parent'',c.parent_id,'||k);
  -- 기존 팀원 피드백 집계에는 원댓글만 포함한다.
  k:='where b.class_id=grp and b.day=d and a.app_id<>b.app_id';
  execute replace(f,k,k||' and c.parent_id is null');
end $patch$;
commit;
