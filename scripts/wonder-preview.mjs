import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { examplePlayer, mediaRange } from './wonder-preview-media.mjs';

// 운영 회원·영상·메일을 연결하지 않는 오너 검토 서버. 실행 수명 동안만 로컬 DB를 유지한다.
export async function servePreview({ as, api, json, admin, student, reviewer, other, example }) {
  const port = Number(process.env.WONDER_PREVIEW_PORT || 43863), origin = 'http://127.0.0.1:' + port;
  const tusSource = process.env.WONDER_TUS || path.resolve('../.wonder-tools/node_modules/tus-js-client/dist/tus.min.js');
  const clips = new Map();
  await as(admin);
  const setup = (await api('home')).programs.filter((g) => g.id !== example.program);
  const hiddenIds = new Set(setup.map((g) => g.id)), hiddenSlugs = new Set(setup.map((g) => g.slug));
  const actors = { applicant: other, passed: example.passedMember, student, reviewer, admin },
    routes = [
      ['홈페이지에서 찾기', '교육 과정 → 원더몬크', '/index.html#learningOptions'],
      ['지원하기', '모집 공고와 지원서', '/wonder.html?program=' + example.slug + '&preview_as=applicant'],
      ['합격자 안내 보기', '내 지원 현황의 트라이아웃 안내', '/wonder.html?program=' + example.slug + '&apply=1&preview_as=passed'],
      [
        '심사하기',
        '영상과 심사표',
        '/wonder-review.html?program=' + example.program + '&app=' + example.reviewApp + '&preview_as=reviewer',
      ],
      ['운영하기', '입금·선발·반 배정', '/wonder-desk.html?program=' + example.program + '&preview_as=admin'],
      ['훈련 기록 보기', '6주 리포트와 환급 현황', '/wonder-training.html?app=' + example.app + '&preview_as=student'],
    ];
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.woff2': 'font/woff2',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
  };
  const html = (title, body) =>
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    title + ' · MONC</title><link rel="stylesheet" href="/wonder.css"><body class="wm"><main class="wm-wrap public">' +
    body + '</main></body></html>';
  const home = html(
    '원더몬크 검토',
    '<section class="wm-paper"><p class="wm-kicker">MONC · 홈페이지 검토</p><h1>원더몬크 1기</h1><p>역할을 선택해 홈페이지를 사용해 보세요. 일정과 회원은 검토용 예시입니다.</p><ul class="wm-list">' +
      routes.map(([title, hint, href]) =>
        '<li><a class="wm-btn primary" href="' + href + '">' + title + '</a> ' + hint + '</li>'
      ).join('') +
      '</ul><p class="hint">파일이 있으면 이 PC에서 올려볼 수 있습니다. 영상과 지원 내용은 검토 서버를 종료할 때 초기화됩니다.</p></section>',
  );
  const client =
    "(()=>{const p=new URLSearchParams(location.search);if(p.get('preview_as'))sessionStorage.setItem('wonder-role',p.get('preview_as'));const role=sessionStorage.getItem('wonder-role')||'applicant',ids=" +
    JSON.stringify(actors) +
    ";const session={user:{id:ids[role]}};const send=async(name,args)=>{const r=await fetch('/preview-rpc',{method:'POST',headers:{'Content-Type':'application/json','X-Wonder-Role':role},body:JSON.stringify({name,args})});return r.json();};window.MONC={getSession:async()=>session,requireSession:async()=>session,requireConsent:async()=>true,getMyProfile:async()=>({name:'예시 지원자',email:'applicant@example.invalid',phone:'010-0000-0000'}),sb:{rpc:send,auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session}})},functions:{invoke:(name,{body})=>send(name,body)}}};})();";
  let serial = Promise.resolve();
  async function body(req) {
    let size = 0;
    const parts = [];
    for await (const part of req) {
      size += part.length;
      if (size > 90000) throw Error('입력 분량을 확인해 주세요.');
      parts.push(part);
    }
    return JSON.parse(Buffer.concat(parts).toString());
  }
  async function call(actor, { name, args }) {
    await as(actor);
    if (name === 'wonder_catalog') {
      return (await json('select public.wonder_catalog($1) j', [args.p_slug || ''])).filter((g) =>
        !hiddenIds.has(g.id)
      );
    }
    if (name === 'wonder_api') {
      const result = await api(args.p_action, args.p);
      if (args.p_action === 'home') {
        for (const key of ['desks', 'programs']) result[key] = result[key].filter((g) => !hiddenIds.has(g.id));
        for (const key of ['mine', 'notices']) result[key] = result[key].filter((g) => !hiddenSlugs.has(g.slug));
      }
      return result;
    }
    if (name === 'wonder-video' && args.action === 'youtube') {
      if (!/^[\w-]{11}$/.test(args.youtube_id)) throw Error('예시 영상 주소를 확인해 주세요.');
      const t = await api('video_reserve', { app: args.app, method: 'youtube', youtube_id: args.youtube_id });
      await as(null, 'service_role');
      await json("select public.wonder_video_update($1,null,'ready',null) j", [t.id]);
      return { id: t.id, youtube_id: args.youtube_id, state: 'ready' };
    }
    if (name === 'wonder-video' && args.action === 'prepare') {
      const bytes = Number(args.bytes);
      const mime = ['video/mp4', 'video/webm', 'video/quicktime'].includes(args.mime) ? args.mime : 'video/mp4';
      if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > 50 * 1024 * 1024) {
        throw Error('미리보기에서는 50MB 이하 영상으로 시험해 주세요.');
      }
      const previous = [...clips.values()].filter((clip) => clip.actor === actor);
      if (previous.reduce((sum, clip) => sum + clip.bytes, 0) + bytes > 100 * 1024 * 1024) {
        throw Error('미리보기 용량에 도달했습니다. 검토 서버를 다시 시작해 주세요.');
      }
      const t = await api('video_reserve', { app: args.app, method: 'file', bytes });
      const key = randomUUID();
      clips.set(t.id, { key, actor, mime, bytes, offset: 0, parts: [] });
      return { id: t.id, upload_url: origin + '/preview-upload/' + key };
    }
    if (name === 'wonder-video' && ['status', 'play'].includes(args.action)) {
      const item = await api('video_access', { id: args.id });
      const clip = clips.get(args.id);
      if (args.action === 'play') {
        return { url: clip?.file ? '/preview-player?file=' + clip.key : '/preview-player', state: item.state };
      }
      if (!clip?.file || clip.actor !== actor) return { id: args.id, state: 'pending' };
      await as(null, 'service_role');
      await json("select public.wonder_video_update($1,$2,'ready',null) j", [args.id, clip.key]);
      return { id: args.id, state: 'ready' };
    }
    throw Error('로컬 검토에서 영상 제출은 예시 YouTube 링크를 이용해 주세요.');
  }
  const server = http.createServer(async (req, res) => {
    const send = (code, mime, content) => {
      res.writeHead(code, {
        'Content-Type': mime,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; form-action 'self'; frame-ancestors 'self'",
      });
      res.end(content);
    };
    try {
      if (req.headers.host !== '127.0.0.1:' + port) return send(403, 'text/plain', 'Local preview only');
      const url = new URL(req.url, origin), u = url.pathname;
      if (u === '/preview-rpc') {
        if (
          req.method !== 'POST' || req.headers.origin !== origin || !Object.hasOwn(actors, req.headers['x-wonder-role'])
        ) return send(403, 'application/json', '{}');
        const msg = await body(req), actor = actors[req.headers['x-wonder-role']];
        const job = serial.then(() => call(actor, msg));
        serial = job.catch(() => {});
        try {
          return send(200, 'application/json', JSON.stringify({ data: await job }));
        } catch (e) {
          return send(200, 'application/json', JSON.stringify({ error: { code: e.code, message: e.message } }));
        }
      }
      if (u.startsWith('/preview-upload/')) {
        const clip = [...clips.values()].find((v) => u === '/preview-upload/' + v.key);
        if (!clip) return send(404, 'text/plain', 'Not found');
        function tusReply(status) {
          res.writeHead(status, {
            'Tus-Resumable': '1.0.0',
            'Upload-Length': String(clip.bytes),
            'Upload-Offset': String(clip.offset),
            'Cache-Control': 'no-store',
          });
          res.end();
        }
        if (req.method === 'HEAD') return tusReply(200);
        if (req.method !== 'PATCH') return tusReply(405);
        if (req.headers.origin !== origin || clip.writing || clip.file ||
            Number(req.headers['upload-offset']) !== clip.offset) return tusReply(409);
        clip.writing = true;
        try {
          const parts = [];
          let received = 0;
          for await (const chunk of req) {
            received += chunk.length;
            if (clip.offset + received > clip.bytes) return tusReply(413);
            parts.push(chunk);
          }
          clip.parts.push(...parts);
          clip.offset += received;
          if (clip.offset === clip.bytes) {
            clip.file = Buffer.concat(clip.parts, clip.bytes);
            clip.parts = [];
          }
          return tusReply(204);
        } finally {
          clip.writing = false;
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'GET');
      if (u === '/') return send(200, types['.html'], home);
      if (u === '/preview-player') {
        const key = url.searchParams.get('file');
        const player = key && /^[a-f0-9-]{36}$/.test(key)
          ? examplePlayer.replace('/preview-media.mp4', '/preview-media.mp4?file=' + key).replace('8초 검토용 영상', '업로드한 검토 영상')
          : examplePlayer;
        return send(200, types['.html'], player);
      }
      if (u === '/preview-media.mp4') {
        const key = url.searchParams.get('file');
        const uploaded = key && [...clips.values()].find((v) => v.key === key);
        if (key && !uploaded?.file) return send(404, 'text/plain', 'Not found');
        const clip = await mediaRange(req.headers.range, uploaded?.file, uploaded?.mime);
        res.writeHead(clip.status, clip.headers);
        res.end(clip.body);
        return;
      }
      if (u === '/preview-tus.js') return send(200, types['.js'], await fs.readFile(tusSource));
      if (u === '/supabase-config.js') return send(200, types['.js'], client);
      const isHome = u === '/index.html';
      const isHomeAsset =
        /^\/(?:index\.css|home-intro\.(?:js|css)|(?:platform|community-home)\.css|images\/(?:hero-window-(?:web|mob)|hero-expression|hero-sky-sunset|door-course|door-challenge|cd-band-voice|cd-outro)\.webp)$/
          .test(u);
      const isPage = /^\/wonder(?:-(?:desk|review|training))?\.html$/.test(u);
      if (
        !isHome && !isHomeAsset && !isPage &&
        !/^\/(?:wonder(?:-(?:common|desk|review|training|settings|bank|entry|services))?\.(?:js|css)|tokens\.css|nav\.css|nav\.js|inapp\.js|fonts\/classroom\/PretendardVariable\.woff2|images\/MONC_Logo_Full_Package\/assets\/(?:favicon\/favicon\.ico|web\/monc-logo-transparent-640\.webp))$/
          .test(u)
      ) {
        if (u.endsWith('.html')) {
          return send(
            200,
            types['.html'],
            html(
              '기존 MONC 페이지',
              '<section class="wm-paper"><h1>기존 MONC 서비스</h1><p>이 검토 서버는 원더몬크 화면을 제공합니다.</p><a href="/">역할 선택으로 돌아가기</a></section>',
            ),
          );
        }
        return send(404, 'text/plain', 'Not found');
      }
      let file = await fs.readFile(path.resolve('.', '.' + u));
      if (isHome) {
        // 검토 중인 홈페이지에서 운영 분석·회원 서비스 호출을 제외한다.
        file = file.toString().replace(
          /<script\b[^>]*>[\s\S]*?<\/script>/gi,
          (tag) => /\bsrc="(?:nav|inapp|home-intro|supabase-config|wonder-entry)\.js(?:\?[^"]*)?"/.test(tag) ? tag : '',
        );
      }
      if (isPage) {
        file = file.toString().replace(/<script[^>]*src="https:\/\/[^"]+"[^>]*><\/script>/g, (tag) =>
          tag.includes('tus-js-client') ? '<script defer src="/preview-tus.js"></script>' : ''
        ).replace(
          /<main([^>]*)>/,
          '<main$1><p style="margin:0 0 10px"><a href="/">← 검토 역할 선택</a></p>',
        );
      }
      if (u === '/wonder-common.js') {
        file = file.toString().replace('https://www.youtube-nocookie.com/embed/', '/preview-player?video=').replace(
          'https://youtu.be/',
          '/preview-player?video=',
        ).replace('YouTube에서 열기', '검토용 영상 열기');
      }
      return send(200, types[path.extname(u)], file);
    } catch {
      return send(400, 'text/plain; charset=utf-8', '검토 요청을 확인해 주세요.');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  console.log('원더몬크 로컬 검토 ' + origin);
  await new Promise((resolve) => server.once('close', resolve));
}
