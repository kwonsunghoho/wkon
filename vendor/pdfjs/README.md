# vendor/pdfjs — pdf.js 벤더 사본

- 출처: npm `pdfjs-dist` **4.10.38** 의 **legacy 빌드**(구형 폰 지원 폭이 넓다) + `cmaps/` + `standard_fonts/`. 라이선스 Apache-2.0(`LICENSE`).
- 자료실 읽기 화면(`lab-viewer.js`)과 관리자 공통 표시본 검사(`lab-common-pdf.mjs`)가 필요할 때만 로드한다. 표시본 작성에는 npm `pdf-lib` 1.17.1의 ESM 배포본을 사용하며 라이선스는 `vendor/pdf-lib/LICENSE.md`에 있다.
- 전송 실측(2026-08-10, gzip): `pdf.min.mjs` 398KB→**114KB**, `pdf.worker.min.mjs` 1,417KB→**416KB**. 첫 열람 합계 약 530KB. `cmaps/`·`standard_fonts/`는 특정 PDF 가 필요로 할 때만 낱개로 받아간다.
- 갱신법: 새 tarball(`https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-<버전>.tgz`)에서 `legacy/build/pdf.min.mjs`·`pdf.worker.min.mjs`·`cmaps`·`standard_fonts`·`LICENSE` 를 같은 자리에 덮고, 이 파일의 버전·실측을 갱신한 뒤 `lab-viewer.js` 를 부르는 `VIEWER_SRC` 의 `?v=` 도 올린다(코어·워커 버전이 서로 어긋나면 pdf.js 가 로드를 거부한다 — 항상 한 벌로 교체).
