/** A clip or photo on the board. Layout (x, y, w) lives here too (PRD D12). */
export type Item = {
  kind: 'video' | 'image';
  title: string;
  tags: string[];
  credit?: string;
  /** Storage id of the file bytes. */
  assetId?: string;
  /** Storage id of a small jpeg poster frame. */
  thumbId?: string;
  durationSec?: number;
  width?: number;
  height?: number;
  x: number;
  y: number;
  w: number;
  by: string;
  createdAt: number;
  updatedAt: number;
  /** Set while the item sits in Trash (PRD Q4). */
  trashedAt?: number;
  uploadState?: 'uploading' | 'failed' | 'ready';
};

/** A labelled area on the board that acts as a folder (PRD D7). */
export type Group = {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: GroupColor;
  by: string;
  createdAt: number;
  trashedAt?: number;
};

export type GroupColor = 'yellow' | 'pink' | 'blue' | 'green' | 'purple' | 'gray';

/** A pen stroke drawn over a paused frame. Points are 0..1 of the video box. */
export type Stroke = { color: string; width: number; points: number[] };

/** A frame note: a timestamp, a sketch and text (PRD D5). */
export type Note = {
  itemId: string;
  t: number;
  text: string;
  strokes: Stroke[];
  by: string;
  createdAt: number;
};

/** One flat comment on a clip (PRD D6). */
export type Comment = {
  itemId: string;
  text: string;
  by: string;
  createdAt: number;
};

export type Activity = {
  at: number;
  by: string;
  verb: 'added' | 'moved' | 'renamed' | 'tagged' | 'trashed' | 'restored' | 'noted' | 'commented' | 'snapshot' | 'restored-snapshot' | 'grouped' | 'emptied-trash';
  label: string;
  target?: string;
};

/** A named copy of the layout and item facts (PRD D9). */
export type Snapshot = {
  name: string;
  at: number;
  by: string;
  items: Record<string, Pick<Item, 'x' | 'y' | 'w' | 'title' | 'tags' | 'trashedAt'>>;
  groups: Record<string, Group>;
  /** Board-specific state, e.g. an Excalidraw scene. */
  board?: unknown;
};

export type Person = { id: string; name: string };

export type Collections = {
  items: Item;
  groups: Group;
  notes: Note;
  comments: Comment;
  activity: Activity;
  snapshots: Snapshot;
};

export type CollectionName = keyof Collections;

export type Docs<T> = Map<string, T>;
