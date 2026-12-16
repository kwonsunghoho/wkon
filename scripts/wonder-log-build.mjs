// 저장소 밖 별도 빌드 디렉터리에서 설치 후 실행한다.
// npm install --ignore-scripts yjs@13.6.33 quill@2.0.3 quill-cursors@6.1.2 esbuild@0.28.2
// 테스트는 playwright-core@1.66.0 ws@8.23.3 @electric-sql/pglite@0.6.3을 함께 설치한다.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
await mkdir('vendor', { recursive: true });
await build({
  stdin: {
    contents:
      "export * as Y from 'yjs'; export {default as Quill} from 'quill';export {default as Cursors} from 'quill-cursors';",
    resolveDir: process.cwd(),
  },
  outfile: 'vendor/wonder-log.mjs',
  minify: true,
  bundle: true,
  format: 'esm',
  legalComments: 'inline',
});
await build({
  entryPoints: ['node_modules/quill/dist/quill.core.css'],
  minify: true,
  outfile: 'vendor/wonder-log.css',
});

const cursorLicense =
  'MIT License\n\nCopyright (c) 2016 Reedsy, Pedro Machado Santa <pedro.santa@gmail.com>\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.';
let notices = '';
for (const name of [
  'yjs',
  'lib0',
  'quill',
  'quill-cursors',
  'quill-delta',
  'fast-diff',
  'lodash-es',
  'lodash.clonedeep',
  'lodash.isequal',
  'eventemitter3',
  'parchment',
  'isomorphic.js',
]) {
  const folder = 'node_modules/' + name;
  const license = (await readdir(folder)).find((x) => /^licen[sc]e(\..+)?$/i.test(x));
  const meta = JSON.parse(await readFile(folder + '/package.json', 'utf8'));
  notices +=
    name +
    ' ' +
    meta.version +
    ' · ' +
    meta.license +
    '\n' +
    (license ? await readFile(folder + '/' + license, 'utf8') : name === 'quill-cursors' ? cursorLicense : '') +
    '\n\n';
}
await writeFile('vendor/wonder-log-licenses.txt', notices);
