import type { CollectionName, Collections, Docs, Person } from './types';

/** What one backend can hold. Read by the upload flow and the storage meter. */
export type Limits = {
  /** Largest single file the backend accepts, in bytes. */
  maxFileBytes: number;
  /** Uploads are refused once stored bytes pass this (PRD Safety Laws). */
  capBytes: number;
  /** Content types the backend stores as they are. */
  storeTypes: string[];
  /** Short label for the storage meter, e.g. "Artifact storage". */
  label: string;
};

export type Usage = { bytes: number; maxBytes: number };

export type UploadResult = { id: string; bytes: number };

/**
 * The one storage seam (PRD D10). Prototype A implements it on the artifact
 * db and assets, Prototype B on a Durable Object and R2, tests in memory.
 */
export interface Store {
  readonly kind: 'artifact' | 'selfhost' | 'memory';
  readonly limits: Limits;
  me(): Promise<Person>;
  /** Display names for person ids. Unknown ids map to "Someone". */
  names(ids: string[]): Promise<Record<string, string>>;
  /** Live view of a collection. Calls back with the whole collection on every change. */
  watch<K extends CollectionName>(
    collection: K,
    onDocs: (docs: Docs<Collections[K]>) => void,
    onError?: (message: string) => void,
  ): () => void;
  set<K extends CollectionName>(collection: K, id: string, data: Collections[K]): Promise<void>;
  update<K extends CollectionName>(collection: K, id: string, patch: Partial<Collections[K]>): Promise<void>;
  remove(collection: CollectionName, id: string): Promise<void>;
  upload(blob: Blob, type: string): Promise<UploadResult>;
  deleteFile(id: string): Promise<void>;
  fileUrl(id: string): string;
  usage(): Promise<Usage>;
}

export class StoreError extends Error {
  constructor(
    public code: 'too_large' | 'unsupported_type' | 'storage_full' | 'offline' | 'not_allowed' | 'unknown',
    message: string,
  ) {
    super(message);
  }
}

export function newId(): string {
  const a = new Uint8Array(10);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
}
