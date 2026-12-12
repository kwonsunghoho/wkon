// 오너 화면 검토용 기수를 메모리 DB에서만 만든다. 이름·날짜·입금 안내는 예시다.
export async function exampleCohort({ as, api, json, admin, student, reviewer, second, program, exampleMembers }) {
  await as(admin);
  const original = (await api('desk', { program })).program;
  const id = await api('clone', { program, slug: 'wonder-preview', name: '원더몬크 1기' });
  const clone = await api('desk', { program: id }), g = clone.program;
  const start = new Date(Date.now() - 86400000).toISOString(),
    close = new Date(Date.now() + 14 * 86400000).toISOString();
  const policy = {
    ...original.policy,
    weeks: 6,
    min_months: 12,
    min_years: 1,
    min_attempts: 3,
    entry_fee: 0,
    video_seconds: 180,
    retention_days: 10,
    record_days: 30,
    joint_video_review: true,
    care_months: 3,
    coach: '몬크 수석·책임 연구원',
    curriculum: ['보이스&스피치', '영상 표현력', '답변', '기업분석', '이미지', '모의면접'],
    training_start: '2027-01-04',
    email_enabled: false,
    care_services: {},
    video_question: null,
    intro: '항공사에 세 번 이상 지원했다면, 이번엔 원더몬크에 도전해보세요. 2027년 상반기 대한항공 최종합격을 목표로 몬크쌤과 6주 동안 면접을 준비합니다.',
    rubric: [{ label: '답변의 구체성', max: 10 }, { label: '전달력', max: 10 }],
    bank: '화면 검토용 기수입니다. 실제 입금은 받지 않습니다.',
    consent: '제출한 지원서와 영상은 선발 심사와 선발 이후 개인별 훈련에 활용합니다.',
    refund_rule: '6주간 지정된 수업에 출석하고 필수 과제를 모두 제출하면 완주로 인정합니다.',
    completion_rule: '완주 승인 후 몬크 케어 3개월 이용권 제공',
    report_deadlines: Array.from(
      { length: 6 },
      (_, i) => new Date(Date.UTC(2027, 0, 10 + i * 7, 14, 59)).toISOString(),
    ),
  };
  await api('settings', {
    program: id,
    name: g.name,
    revision: g.revision,
    phase: 'open',
    starts_at: start,
    closes_at: close,
    policy,
  });
  for (const member of [reviewer, second, admin]) await api('reviewer', { program: id, member });
  const group = clone.groups[0];
  await api('group', { program: id, id: group.id, kind: 'class', name: 'A반', capacity: 7, teacher: reviewer });
  const answers = {
    name: '예시 수강생',
    phone: '010-0000-0000',
    email: 'member@example.invalid',
    started_year: String(new Date().getUTCFullYear()),
    age: '25',
    school: '예시 학교',
    major: '경영학',
    gpa: '3.7 / 4.5',
    language: '토익 850',
    returning: '없음',
    payer: '예시 수강생',
    availability: '평일 저녁, 주말 오후',
    time_slots: ['평일 저녁', '주말 오후'],
    motive: '실제 면접에서 질문에 맞는 근거를 짧게 전달하고 싶습니다.',
    difficulty: '답변이 길어 핵심을 전달하기 어렵습니다.',
    improve: '첫 문장에서 답을 명확하게 말하기',
    history: [{ airline: '대한항공', count: '3' }],
    extra: {},
  };
  async function applicant(member, name, improvement) {
    await as(member);
    const draft = await api('start', { program: id });
    const clip = await api('video_reserve', { app: draft.id, method: 'youtube', youtube_id: 'exampleMONC' });
    await as(null, 'service_role');
    await json("select public.wonder_video_update($1,null,'ready',null) j", [clip.id]);
    await as(member);
    const submitted = await api('submit', {
      program: id,
      video: clip.id,
      expected_version: 0,
      revision: draft.revision,
      answers: { ...answers, name, payer: name, improve: improvement },
      consent: true,
    });
    await as(admin);
    await api('payment', { app: submitted.id, kind: 'entry', value: 'confirmed' });
    return submitted;
  }
  const a = await applicant(student, answers.name, answers.improve);
  await as(reviewer);
  await api('review_save', {
    app: a.id,
    version: 1,
    stage: 'video',
    marks: { '답변의 구체성': 8, '전달력': 8 },
    notes: { strength: '상황과 행동을 분명히 설명함' },
    done: true,
    recommendation: 'recommend',
    flag: false,
    revision: 0,
  });
  await as(admin);
  await api('decide', { app: a.id, stage: 'first', value: 'passed', at: start });
  await api('decide', { app: a.id, stage: 'final', value: 'passed', at: start });
  await as(student);
  await api('respond', { program: id, kind: 'registration', value: 'accepted' });
  await as(admin);
  await api('payment', { app: a.id, kind: 'tuition', value: 'confirmed' });
  await api('place_class', { app: a.id, group: group.id });
  const first = await applicant(exampleMembers[0], '예시 지원자 가', '시선을 유지하면서 짧게 답하기');
  const next = await applicant(exampleMembers[1], '예시 지원자 나', '경험에서 배운 점을 구체적으로 설명하기');
  const passedMember = exampleMembers[2];
  const passed = await applicant(passedMember, '예시 1차 합격자', '질문 의도를 먼저 파악하기');
  await api('group', {
    program: id,
    kind: 'slot',
    name: '예시 트라이아웃 A조',
    capacity: 7,
    starts_at: new Date(Date.parse(close) + 2 * 86400000).toISOString(),
  });
  const slot = (await api('desk', { program: id })).groups.find((row) => row.kind === 'slot');
  await api('decide', { app: passed.id, stage: 'first', value: 'passed', at: start });
  await api('place_slot', { app: passed.id, group: slot.id });
  return { program: id, app: a.id, reviewApp: first.id, nextReview: next.id, slug: g.slug, passedMember };
}
