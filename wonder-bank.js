// 거래 내역 원본은 이 탭 안에서만 읽는다. 일치한 행도 운영자의 확인 후 반영한다.
import { byId, h, notice, options, rpc, run, won } from './wonder-common.js';
function rowsCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (quoted) throw Error('CSV의 따옴표 형식을 확인해 주세요.');
  if (row.length || cell) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
async function readXlsx(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    files = new Map(),
    decoder = new TextDecoder();
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && dv.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || end < bytes.length - 65557) throw Error('암호를 해제한 XLSX 또는 CSV 파일을 선택해 주세요.');
  let at = dv.getUint32(end + 16, true);
  for (let i = 0; i < dv.getUint16(end + 10, true); i++) {
    if (dv.getUint32(at, true) !== 0x02014b50) throw Error('엑셀 파일 구조를 확인해 주세요.');
    const len = dv.getUint16(at + 28, true), name = decoder.decode(bytes.subarray(at + 46, at + 46 + len));
    files.set(name, {
      method: dv.getUint16(at + 10, true),
      size: dv.getUint32(at + 20, true),
      offset: dv.getUint32(at + 42, true),
      raw: dv.getUint32(at + 24, true),
    });
    at += 46 + len + dv.getUint16(at + 30, true) + dv.getUint16(at + 32, true);
  }
  async function xml(name) {
    const f = files.get(name);
    if (!f) return null;
    if (f.raw > 12 * 1024 * 1024) throw Error('거래 기간을 줄여 파일을 나눠 주세요.');
    const o = f.offset + 30 + dv.getUint16(f.offset + 26, true) + dv.getUint16(f.offset + 28, true);
    if (dv.getUint32(f.offset, true) !== 0x04034b50 || o + f.size > bytes.length) {
      throw Error('손상된 엑셀 파일입니다.');
    }
    let raw = bytes.subarray(o, o + f.size);
    if (f.method === 8) {
      const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),
        out = new Uint8Array(f.raw);
      let pos = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (pos + value.length > out.length) {
          await reader.cancel();
          throw Error('엑셀 압축 크기를 확인해 주세요.');
        }
        out.set(value, pos);
        pos += value.length;
      }
      raw = out;
    } else if (f.method !== 0) throw Error('이 파일은 CSV로 저장해 주세요.');
    const doc = new DOMParser().parseFromString(decoder.decode(raw), 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('엑셀 표를 해석할 수 없습니다.');
    return doc;
  }
  const strings = await xml('xl/sharedStrings.xml');
  const shared = [...(strings?.getElementsByTagName('si') || [])].map((si) =>
    [...si.getElementsByTagName('t')].map((n) => n.textContent).join('')
  );
  const book = await xml('xl/workbook.xml'), relationships = await xml('xl/_rels/workbook.xml.rels');
  const first = book?.getElementsByTagName('sheet')[0]?.getAttribute('r:id');
  const target = [...(relationships?.getElementsByTagName('Relationship') || [])].find((r) =>
    r.getAttribute('Id') === first
  )?.getAttribute('Target');
  const name = target
    ? new URL(target, 'https://workbook.invalid/xl/').pathname.slice(1)
    : [...files.keys()].find((x) => /^xl\/worksheets\/sheet\d+\.xml$/.test(x));
  const sheet = await xml(name);
  if (!sheet) throw Error('엑셀에 거래 시트가 없습니다.');
  return [...sheet.getElementsByTagName('row')].map((node) => {
    const row = [];
    for (const c of node.getElementsByTagName('c')) {
      const letters = (c.getAttribute('r') || '').match(/^[A-Z]+/)?.[0];
      if (!letters) continue;
      const idx = [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      if (idx > 255) continue;
      const v = c.getElementsByTagName('v')[0]?.textContent || '';
      row[idx] = c.getAttribute('t') === 's'
        ? shared[Number(v)] || ''
        : c.getAttribute('t') === 'inlineStr'
        ? c.textContent
        : v;
    }
    return row;
  });
}
export function reconcile(rows, candidates, nameCol, amountCol, amount) {
  const norm = (s) => String(s ?? '').normalize('NFKC').replace(/\s/g, '');
  const vals = rows.map((r, i) => ({
    i,
    name: String(r[nameCol] || '').trim(),
    sum: Number(String(r[amountCol] ?? '').replace(/[,\s원₩]/g, '')),
  }));
  const people = new Map(), counts = new Map();
  for (const c of candidates) {
    const n = norm(c.payer);
    if (!people.has(n)) people.set(n, []);
    people.get(n).push(c);
  }
  for (const t of vals) {
    if (t.sum === amount) {
      const n = norm(t.name);
      counts.set(n, (counts.get(n) || 0) + 1);
    }
  }
  return vals.filter((t) => t.name && Number.isFinite(t.sum) && t.sum > 0).map((t) => {
    const n = norm(t.name), matches = people.get(n) || [], repeated = counts.get(n) > 1;
    const reason = t.sum !== amount
      ? '금액 불일치'
      : repeated
      ? '같은 이름·금액 거래 중복'
      : matches.length > 1
      ? '동명이인'
      : !matches.length
      ? '대상 없음'
      : null;
    return { ...t, id: reason ? null : matches[0].id, reason };
  });
}
export function bankPage(host, desk, refresh) {
  host.innerHTML =
    '<section class="wm-panel"><h2>은행 거래 내역 대조</h2><p class="hint">첫 번째 시트의 입금자명과 입금액을 대조합니다. 파일 원본은 서버로 전송하지 않습니다.</p>' +
    '<label class="wm-field"><span>은행 거래 내역 (XLSX·CSV)</span><input type="file" id="statement" accept=".xlsx,.csv"></label><div id="mapping"></div><div id="matches"></div></section>';
  byId('statement').onchange = run(async () => {
    byId('mapping').replaceChildren();
    byId('matches').replaceChildren();
    const f = byId('statement').files[0];
    if (!f) return;
    if (f.size > 12 * 1024 * 1024) throw Error('거래 기간을 줄여 12MB 이하로 나눠 주세요.');
    const raw = new Uint8Array(await f.arrayBuffer());
    let rows;
    if (/\.xlsx$/i.test(f.name)) rows = await readXlsx(raw);
    else {
      let txt = new TextDecoder().decode(raw);
      if (txt.includes('\uFFFD')) txt = new TextDecoder('euc-kr').decode(raw);
      rows = rowsCsv(txt.replace(/^\uFEFF/, ''));
    }
    rows = rows.filter((r) => r.some((c) => String(c || '').trim()));
    if (!rows.length || rows.length > 5000) throw Error('1~5,000행의 거래 내역을 선택해 주세요.');
    let header = rows.slice(0, 25).findIndex((r) => r.some((c) => /입금액|입금금액|거래금액|맡기신/.test(c)));
    if (header < 0) header = 0;
    const columns = rows[header].map((v, i) => [i, String(v || '열 ' + (i + 1))]);
    byId('mapping').innerHTML =
      '<div class="wm-grid"><label class="wm-field"><span>입금자명 열</span><select id="nameCol">' +
      options(columns, Math.max(0, rows[header].findIndex((c) => /입금자|보낸|거래기록사항|적요|기재내용/.test(c)))) +
      '</select></label>' +
      '<label class="wm-field"><span>입금액 열</span><select id="amountCol">' +
      options(
        columns,
        Math.max(0, rows[header].findIndex((c) => /입금|거래금액|맡기신/.test(c) && !/입금자/.test(c))),
      ) + '</select></label>' +
      '<label class="wm-field"><span>대조 종류</span><select id="moneyKind"><option value="entry">신청비</option><option value="tuition">수강료</option></select></label></div><button id="match">대조 미리보기</button>';
    byId('match').onclick = run(async () => {
      const kind = byId('moneyKind').value,
        key = kind + '_pay',
        amount = Number(desk.program.policy[kind === 'entry' ? 'entry_fee' : 'tuition']);
      const candidates = desk.rows.filter((r) => r.version && (kind === 'entry' || r.final_result === 'passed'));
      const found = reconcile(
        rows.slice(header + 1),
        candidates,
        Number(byId('nameCol').value),
        Number(byId('amountCol').value),
        amount,
      );
      const clean = found.filter((t) => t.id && candidates.find((r) => r.id === t.id)?.[key] !== 'confirmed');
      byId('matches').innerHTML = '<h3 class="wm-gap">일치 ' + clean.length + '건 · 확인 필요 ' + found.filter((t) =>
        t.reason
      ).length + '건</h3><ul class="wm-list">' + found.map((t) =>
        '<li>' + h(t.name) + ' · ' + h(won(t.sum)) + ' · ' + h(
          t.reason || (clean.some((v) => v.i === t.i) ? '이름·금액 일치' : '이미 확인'),
        ) + '</li>'
      ).join('') + '</ul>' + (clean.length ? '<button class="primary" id="bankConfirm">일치한 입금 확인</button>' : '');
      if (byId('bankConfirm')) {
        byId('bankConfirm').onclick = run(async () => {
          if (!confirm(clean.length + '건의 입금 확인을 반영할까요?')) {
            return;
          }
          const failed = [];
          for (const t of clean) {
            try {
              await rpc('payment', {
                app: t.id,
                kind,
                value: 'confirmed',
                matched_name: t.name,
                matched_amount: t.sum,
              });
            } catch (e) {
              failed.push(t.name + ' · ' + e.message);
            }
          }
          await refresh();
          notice(
            '입금 확인 ' + (clean.length - failed.length) + '건' +
              (failed.length ? ' / 확인 필요 ' + failed.join(', ') : ''),
            !!failed.length,
          );
        });
      }
    });
  });
}
