// 원본은 비공개로 둔다. 인수로 받은 파일을 읽어 SQL Editor에서 실행할 등록문을 만든다.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const recommended = new Map([[2, 5], [5, 3], [7, 5], [9, 5], [11, 3], [12, 5], [16, 3], [19, 3],
  [22, 3], [23, 3], [25, 5], [26, 5], [27, 3], [28, 3], [29, 5], [30, 5]]);

export function parseWonderSource(source) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  function section(start, stop) {
    const begin = lines.findIndex((line) => line.startsWith(start));
    const end = lines.findIndex((line, index) => index > begin && line.startsWith(stop));
    if (begin < 0 || end < 0) throw Error(`원문에서 해당 구간을 찾지 못했습니다. ${start}`);
    return lines.slice(begin + 1, end);
  }
  function paragraphs(block) {
    const first = block.findIndex((line) => line !== '');
    const last = block.findLastIndex((line) => line !== '');
    return block.slice(first, last + 1).join(newline);
  }

  const areas = [];
  const questionLines = section('03. 원더몬크 기본 질문 30개', '04. AI 소재발굴 코치용 시스템 프롬프트');
  let count = 0;
  for (let index = 0; index < questionLines.length; index++) {
    const line = questionLines[index];
    if (/^영역 \d\./.test(line)) {
      areas.push({ title: line, questions: [] });
      continue;
    }
    const match = /^Q(\d{2})\. (.+)$/.exec(line);
    if (!match) continue;
    const no = Number(match[1]);
    const guidance = questionLines[index + 1], example = questionLines[index + 2];
    if (no !== ++count || !areas.length || !guidance || !example?.startsWith('예시  ')) {
      throw Error(`원문에서 Q${match[1]}의 질문, 안내, 예시를 분리하지 못했습니다.`);
    }
    areas.at(-1).questions.push({ no, content: match[2], guidance, example,
      recommended: recommended.get(no) ?? 1, critique: no === 12 ? 3 : 0 });
    index += 2;
  }
  if (areas.length !== 5 || count !== 30 || areas.some((area) => area.questions.length !== 6)) {
    throw Error('5개 영역에 6문항씩 있는 원문이 필요합니다.');
  }

  const recommendations = {};
  for (const line of section('07. 다음 면접 답변 훈련과 연결', '08. 관리자와 선생님')) {
    const match = /^(.+) — (Q\d{2}(?:, Q\d{2})*)$/.exec(line);
    if (match) recommendations[match[1]] = match[2].split(', ').map((question) => Number(question.slice(1)));
  }
  if (Object.keys(recommendations).length !== 11) throw Error('면접 답변 훈련의 추천 기준 11개를 찾지 못했습니다.');

  return {
    content: {
      title: paragraphs(section('화면 제목', '시작 안내문')),
      intro: paragraphs(section('시작 안내문', '작성 안내')),
      writing: paragraphs(section('작성 안내', '목록과 작성 화면')),
      areas,
      recommendations,
    },
    coach: paragraphs(section('[코치 지침 시작]', '[코치 지침 끝]')),
    analysis: paragraphs(section('06. 30문항 완료 후 캐릭터 분석', '07. 다음 면접 답변 훈련과 연결')),
  };
}

export function wonderSeedSql({ content, coach, analysis }) {
  const value = (text) => {
    const tag = '$wm_' + createHash('sha256').update(text).digest('hex') + '$';
    if (text.includes(tag)) throw Error('SQL 문자열 구분자가 원문과 겹칩니다.');
    return tag + text + tag;
  };
  return `select wonder_private.sojae_register(\n  ${value(JSON.stringify(content))}::jsonb,\n  ${value(coach)},\n  ${value(analysis)}\n);\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [sourcePath, outputPath] = process.argv.slice(2);
  if (!sourcePath || !outputPath) throw Error('원문 TXT의 경로와 비공개 저장용 SQL 경로를 지정해 주세요.');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(sourcePath));
  await writeFile(outputPath, wonderSeedSql(parseWonderSource(source)), { encoding: 'utf8', flag: 'wx' });
  console.log('5개 영역, 30문항과 코칭·분석 지침을 비공개 등록문으로 저장했습니다.');
}
