import { Y, Quill, Cursors } from './vendor/wonder-log.mjs';
Quill.register('modules/cursors', Cursors);
const uuid = () => crypto.randomUUID();
const chars = (bytes) => bytes.toBase64?.() || btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const LOCAL = Symbol('local');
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
    this.info = await rpc('open', { ...this.args, pos: null });
    this.prefix = 'wl:' + this.info.user + ':' + this.app + ':';
    this.apply(this.info);
    while (this.rev < this.info.rev) this.apply(await rpc('sync', this.args));
    if (this.info.book.editable) {
      const saved = Object.keys(localStorage)
        .filter((k) => k.startsWith(this.prefix))
        .map((k) => JSON.parse(localStorage.getItem(k)))
        .sort((a, b) => a.time - b.time);
      for (const op of saved) {
        this.queue.push(op);
        Y.applyUpdate(this.field(op.field).doc, bytes(op.delta));
      }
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
    this.queue.push(op);
    try {
      localStorage.setItem(this.prefix + op.token, JSON.stringify(op));
    } catch {
      this.events.notice('기기 임시 저장 공간이 부족해요. 저장될 때까지 창을 열어 두세요.');
    }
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
      for (const change of changes) localStorage.removeItem(this.prefix + change.token);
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
    this.atomic = { field: key, token: uuid(), delta: chars(Y.encodeStateAsUpdate(d, vector)), kind, base };
    this.status();
    this.schedule(0);
    return true;
  }
  set(key, value) {
    const t = this.field(key);
    t.doc.transact(() => t.doc.getMap('meta').set('value', value), LOCAL);
  }
  deny() {
    if (this.prefix)
      for (const key of Object.keys(localStorage)) if (key.startsWith(this.prefix)) localStorage.removeItem(key);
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
    q.setContents(clean(text.toDelta()), 'silent');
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
