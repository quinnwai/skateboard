import type { Limits, Store, UploadResult, Usage } from './store';
import { StoreError, newId } from './store';
import type { CollectionName, Collections, Docs, Person } from './types';

type Msg =
  | { t: 'set'; c: CollectionName; id: string; data: unknown }
  | { t: 'del'; c: CollectionName; id: string }
  | { t: 'hello'; person: Person };

/**
 * A Store for local development and tests. Documents live in localStorage
 * and sync between tabs with BroadcastChannel. Files live in IndexedDB and
 * are served as object URLs. Two tabs of the same origin act like two devices.
 */
export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  readonly limits: Limits;
  private docs = new Map<CollectionName, Map<string, unknown>>();
  private listeners = new Map<CollectionName, Set<(d: Docs<never>) => void>>();
  private chan: BroadcastChannel;
  private person: Person;
  private people = new Map<string, string>();
  private urls = new Map<string, string>();
  private dbp: Promise<IDBDatabase>;

  constructor(private ns = 'crew-dev', limits?: Partial<Limits>, name?: string) {
    this.limits = {
      maxFileBytes: 32 * 1024 * 1024,
      capBytes: 950e6,
      storeTypes: ['video/mp4', 'video/webm', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'],
      label: 'Local test storage',
      ...limits,
    };
    const saved = sessionStorage.getItem(`${ns}:me`);
    this.person = saved ? JSON.parse(saved) : { id: newId(), name: name ?? `Tester ${Math.floor(Math.random() * 90 + 10)}` };
    sessionStorage.setItem(`${ns}:me`, JSON.stringify(this.person));
    this.people.set(this.person.id, this.person.name);
    const raw = localStorage.getItem(`${ns}:docs`);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Record<string, unknown>>;
      for (const [c, m] of Object.entries(parsed)) this.docs.set(c as CollectionName, new Map(Object.entries(m)));
    }
    const ppl = localStorage.getItem(`${ns}:people`);
    if (ppl) for (const [k, v] of Object.entries(JSON.parse(ppl) as Record<string, string>)) this.people.set(k, v);
    this.savePeople();
    this.chan = new BroadcastChannel(ns);
    this.chan.onmessage = (e: MessageEvent<Msg>) => this.apply(e.data, false);
    this.chan.postMessage({ t: 'hello', person: this.person } satisfies Msg);
    this.dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(ns, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  private savePeople() {
    localStorage.setItem(`${this.ns}:people`, JSON.stringify(Object.fromEntries(this.people)));
  }

  private col(c: CollectionName) {
    let m = this.docs.get(c);
    if (!m) this.docs.set(c, (m = new Map()));
    return m;
  }

  private apply(msg: Msg, local: boolean) {
    if (msg.t === 'hello') {
      this.people.set(msg.person.id, msg.person.name);
      this.savePeople();
      return;
    }
    const m = this.col(msg.c);
    if (msg.t === 'set') m.set(msg.id, msg.data);
    else m.delete(msg.id);
    if (local) {
      const all: Record<string, Record<string, unknown>> = {};
      for (const [c, mm] of this.docs) all[c] = Object.fromEntries(mm);
      localStorage.setItem(`${this.ns}:docs`, JSON.stringify(all));
      this.chan.postMessage(msg);
    }
    this.emit(msg.c);
  }

  private emit(c: CollectionName) {
    const snapshot = new Map(this.col(c)) as Docs<never>;
    this.listeners.get(c)?.forEach((fn) => fn(snapshot));
  }

  async me() {
    return this.person;
  }

  async names(ids: string[]) {
    return Object.fromEntries(ids.map((id) => [id, this.people.get(id) ?? 'Someone']));
  }

  watch<K extends CollectionName>(c: K, onDocs: (d: Docs<Collections[K]>) => void) {
    let set = this.listeners.get(c);
    if (!set) this.listeners.set(c, (set = new Set()));
    const fn = onDocs as (d: Docs<never>) => void;
    set.add(fn);
    queueMicrotask(() => fn(new Map(this.col(c)) as Docs<never>));
    return () => set!.delete(fn);
  }

  async set<K extends CollectionName>(c: K, id: string, data: Collections[K]) {
    this.apply({ t: 'set', c, id, data: structuredClone(data) }, true);
  }

  async update<K extends CollectionName>(c: K, id: string, patch: Partial<Collections[K]>) {
    const cur = this.col(c).get(id);
    if (!cur) throw new StoreError('unknown', `No ${c}/${id}`);
    this.apply({ t: 'set', c, id, data: { ...(cur as object), ...structuredClone(patch) } }, true);
  }

  async remove(c: CollectionName, id: string) {
    this.apply({ t: 'del', c, id }, true);
  }

  async upload(blob: Blob, type: string): Promise<UploadResult> {
    if (blob.size > this.limits.maxFileBytes) throw new StoreError('too_large', 'File too large');
    if (!this.limits.storeTypes.includes(type)) throw new StoreError('unsupported_type', `Cannot store ${type}`);
    const id = newId();
    const db = await this.dbp;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').put(new Blob([blob], { type }), id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    this.urls.set(id, URL.createObjectURL(blob));
    return { id, bytes: blob.size };
  }

  async deleteFile(id: string) {
    const db = await this.dbp;
    db.transaction('files', 'readwrite').objectStore('files').delete(id);
  }

  /** Object URLs are per tab, so a file uploaded in another tab is fetched from IndexedDB first. */
  fileUrl(id: string) {
    const u = this.urls.get(id);
    if (u) return u;
    void this.load(id);
    return '';
  }

  private loading = new Set<string>();
  private async load(id: string) {
    if (this.loading.has(id)) return;
    this.loading.add(id);
    const db = await this.dbp;
    const blob = await new Promise<Blob | undefined>((resolve) => {
      const r = db.transaction('files').objectStore('files').get(id);
      r.onsuccess = () => resolve(r.result as Blob | undefined);
      r.onerror = () => resolve(undefined);
    });
    if (blob) {
      this.urls.set(id, URL.createObjectURL(blob));
      // Re-render watchers so cards pick up the url.
      this.emit('items');
    }
  }

  async usage(): Promise<Usage> {
    const db = await this.dbp;
    const all = await new Promise<Blob[]>((resolve) => {
      const r = db.transaction('files').objectStore('files').getAll();
      r.onsuccess = () => resolve(r.result as Blob[]);
      r.onerror = () => resolve([]);
    });
    return { bytes: all.reduce((n, b) => n + b.size, 0), maxBytes: 1 << 30 };
  }
}
