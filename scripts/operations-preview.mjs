// 기존 5516 프리뷰의 직원·학생 전환 주소에 최신 운영 화면과 합성 DB를 연결한다.
process.env.PORT ||= '5516';
process.env.MONC_LEGACY_PREVIEW='1';
await import('./operations-flow-preview.mjs');
