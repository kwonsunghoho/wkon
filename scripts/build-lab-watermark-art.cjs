// 승인된 A안의 벡터 로고와 한글 하단 문구만 담은 두 쪽짜리 투명 PDF를 만든다.
// node scripts/build-lab-watermark-art.cjs [playwright 모듈] [Chromium 실행 파일]
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.argv[2] || 'playwright');
const root = path.resolve(__dirname, '..');
const logo = fs.readFileSync(path.join(root, 'images/MONC_Logo_Full_Package/assets/svg/monc-logo-monochrome-vector.svg'), 'utf8').replace(/^[\s\S]*?(<svg)/, '$1');
const font = fs.readFileSync(path.join(root, 'fonts/classroom/PretendardVariable.woff2')).toString('base64');
(async () => {
  const browser = await chromium.launch({ executablePath: process.argv[3] || undefined });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>MONC 공통 워터마크 A</title><style>
      @font-face{font-family:P;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900}
      @page{size:128pt 38pt;margin:0}*{margin:0;padding:0}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
      section{position:relative;height:38pt;width:128pt;break-after:page;overflow:hidden}section:last-child{break-after:auto}
      svg{width:128pt;height:auto;display:block}path{fill:#0f2e68;fill-opacity:.06;mix-blend-mode:multiply}
      span{position:absolute;left:0;bottom:0;font:400 7.1pt/1.6 P;color:#74777d}
      </style><section>${logo}</section><section><span>© MONC · 무단 복제·배포 금지</span></section></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({path:path.join(root,'images/lab-watermark-a6-v2.pdf'),printBackground:true,preferCSSPageSize:true,tagged:false});
  } finally { await browser.close(); }
})().catch(err=>{ console.error(err); process.exitCode=1; });
