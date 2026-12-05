begin;

-- 공개 모집글에서는 현재 조장의 공개 닉네임만 함께 보여준다.
create or replace function monc_community.study_json(p_study uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'meetup_time',to_char(s.meetup_time,'HH24:MI'),'meetup_place',s.meetup_place,
    'study_category',s.study_category,'activity_date',s.activity_date,'volunteer_url',s.volunteer_url,'volunteer_id',s.volunteer_id,
    'id',s.id,'title',s.title,'goals',s.goals,'mode',s.mode,'location',s.location,'schedule',s.schedule,'description',s.description,
    'recruitment_conditions',s.recruitment_conditions,'tags',s.tags,'capacity',s.capacity,'min_level',s.min_level,
    'require_experience',s.require_experience,'required_skills',s.required_skills,'status',s.status,'created_at',s.created_at,
    'owner_nickname',p.nickname,
    'members',(select count(*) from monc_community.study_members where study_id=s.id),
    'experience_count',(select count(*) from monc_community.study_members m where m.study_id=s.id and exists(select 1 from monc_community.certificates c where c.user_id=m.user_id and c.active)),
    'skill_count',(select count(*) from monc_community.study_members m where m.study_id=s.id and monc_community.skill_level(m.user_id)>0)
  )
  from monc_community.studies s
  left join monc_community.profiles p on p.user_id=s.owner_id and not p.blocked and s.status in ('open','closed','ended')
  where s.id=p_study;
$$;

notify pgrst,'reload schema';
commit;
