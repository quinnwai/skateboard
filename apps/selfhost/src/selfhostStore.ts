import { StoreError, type CollectionName, type Collections, type Docs, type Limits, type Person, type Store, type Usage } from '@crew/core';

export type SceneEl = { id: string; version: number; versionNonce: number; isDeleted?: boolean; [k: string]: unknown };

type ServerMsg =
  | { t: 'init'; docs: Record<string, unknown>; elements: SceneEl[]; people: Record<string, string> }
  | { t: 'doc'; c: CollectionName; id: string; data: unknown }
  | { t: 'scene'; elements: SceneEl[] }
  | { t: 'people'; people: Record<string, string> }
  | { t: 'ack'; rid: number; ok: boolean; error?: string };

/**
 * Prototype B storage: documents and the Excalidraw scene through one
 * Durable Object over a WebSocket, file bytes in R2 through the Worker.
 */
export class SelfhostStore implements Store {
  readonly kind = 'selfhost' as const;
  readonly limits: Limits = {
    maxFileBytes: 95 * 1024 * 1024,
    capBytes: 9e9,
    storeTypes: ['video/mp4', 'video/webm', 'video/quicktime', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'],
    label: 'R2 storage',
  };
  private docs = new Map<CollectionName, Map<string, unknown>>();
  private watchers = new Map<CollectionName, Set<(d: Docs<never>) => void>>();
  private sceneWatchers = new Set<(els: SceneEl[], initial: boolean) => void>();
  private scene: SceneEl[] = [];
  private people: Record<string, string> = {};
  private ws: WebSocket | null = null;
  private rid = 0;
  private pending = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
  private outbox: string[] = [];
  private ready = false;
  private backoff = 500;
  private person: Promise<Person>;
  private devName: string | null;

  constructor() {
    this.devName = new URLSearchParams(location.search).get('dev') ?? sessionStorage.getItem('crew-dev-name');
    if (import.meta.env.DEV || location.hostname === 'localhost') {
      this.devName ??= `Tester ${Math.floor(Math.random() * 90 + 10)}`;
      sessionStorage.setItem('crew-dev-name', this.devName);
    }
    this.person = this.api('/api/me').then((r) => r.json());
    this.connect();
  }

  private headers(): HeadersInit {
    return this.devName ? { 'X-Dev-User': this.devName } : {};
  }

  private api(path: string, init: RequestInit = {}) {
    return fetch(path, { ...init, headers: { ...this.headers(), ...(init.headers ?? {}) } }).then((r) => {
      if (r.status === 403) throw new StoreError('not_allowed', 'You are not invited to this board yet.');
      return r;
    });
  }

  private connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const q = this.devName ? `?dev=${encodeURIComponent(this.devName)}` : '';
    const ws = new WebSocket(`${proto}//${location.host}/api/ws${q}`);
    this.ws = ws;
    ws.onmessage = (e) => this.onMessage(JSON.parse(e.data as string) as ServerMsg);
    ws.onopen = () => {
      this.backoff = 500;
    };
    ws.onclose = () => {
      this.ready = false;
      this.ws = null;
      setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 10000);
    };
  }

  private onMessage(m: ServerMsg) {
    switch (m.t) {
      case 'init': {
        this.docs.clear();
        for (const [k, v] of Object.entries(m.docs)) {
          const [c, id] = k.split('/') as [CollectionName, string];
          this.col(c).set(id, v);
        }
        this.people = m.people;
        this.scene = m.elements;
        this.ready = true;
        for (const c of ['items', 'groups', 'notes', 'comments', 'activity', 'snapshots'] as CollectionName[]) this.emit(c);
        this.sceneWatchers.forEach((fn) => fn(this.scene, true));
        this.outbox.splice(0).forEach((s) => this.ws?.send(s));
        return;
      }
      case 'doc':
        if (m.data === null) this.col(m.c).delete(m.id);
        else this.col(m.c).set(m.id, m.data);
        this.emit(m.c);
        return;
      case 'scene':
        this.sceneWatchers.forEach((fn) => fn(m.elements, false));
        return;
      case 'people':
        this.people = m.people;
        return;
      case 'ack': {
        const p = this.pending.get(m.rid);
        this.pending.delete(m.rid);
        if (!p) return;
        if (m.ok) p.resolve();
        else p.reject(new StoreError('unknown', m.error ?? 'Write failed'));
      }
    }
  }

  private send(msg: object) {
    const s = JSON.stringify(msg);
    if (this.ready && this.ws?.readyState === WebSocket.OPEN) this.ws.send(s);
    else this.outbox.push(s);
  }

  private request(msg: Record<string, unknown>) {
    const rid = ++this.rid;
    return new Promise<void>((resolve, reject) => {
      this.pending.set(rid, { resolve, reject });
      this.send({ ...msg, rid });
    });
  }

  private col(c: CollectionName) {
    let m = this.docs.get(c);
    if (!m) this.docs.set(c, (m = new Map()));
    return m;
  }

  private emit(c: CollectionName) {
    const snap = new Map(this.col(c)) as Docs<never>;
    this.watchers.get(c)?.forEach((fn) => fn(snap));
  }

  me() {
    return this.person;
  }

  async names(ids: string[]) {
    return Object.fromEntries(ids.map((id) => [id, this.people[id] || 'Someone']));
  }

  watch<K extends CollectionName>(c: K, onDocs: (d: Docs<Collections[K]>) => void) {
    let set = this.watchers.get(c);
    if (!set) this.watchers.set(c, (set = new Set()));
    const fn = onDocs as (d: Docs<never>) => void;
    set.add(fn);
    if (this.ready) queueMicrotask(() => fn(new Map(this.col(c)) as Docs<never>));
    return () => set!.delete(fn);
  }

  async set<K extends CollectionName>(c: K, id: string, data: Collections[K]) {
    this.col(c).set(id, data);
    this.emit(c);
    await this.request({ t: 'set', c, id, data });
  }

  async update<K extends CollectionName>(c: K, id: string, patch: Partial<Collections[K]>) {
    const cur = this.col(c).get(id);
    if (cur) {
      this.col(c).set(id, { ...(cur as object), ...patch });
      this.emit(c);
    }
    await this.request({ t: 'update', c, id, patch });
  }

  async remove(c: CollectionName, id: string) {
    this.col(c).delete(id);
    this.emit(c);
    await this.request({ t: 'del', c, id });
  }

  async upload(blob: Blob, type: string) {
    const r = await this.api('/api/files', { method: 'PUT', body: blob, headers: { 'content-type': type } });
    const body = (await r.json()) as { id?: string; bytes?: number; code?: string; error?: string };
    if (!r.ok || !body.id) {
      const code = body.code === 'too_large' || body.code === 'unsupported_type' || body.code === 'storage_full' ? body.code : 'unknown';
      throw new StoreError(code, body.error ?? `Upload failed (${r.status})`);
    }
    return { id: body.id, bytes: body.bytes ?? blob.size };
  }

  async deleteFile(id: string) {
    await this.api(`/api/files/${id}`, { method: 'DELETE' });
  }

  /** Media tags cannot send headers, so local development passes the tester name in the URL. */
  fileUrl(id: string) {
    return `/api/files/${id}${this.devName ? `?dev=${encodeURIComponent(this.devName)}` : ''}`;
  }

  async usage(): Promise<Usage> {
    return (await this.api('/api/usage')).json();
  }

  /** The Excalidraw scene: initial elements on connect, then other people's changes. */
  watchScene(fn: (els: SceneEl[], initial: boolean) => void) {
    this.sceneWatchers.add(fn);
    if (this.ready) queueMicrotask(() => fn(this.scene, true));
    return () => {
      this.sceneWatchers.delete(fn);
    };
  }

  sendScene(elements: SceneEl[]) {
    if (elements.length) this.send({ t: 'scene', elements });
  }

  /** Fetch a stored image as a data URL, which Excalidraw needs for image elements. */
  async dataUrl(id: string): Promise<string> {
    const blob = await (await this.api(this.fileUrl(id))).blob();
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result as string);
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  }
}
