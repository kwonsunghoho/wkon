export async function readSlides(file) {
  let ext = file.name.toLowerCase().split('.').pop();
  if (file.size > 50 * 1024 * 1024) throw Error('50MB 이하의 자료를 선택해 주세요.');
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    let image = new Image(),
      src = URL.createObjectURL(file);
    image.src = src;
    try {
      await image.decode();
    } catch {
      URL.revokeObjectURL(src);
      throw Error('이미지를 읽지 못했어요. 다른 파일을 선택해 주세요.');
    }
    return [src];
  }
  if (ext === 'pdf') {
    const lib = await import('./vendor/pdfjs/pdf.min.mjs');
    const base = new URL('./vendor/pdfjs/', import.meta.url).href;
    lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
    const task = lib.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      cMapUrl: base + 'cmaps/',
      standardFontDataUrl: base + 'standard_fonts/',
      maxImageSize: 18000000,
      cMapPacked: true,
      useWorkerFetch: false,
      isEvalSupported: false,
    });
    let results = [];
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 20) throw Error('자료는 20장 이내로 준비해 주세요.');
      for (let i = 1; i <= pdf.numPages; i++) {
        let p = await pdf.getPage(i),
          v = p.getViewport({ scale: 1 }),
          vp = p.getViewport({ scale: Math.min(1920 / v.width, 1440 / v.height) }),
          cv = document.createElement('canvas');
        cv.width = Math.ceil(vp.width);
        cv.height = Math.ceil(vp.height);
        await p.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
        results.push(cv.toDataURL('image/jpeg', 0.94));
        cv.width = 1;
        p.cleanup();
      }
      return results;
    } finally {
      await task.destroy();
    }
  }
  if (ext === 'pptx') return await pptx(new Uint8Array(await file.arrayBuffer()));
  throw Error('PPTX, PDF 또는 이미지 파일을 선택해 주세요. 구형 PPT는 PDF로 저장해 주세요.');
}
// 제공된 MONC PT 자료의 로컬 변환기. 문서에 포함된 외부 링크나 매크로는 실행하지 않는다.
async function unzip(a) {
  const v = new DataView(a.buffer, a.byteOffset, a.length),
    s = (i) => v.getUint16(i, true),
    l = (i) => v.getUint32(i, true),
    dec = new TextDecoder(),
    files = new Map();
  let end = a.length - 22;
  while (end >= 0 && end > a.length - 65558 && l(end) !== 0x06054b50) end--;
  if (end < 0 || l(end) !== 0x06054b50) throw Error('파일 형식을 확인해 주세요.');
  let p = l(end + 16),
    n = s(end + 10),
    total = 0;
  for (let i = 0; i < n; i++) {
    if (l(p) !== 0x02014b50) throw Error('파일을 열 수 없습니다.');
    const len = s(p + 28),
      name = dec.decode(a.subarray(p + 46, p + 46 + len)),
      q = l(p + 42),
      pos = q + 30 + s(q + 26) + s(q + 28),
      m = s(p + 10),
      size = l(p + 24),
      input = a.subarray(pos, pos + l(p + 20));
    p += 46 + len + s(p + 30) + s(p + 32);
    if (
      !/^ppt\/(presentation\.xml|_rels\/presentation\.xml.rels|slides\/(?:_rels\/)?slide\d+\.xml(?:.rels)?|theme\/theme1.xml|media\/.+\.(?:png|jpg|jpeg|webp|gif))$/i.test(
        name,
      )
    )
      continue;
    if ((total += size) > 110e6 || size > 26e6) throw Error('이미지가 큰 자료는 PDF로 저장해 주세요.');
    files.set(name, async () => {
      if (m === 0 && input.length === size) return input;
      if (m !== 8) throw Error('지원하지 않는 압축 형식입니다.');
      const reader = new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),
        out = new Uint8Array(size);
      let off = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (off + value.length > size) {
          await reader.cancel();
          throw Error('파일 손상');
        }
        out.set(value, off);
        off += value.length;
      }
      return out;
    });
  }
  return files;
}
async function pptx(bytes) {
  const files = await unzip(bytes),
    dec = new TextDecoder(),
    parser = new DOMParser();
  const xml = async (key) =>
    files.has(key) ? parser.parseFromString(dec.decode(await files.get(key)()), 'application/xml') : null;
  const all = (el, tag) => (el ? [...el.getElementsByTagNameNS('*', tag)] : []),
    one = (e, t) => all(e, t)[0],
    sub = (e, t) => [...(e?.children || [])].find((o) => o.localName === t),
    val = (e, t, d = '') => e?.getAttribute(t) ?? d,
    num = (e, t, d = 0) => Number(val(e, t, d)) || 0;
  const rels = async (key) =>
    Object.fromEntries(
      all(await xml(key), 'Relationship')
        .filter((r) => val(r, 'TargetMode') !== 'External')
        .map((r) => [val(r, 'Id'), val(r, 'Target')]),
    );
  const pres = await xml('ppt/presentation.xml'),
    rels0 = await rels('ppt/_rels/presentation.xml.rels'),
    dim = one(pres, 'sldSz'),
    sw = num(dim, 'cx', 12192000),
    sh = num(dim, 'cy', 6858000),
    w = 1600,
    k = w / sw,
    h = Math.round(sh * k),
    pages = all(pres, 'sldId')
      .map((e) => rels0[val(e, 'r:id')]?.match(/slide\d+\.xml$/)?.[0])
      .filter(Boolean);
  if (!pages.length || pages.length > 20 || h > 3600 || h < 100)
    throw Error('PPTX는 1~20장까지 지원합니다. 표시가 어려운 자료는 PDF로 저장해 주세요.');
  const colors = { tx1: '#172432', tx2: '#354659', bg1: '#ffffff', bg2: '#f3f5f6', accent1: '#18766e' },
    scheme = one(await xml('ppt/theme/theme1.xml'), 'clrScheme');
  function color(e, def) {
    if (!e) return def;
    const rgb = val(one(e, 'srgbClr'), 'val') || val(one(e, 'sysClr'), 'lastClr');
    return /^[a-f0-9]{6}$/i.test(rgb) ? '#' + rgb : colors[val(one(e, 'schemeClr'), 'val')] || def;
  }
  for (const el of scheme?.children || []) colors[el.localName] = color(el, '#202020');
  let images = [];
  for (const page of pages) {
    const doc = await xml('ppt/slides/' + page),
      ref = await rels('ppt/slides/_rels/' + page + '.rels'),
      cv = document.createElement('canvas');
    await document.fonts?.load('600 20px "MONC Home"', doc.documentElement.textContent).catch(()=>{});
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = color(one(one(doc, 'bg'), 'solidFill'), '#fff');
    ctx.fillRect(0, 0, w, h);
    async function paint(tree) {
      for (const el of tree?.children || []) {
        let type = el.localName;
        if (!['sp', 'pic', 'grpSp', 'graphicFrame', 'cxnSp'].includes(type)) continue;
        const pp = sub(el, 'spPr') || sub(el, 'grpSpPr'),
          tr = sub(pp, 'xfrm') || sub(el, 'xfrm'),
          off = sub(tr, 'off'),
          ext = sub(tr, 'ext'),
          ph = one(el, 'ph'),
          isTitle = /title/i.test(val(ph, 'type'));
        let x = num(off, 'x', sw * 0.06) * k,
          y = num(off, 'y', sh * (isTitle ? 0.06 : 0.28)) * k,
          bw = num(ext, 'cx', sw * 0.88) * k,
          bh = num(ext, 'cy', sh * (isTitle ? 0.2 : 0.65)) * k;
        ctx.save();
        ctx.translate(x + bw / 2, y + bh / 2);
        ctx.rotate(((num(tr, 'rot') / 60000) * Math.PI) / 180);
        ctx.translate(-bw / 2, -bh / 2);
        if (type === 'grpSp') {
          let size = sub(tr, 'chExt'),
            start = sub(tr, 'chOff');
          ctx.scale(bw / (num(size, 'cx') * k || bw || 1), bh / (num(size, 'cy') * k || bh || 1));
          ctx.translate(-num(start, 'x') * k, -num(start, 'y') * k);
          await paint(el);
          ctx.restore();
          continue;
        }
        if (type === 'pic') {
          const file = ref[val(one(el, 'blip'), 'r:embed')]?.split('/').pop(),
            data = files.get('ppt/media/' + file);
          if (data)
            try {
              const im = await createImageBitmap(new Blob([await data()]));
              ctx.drawImage(im, 0, 0, bw, bh);
              im.close();
            } catch {}
          ctx.restore();
          continue;
        }
        let shape = val(sub(pp, 'prstGeom'), 'prst'),
          fill = color(sub(pp, 'solidFill'), null),
          ln = sub(pp, 'ln'),
          border = color(sub(ln, 'solidFill'), null);
        ctx.beginPath();
        if (shape === 'ellipse') ctx.ellipse(bw / 2, bh / 2, bw / 2, bh / 2, 0, 0, 7);
        else if (type === 'cxnSp' || shape === 'line') {
          ctx.moveTo(0, 0);
          ctx.lineTo(bw, bh);
        } else ctx.rect(0, 0, bw, bh);
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (border) {
          ctx.lineWidth = Math.max(1, num(ln, 'w') * k);
          ctx.strokeStyle = border;
          ctx.stroke();
        }
        const body = sub(el, 'txBody'),
          ops = sub(body, 'bodyPr'),
          left = num(ops, 'lIns', 91440) * k,
          room = Math.max(20, bw - left - num(ops, 'rIns', 91440) * k);
        let lines = [],
          height = 0;
        for (const par of all(body, 'p')) {
          let text = all(par, 't')
              .map((e) => e.textContent)
              .join(''),
            fmt = one(par, 'rPr') || one(par, 'defRPr'),
            size = Math.max(9, Math.min(240, num(fmt, 'sz', isTitle ? 3200 : 1800) * 127 * k)),
            font =
              (num(fmt, 'b') || isTitle ? 'bold ' : '') +
              size +
              'px "MONC Home",sans-serif',
            align = val(sub(par, 'pPr'), 'algn'),
            ink = color(one(fmt, 'solidFill'), '#182934');
          ctx.font = font;
          let part = '';
          const push = () => {
            lines.push({ part, font, align, ink, size });
            height += size * 1.3;
            part = '';
          };
          for (let char of text) {
            if (part && ctx.measureText(part + char).width > room) push();
            part += char;
          }
          push();
        }
        let top = val(ops, 'anchor') === 'ctr' ? (bh - height) / 2 : num(ops, 'tIns', 45720) * k;
        for (let { part, font, align, ink, size } of lines) {
          ctx.font = font;
          ctx.fillStyle = ink;
          ctx.textBaseline = 'top';
          const diff = room - ctx.measureText(part).width;
          ctx.fillText(part, left + (align === 'ctr' ? diff / 2 : align === 'r' ? diff : 0), top);
          top += size * 1.3;
        }
        if (type === 'graphicFrame') {
          let rows = all(el, 'tr');
          rows.forEach((row, i) => {
            let cells = all(row, 'tc');
            cells.forEach((c, j) => {
              let cw = bw / cells.length,
                ch = bh / rows.length;
              ctx.fillStyle = color(one(sub(c, 'tcPr'), 'solidFill'), '#f2f6f6');
              ctx.fillRect(j * cw, i * ch, cw - 1, ch - 1);
              ctx.fillStyle = '#14292f';
              ctx.font = Math.min(25, ch * 0.52) + 'px "MONC Home",sans-serif';
              ctx.textBaseline = 'middle';
              ctx.fillText(
                all(c, 't')
                  .map((t) => t.textContent)
                  .join(' '),
                j * cw + 5,
                i * ch + ch / 2,
                Math.max(1, cw - 10),
              );
            });
          });
        }
        ctx.restore();
      }
    }
    await paint(one(doc, 'spTree'));
    images.push(cv.toDataURL('image/jpeg', 0.94));
    cv.width = 1;
  }
  return images;
}
