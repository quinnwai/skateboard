import { StoreError, type CollectionName, type Collections, type Docs, type Limits, type Person, type Store, type Usage } from '@crew/core';

/* Minimal shapes of the artifact runtime capabilities this page uses (runtime contract 0.2.x). */
type Snap = { id: string; exists: boolean; data(): Record<string, unknown> | undefined };
type QuerySnap = { docs: Snap[] };
type DbErr = { code: string; message: string };
type DocRef = {
  set(d: object): Promise<void>;
  update(d: object): Promise<void>;
  delete(): Promise<void>;
};
type Db = {
  doc(path: string): DocRef;
  collection(path: string): { onSnapshot(next: (s: QuerySnap) => void, err?: (e: DbErr) => void): () => void };
};
type Assets = {
  upload(blob: Blob, o?: { type?: string }): Promise<{ id: string; url: string; sizeBytes: number }>;
  list(): Promise<{ usage: { bytes: number; maxBytes: number } }>;
  delete(ref: string): Promise<{ deleted: boolean }>;
};
type User = {
  me(): Promise<{ id: string | null; name?: string }>;
  id(): Promise<string | null>;
  profiles(ids: string[]): Promise<Record<string, { name?: string }>>;
};
type Claude = { use(name: string): Promise<unknown> };

export function claudeRuntime(): Claude | null {
  return (window as unknown as { claude?: Claude }).claude ?? null;
}

/**
 * Prototype A storage: the artifact's own db, assets and user capabilities.
 * Limits checked 2026-12-11 (PRD T5, T7): 32 MiB per file, 1 GiB per artifact,
 * mp4/webm video, png/jpeg/gif/webp images.
 */
export class ArtifactStore implements Store {
  readonly kind = 'artifact' as const;
  readonly limits: Limits = {
    maxFileBytes: 32 * 1024 * 1024,
    capBytes: 950e6,
    storeTypes: ['video/mp4', 'video/webm', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'],
    label: 'Artifact storage',
  };

  private constructor(private db: Db, private assets: Assets | null, private user: User | null) {}

  static async connect(claude: Claude): Promise<ArtifactStore> {
    const [db, assets, user] = await Promise.all([claude.use('db'), claude.use('assets'), claude.use('user')]);
    if (!db) throw new Error('This board needs you to be signed in to Claude with access to it.');
    return new ArtifactStore(db as Db, assets as Assets | null, user as User | null);
  }

  /** People who can only view get no assets capability. */
  get canUpload() {
    return !!this.assets;
  }

  async me(): Promise<Person> {
    const m = await this.user?.me().catch(() => null);
    const id = m?.id ?? (await this.user?.id().catch(() => null)) ?? 'anon';
    return { id, name: m?.name ?? '' };
  }

  async names(ids: string[]) {
    const out: Record<string, string> = {};
    const ps = (await this.user?.profiles(ids).catch(() => ({}))) ?? {};
    for (const id of ids) out[id] = (ps as Record<string, { name?: string }>)[id]?.name || 'Someone';
    return out;
  }

  watch<K extends CollectionName>(c: K, onDocs: (d: Docs<Collections[K]>) => void, onError?: (m: string) => void) {
    return this.db.collection(c).onSnapshot(
      (s) => onDocs(new Map(s.docs.filter((d) => d.exists).map((d) => [d.id, d.data() as Collections[K]]))),
      (e) => onError?.(e.code === 'revoked' ? 'Lost connection to the board. Reload to try again.' : e.message),
    );
  }

  async set<K extends CollectionName>(c: K, id: string, data: Collections[K]) {
    await this.db.doc(`${c}/${id}`).set(clean(data)).catch(mapDb);
  }

  async update<K extends CollectionName>(c: K, id: string, patch: Partial<Collections[K]>) {
    await this.db.doc(`${c}/${id}`).update(clean(patch)).catch(mapDb);
  }

  async remove(c: CollectionName, id: string) {
    await this.db.doc(`${c}/${id}`).delete().catch(mapDb);
  }

  async upload(blob: Blob, type: string) {
    if (!this.assets) throw new StoreError('not_allowed', 'Only crew members invited as Editors can add clips.');
    try {
      const r = await this.assets.upload(blob, { type });
      return { id: r.id, bytes: r.sizeBytes };
    } catch (e) {
      const err = e as DbErr;
      if (err.code === 'too_large') throw new StoreError('too_large', 'This file is over 32 MB, the most one file can be here.');
      if (err.code === 'unsupported_type') throw new StoreError('unsupported_type', err.message);
      if (err.code === 'quota_or_state') throw new StoreError('storage_full', 'The board’s storage is full.');
      throw new StoreError('unknown', err.message ?? String(e));
    }
  }

  async deleteFile(id: string) {
    await this.assets?.delete(id);
  }

  fileUrl(id: string) {
    return '/_blob/' + id;
  }

  async usage(): Promise<Usage> {
    if (!this.assets) return { bytes: 0, maxBytes: 1 << 30 };
    const r = await this.assets.list();
    return { bytes: r.usage.bytes, maxBytes: r.usage.maxBytes };
  }
}

/** db bodies are plain JSON: drop undefined fields. */
function clean<T extends object>(o: T): T {
  return JSON.parse(JSON.stringify(o));
}

function mapDb(e: DbErr): never {
  if (e.code === 'quota_exceeded') throw new StoreError('storage_full', 'The board’s database is full.');
  if (e.code === 'invalid_argument') throw new StoreError('not_allowed', 'You can view this board but not change it.');
  throw new StoreError('unknown', e.message ?? String(e));
}
