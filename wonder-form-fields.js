export function applicationFieldLabels(policy) {
  const simple = policy.min_years != null;
  return {
    ...(simple ? { started_year: '승무원 준비를 시작한 연도' } : { months: '승무원 준비 기간 (개월)' }),
    history: '국내 항공사 지원 이력',
    phone: '연락받을 휴대폰 번호',
    ...(simple
      ? { school: '학교', major: '전공', age: '만 나이', gpa: '학점' }
      : { motive: '원더몬크 지원 동기', difficulty: '반복 탈락 원인으로 생각하는 점', improve: '가장 개선하고 싶은 부분' }),
    returning: 'MONC 수강 경험',
    ...(simple ? { language: '어학성적' } : {}),
    availability: simple ? '참여 가능한 시간대' : '참여 가능한 요일·시간대',
    name: '이름',
    email: '이메일',
    ...(!simple || Number(policy.entry_fee) > 0 ? { payer: '신청비 입금자명' } : {}),
  };
}

export function applicationFieldLabel(policy, defaults, key) {
  return policy.application_labels?.[key] || defaults[key];
}
