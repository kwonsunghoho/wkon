import { Y, Quill, Cursors } from './vendor/wonder-log.mjs';
Quill.register('modules/cursors', Cursors);
const uuid = () => crypto.randomUUID();
const chars = (bytes) => bytes.toBase64?.() || btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const LOCAL = Symbol('local');
const MAX_DELTA = 500000; // log_changes.delta의 Base64 글자 수 제한

// 기기에는 원본 하나를 보존하고 전송할 때만 분할한다. 기존 미전송 원고도 동일하게 처리한다.
// Yjs 식별자와 삭제 범위를 유지해야 다음 편집, 실행 취소, 다른 기기의 변경이 그대로 연결된다.
function forSync(op) {
  if (op.delta.length <= MAX_DELTA) return [op];
  const raw = bytes(op.delta);
  const { structs, ds } = Y.decodeUpdate(raw);
  const parts = [];
  const encode = (items) => {
    const { client, clock } = items[0].id;
    const enc = new Y.UpdateEncoderV1();
    enc.writeLen(1); // 로컬 편집 한 건은 단일 client의 연속된 구조체다.
    enc.writeLen(items.length);
    enc.writeClient(client);
    enc.writeLen(clock);
    for (const item of items) item.write(enc, 0);
    enc.writeLen(0); // 삭제 범위는 마지막에 한 번만 전송
    const data = enc.toUint8Array();
    if (data.length <= (MAX_DELTA * 3) / 4) {
      parts.push(chars(data));
    } else if (items.length > 1) {
      const mid = Math.floor(items.length / 2);
      encode(items.slice(0, mid));
      encode(items.slice(mid));
    } else {
      const item = items[0];
      if (!(item.content instanceof Y.ContentString)) throw Error('분할할 수 없는 변경입니다.');
      let mid = Math.floor(item.length / 2);
      if (/[\uDC00-\uDFFF]/.test(item.content.str[mid])) mid--;
      const left = item.content.copy();
      const right = left.splice(mid);
      encode([new Y.Item(item.id, null, item.origin, null, item.rightOrigin, item.parent, item.parentSub, left)]);
      encode([new Y.Item(Y.createID(client, clock + mid), null, Y.createID(client, clock + mid - 1),
        null, item.rightOrigin, item.parent, item.parentSub, right)]);
    }
  };
  if (structs.length) encode(structs);
  if (ds.clients.size) {
    const end = structs.at(-1);
    const vector = new Map(end ? [[end.id.client, end.id.clock + end.length]] : []);
    parts.push(chars(Y.diffUpdate(raw, Y.encodeStateVector(vector))));
  }
  // 재접속 시에도 같은 토큰으로 재전송한다. 마지막 조각의 저장이 확인돼야 원본을 지운다.
  return parts.map((delta, i) => {
    const suffix = (parseInt(op.token.slice(-8), 16) + parts.length - 1 - i) >>> 0;
    return { ...op, token: op.token.slice(0, -8) + suffix.toString(16).padStart(8, '0'), delta };
  });
}
const initial = new Y.Doc();
initial.clientID = 1;
initial.getText('t').insert(0, '\n');
const seed = Y.encodeStateAsUpdate(initial);
export function blank() {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, seed);
  return doc;
}
export function snapshot(changes, field, until = Infinity) {
  const d = blank();
  for (const item of changes) if (item.field === field && item.n <= until) Y.applyUpdate(d, bytes(item.delta));
  return d.getText('t');
}
export async function rpc(act, p = {}) {
  const { data, error } = await MONC.sb.rpc('wonder_log', { act, p });
  if (error) throw error;
  return data;
}
export class Notebook {
  constructor(app, events) {
    this.local = LOCAL;
    this.app = app;
    this.events = events;
    this.session = uuid();
    this.rev = 0;
    this.log = [];
    this.docs = new Map();
    this.inputs = new Map();
    this.queue = [];
    this.listeners = new AbortController();
    this.pos = null;
    this.changed = true;
    this.remote = [];
    this.visible = new Map();
  }
  get args() {
    return { app: this.app, session: this.session, after: this.rev };
  }
  field(key) {
    if (!this.docs.has(key)) {
      const doc = blank();
      const text = doc.getText('t');
      doc.on('update', (delta, origin) => {
        if (origin === LOCAL || origin instanceof Y.UndoManager) this.push(key, delta);
      });
      this.docs.set(key, text);
    }
    return this.docs.get(key);
  }
  value(key) {
    const t = this.field(key);
    return t.doc.getMap('meta').get('value') ?? t.toString().trimEnd();
  }
  apply(data) {
    if (data.classID !== this.info.book.grp || data.editable !== this.info.book.editable) {
      this.deny();
      return;
    }
    this.info.topic = data.topic;
    this.info.teachers = data.teachers;
    this.remote = data.online;
    for (const op of data.changes) {
      if (op.n <= this.rev) continue;
      if (op.n !== this.rev + 1) throw Error('기록 순서 확인');
      Y.applyUpdate(this.field(op.field).doc, bytes(op.delta));
      this.log.push(op);
      this.rev = op.n;
    }
    if (this.rev < data.rev) this.again = true;
  }
  async open() {
    this.info = await rpc('open', { ...this.args, pos: null, initial: true });
    this.prefix = 'wl:' + this.info.user + ':' + this.app + ':';
    this.apply(this.info);
    while (!this.closed && this.rev < this.info.rev) {
      const before = this.rev;
      this.apply(await rpc('sync', { ...this.args, initial: true }));
      if (this.rev === before) throw Error('기록 순서 확인');
    }
    if (this.closed) throw Error('접근 권한 확인');
    if (this.info.book.editable) {
      const saved = [];
      let skipped = false;
      try {
        for (const key of Object.keys(localStorage)) {
          if (!key.startsWith(this.prefix)) continue;
          try {
            const op = JSON.parse(localStorage.getItem(key));
            if (op && this.prefix + op.token === key && op.delta && op.field) saved.push(op);
            else skipped = true;
          } catch {
            skipped = true;
          }
        }
      } catch {
        this.events.notice('기기 임시 저장을 사용할 수 없어요. 저장될 때까지 창을 열어 두세요.');
      }
      for (const op of saved.sort((a, b) => a.time - b.time)) {
        try {
          const parts = forSync(op);
          Y.applyUpdate(this.field(op.field).doc, bytes(op.delta));
          this.queue.push(...parts);
        } catch {
          skipped = true;
        }
      }
      if (skipped) this.events.notice('일부 임시 기록을 읽지 못해 기기에 그대로 보관했어요.');
    }
    return this.info;
  }
  start() {
    const listen = (name, fn) => window.addEventListener(name, fn, { signal: this.listeners.signal });
    listen('online', () => this.schedule(0));
    listen('offline', () => this.status(true));
    listen('focus', () => this.schedule(0));
    const registration = MONC.sb.auth?.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (session?.user?.id && session.user.id !== this.info.user))
        queueMicrotask(() => this.deny());
    });
    this.listeners.signal.addEventListener('abort', () => registration?.data.subscription.unsubscribe());
    listen('pagehide', () => this.close());
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) location.reload();
    });
    const channel = MONC.sb.channel('wonder-log-' + this.session);
    this.channel = channel;
    channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wonder_log_updates', filter: 'app=eq.' + this.app },
        () => this.schedule(12),
      )
      .subscribe((state) => {
        this.live = state === 'SUBSCRIBED';
        this.schedule(0);
      });
    this.pulse = setInterval(() => {
      if (Date.now() - this.lastPos > 4200) this.changed = true;
      this.schedule(0);
    }, 2200);
    this.fallback = setInterval(() => {
      if (!this.live) this.schedule(0);
    }, 550);
    this.schedule(0);
    this.status();
    this.presence();
  }
  push(field, bytesValue) {
    const op = { token: uuid(), field, delta: chars(bytesValue), time: Date.now() };
    try {
      localStorage.setItem(this.prefix + op.token, JSON.stringify(op));
    } catch {
      this.events.notice('기기 임시 저장 공간이 부족해요. 저장될 때까지 창을 열어 두세요.');
    }
    this.queue.push(...forSync(op));
    this.status();
    this.schedule(75);
  }
  status(fail = false) {
    const msg =
      !navigator.onLine || fail
        ? '연결 끊김 · 동기화 대기'
        : this.error
          ? '저장 실패 · 다시 시도'
          : !this.info.book.editable
            ? '읽기 전용'
            : this.queue.length || this.atomic
              ? '저장 중'
              : '저장됨';
    if (!this.closed) this.events.status(msg);
  }
  schedule(ms = 65) {
    if (this.closed) return;
    if (this.busy || this.composing) {
      this.again = true;
      return;
    }
    if (this.timer && ms > 0) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.sync();
    }, ms);
  }
  async sync() {
    if (this.busy || this.closed || this.composing) return;
    this.busy = true;
    this.again = false;
    const changes = this.queue.slice(0, 48);
    const special = !changes.length && this.atomic;
    const args = { ...this.args, changes: special ? [special] : changes };
    if (this.changed) {
      args.pos = this.pos;
      this.lastPos = Date.now();
      this.changed = false;
    }
    try {
      const data = await rpc('sync', args);
      if (this.closed) return;
      if (this.composing) {
        this.again = true;
        return;
      }
      this.apply(data);
      if (this.closed) return;
      try {
        for (const change of changes) localStorage.removeItem(this.prefix + change.token);
      } catch {
        // 서버 확인은 끝났다. 남은 임시 기록은 같은 토큰으로 중복 저장을 막는다.
      }
      this.queue.splice(0, changes.length);
      if (special) {
        this.atomic = null;
        special.conflict = !!data.conflict;
        if (data.conflict) this.events.notice('다른 편집이 먼저 저장됐어요. 최신 내용을 확인해 주세요.');
      }
      this.error = false;
      this.presence();
      this.events.render(data);
      if (this.queue.length || this.atomic) this.again = true;
    } catch (e) {
      if (e.code === '42501') {
        this.deny();
        return;
      }
      this.error = true;
      this.changed = true;
      console.warn('동기화 재시도', e.code || e.message);
    } finally {
      this.busy = false;
      this.status();
      if (this.again && !this.composing && !this.error) this.schedule(12);
    }
  }
  // 복사와 복원은 문서 버전 확인을 마친 후 서버가 채택한 변경만 적용한다.
  replace(key, ops, kind, base = this.rev) {
    if (!this.info.book.editable || this.atomic || this.queue.length || !navigator.onLine || this.composing) {
      this.events.notice('저장 완료 후 다시 시도해 주세요.');
      return false;
    }
    const d = blank();
    Y.applyUpdate(d, Y.encodeStateAsUpdate(this.field(key).doc));
    const vector = Y.encodeStateVector(d),
      text = d.getText('t');
    d.transact(() => {
      text.delete(0, text.length);
      text.applyDelta(ops, { sanitize: false });
    });
    const delta = chars(Y.encodeStateAsUpdate(d, vector));
    if (delta.length > MAX_DELTA) {
      this.events.notice('한 번에 복사하거나 복원하기에는 너무 길어요. 원본은 그대로 유지됩니다.');
      return false;
    }
    this.atomic = { field: key, token: uuid(), delta, kind, base };
    this.status();
    this.schedule(0);
    return true;
  }
  set(key, value) {
    const t = this.field(key);
    t.doc.transact(() => t.doc.getMap('meta').set('value', value), LOCAL);
  }
  deny() {
    try {
      if (this.prefix)
        for (const key of Object.keys(localStorage)) if (key.startsWith(this.prefix)) localStorage.removeItem(key);
    } catch {
      // 기기 저장이 차단되어도 권한 변경은 즉시 반영한다.
    }
    this.close();
    this.events.deny();
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.listeners.abort();
    clearTimeout(this.timer);
    clearInterval(this.pulse);
    clearInterval(this.fallback);
    if (this.channel) MONC.sb.removeChannel(this.channel);
    rpc('leave', this.args).catch(() => {});
    for (const t of this.docs.values()) t.doc.destroy();
  }
  mount(el) {
    const key = el.dataset.field;
    if (this.inputs.has(key)) return;
    const text = this.field(key),
      doc = text.doc,
      undo = new Y.UndoManager(text, { trackedOrigins: new Set([LOCAL]) });
    const q = new Quill(el, {
      theme: null,
      formats: ['bold', 'background', 'list'],
      placeholder: el.dataset.hint || '여기에 작성하세요.',
      readOnly: !this.info.book.editable,
      modules: { history: false, toolbar: false, cursors: { hideDelayMs: 2700, selectionChangeSource: null } },
    });
    const clean = (ops) =>
      ops.map((o) => {
        const item = {};
        for (const type of ['retain', 'delete', 'insert'])
          if (typeof o[type] === (type === 'insert' ? 'string' : 'number')) item[type] = o[type];
        if (o.attributes) {
          item.attributes = {};
          for (const prop of ['bold', 'background', 'list'])
            if (Object.hasOwn(o.attributes, prop)) item.attributes[prop] = o.attributes[prop];
        }
        return item;
      });
    const content = text.toDelta();
    // Quill 기본값과 같은 빈 줄은 다시 넣지 않는다. 빈 목록 등 서식은 유지한다.
    if (content.length !== 1 || content[0].insert !== '\n' || content[0].attributes) {
      q.setContents(clean(content), 'silent');
    }
    q.root.setAttribute('aria-label', el.dataset.label || key);
    q.root.setAttribute('spellcheck', 'false');
    const cursors = q.getModule('cursors');
    this.inputs.set(key, { q, undo, cursors });
    const pos = () => {
      if (!q.hasFocus()) return;
      const sel = q.getSelection();
      if (!sel) return;
      const rel = (i) => Y.createRelativePositionFromTypeIndex(text, Math.min(i, text.length));
      this.pos = { key, start: rel(sel.index), end: rel(sel.index + sel.length) };
      this.changed = true;
      this.focused = key;
      this.schedule(100);
    };
    q.root.addEventListener('focus', () => {
      this.focused = key;
      this.events.focus(key);
      setTimeout(pos, 0);
    });
    q.root.addEventListener('compositionstart', () => {
      this.composing = true;
    });
    q.root.addEventListener('compositionend', () =>
      setTimeout(() => {
        this.composing = false;
        this.schedule(0);
      }, 12),
    );
    q.root.addEventListener(
      'keydown',
      (event) => {
        if (!(event.metaKey || event.ctrlKey) || !['z', 'y'].includes(event.key.toLowerCase())) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.shiftKey || event.key.toLowerCase() === 'y') undo.redo();
        else undo.undo();
      },
      true,
    );
    q.root.addEventListener('beforeinput', (event) => {
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
        event.preventDefault();
        event.inputType === 'historyUndo' ? undo.undo() : undo.redo();
      }
    });
    q.on('selection-change', (range) => {
      if (range) pos();
      else if (this.pos?.key === key) {
        this.pos = null;
        this.changed = true;
        this.schedule(70);
      }
    });
    q.on('text-change', (delta, old, source) => {
      if (source !== 'user' || this.closed) return;
      doc.transact(() => text.applyDelta(clean(delta.ops), { sanitize: false }), LOCAL);
      queueMicrotask(pos);
      this.events.input(key);
    });
    text.observe((e, tr) => {
      if (tr.origin === LOCAL) return;
      const focused = q.hasFocus(),
        range = focused && q.getSelection();
      const top = range ? q.getBounds(range.index)?.top + el.getBoundingClientRect().top : 0;
      q.updateContents(clean(e.delta), 'api');
      if (range) {
        const current = q.getSelection();
        if (current) {
          const shift = q.getBounds(current.index)?.top + el.getBoundingClientRect().top - top;
          if (Math.abs(shift) > 2) window.scrollBy(0, shift);
        }
      }
      this.events.input(key);
    });
  }
  presence() {
    const keep = new Map();
    for (const item of this.remote) {
      const p = item.pos;
      if (!p?.key || !this.inputs.has(p.key)) continue;
      const { cursors } = this.inputs.get(p.key);
      const doc = this.field(p.key).doc;
      const index = (x) =>
        Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(x), doc)?.index;
      try {
        const start = index(p.start),
          end = index(p.end);
        if (start == null || end == null) continue;
        const id = item.session;
        const safe = String(item.name || '참여자').replace(/[<>&"']/g, '');
        cursors.createCursor(id, safe, item.teacher ? '#1769bb' : '#087968');
        cursors.moveCursor(id, { index: Math.min(start, end), length: Math.abs(end - start) });
        keep.set(id, cursors);
      } catch {}
    }
    for (const [id, cursors] of this.visible) if (keep.get(id) !== cursors) cursors.removeCursor(id);
    this.visible = keep;
    this.events.peers(this.remote);
  }
}
