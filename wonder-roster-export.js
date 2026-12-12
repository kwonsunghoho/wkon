import { csv, label, rpc, when } from './wonder-common.js';

async function downloadContacts(program, rows, filename, headers, details) {
  const submitted = rows.filter((row) => row.version > 0);
  if (!submitted.length) throw Error('다운로드할 제출 건이 없습니다.');
  const phones = await rpc('applicant_contacts', { program, apps: submitted.map((row) => row.id) });
  const found = submitted.filter((row) => Object.hasOwn(phones, row.id));
  if (!found.length) throw Error('제출된 지원자를 찾지 못했습니다. 새로고침 후 다시 시도해 주세요.');
  csv(filename, [
    ['제출순', '지원번호', '이름', '연락처', '참여 가능 시간대', ...headers],
    ...found.map((row) => {
      const phone = phones[row.id] || '';
      const digits = phone.replace(/\D/g, '').replace(/^821(?=\d{8,9}$)/, '01');
      const mobile = digits.match(/^(01\d)(\d{3,4})(\d{4})$/);
      return [row.submission_order, 'WM-' + row.number, row.name, mobile ? mobile.slice(1).join('-') : phone,
        row.availability, ...details(row)];
    }),
  ]);
}

export function downloadIntakeContacts(program, rows) {
  return downloadContacts(program, rows, '원더몬크-지원자-연락처', ['1차 결과'],
    (row) => [row.first_result ? label(row.first_result) : '미정']);
}

export function downloadInterviewContacts(program, rows, groups, filename = '원더몬크-대면면접-명단') {
  const slots = new Map(groups.map((group) => [group.id, group]));
  return downloadContacts(program, rows, filename, ['면접 조', '면접 일정', '참석 응답', '당일 출결'], (row) => {
    const slot = slots.get(row.slot_id);
    return [slot?.name ?? '미배정', slot?.starts_at ? when(slot.starts_at, true) : '',
      label(row.interview_reply), label(row.attendance)];
  });
}
