import type { Limits, Usage } from './store';
import type { Group, Item, Snapshot } from './types';

/** Tags typed as "spin, [backwards] #footwork" become ["spin", "backwards", "footwork"]. */
export function parseTags(input: string): string[] {
  const out: string[] = [];
  for (const raw of input.split(/[\s,]+/)) {
    const t = raw.replace(/^[[#]+|[\]]+$/g, '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Tags written in a title in square brackets: "Crossover [spin]" gives ["spin"]. */
export function tagsInTitle(title: string): string[] {
  return parseTags((title.match(/\[[^\]]+\]/g) ?? []).join(' '));
}

/** An item belongs to the smallest live group that holds its centre (PRD D7). */
export function groupOf(item: Pick<Item, 'x' | 'y' | 'w' | 'height' | 'width'>, groups: Map<string, Group>): string | null {
  const c = centre(item);
  let best: string | null = null;
  let bestArea = Infinity;
  for (const [id, g] of groups) {
    if (g.trashedAt) continue;
    if (c.x >= g.x && c.x <= g.x + g.w && c.y >= g.y && c.y <= g.y + g.h) {
      const area = g.w * g.h;
      if (area < bestArea) {
        best = id;
        bestArea = area;
      }
    }
  }
  return best;
}

/** Card height on the board for an item of width w. */
export function cardHeight(item: Pick<Item, 'w' | 'width' | 'height'>): number {
  const ratio = item.width && item.height ? item.height / item.width : 16 / 9;
  // Portrait phone recordings would make very tall cards: clamp the media box.
  const media = item.w * Math.min(Math.max(ratio, 0.5), 1.4);
  return Math.round(media + 44);
}

export function centre(item: Pick<Item, 'x' | 'y' | 'w' | 'width' | 'height'>): { x: number; y: number } {
  return { x: item.x + item.w / 2, y: item.y + cardHeight(item) / 2 };
}

/** What a card shows (the precedence diagram in PRD D12). */
export function cardState(item: Item | undefined, fileMissing: boolean): 'hidden' | 'uploading' | 'failed' | 'ready' {
  if (!item || item.trashedAt) return 'hidden';
  if (item.uploadState === 'uploading') return 'uploading';
  if (item.uploadState === 'failed' || fileMissing || !item.assetId) return 'failed';
  return 'ready';
}

export type UploadCheck = { ok: true } | { ok: false; code: 'storage_full' | 'too_large'; message: string };

/** The storage cap and per-file limit (PRD Safety Laws, A15). */
export function checkUpload(usage: Usage, bytes: number, limits: Limits): UploadCheck {
  if (bytes > limits.maxFileBytes) {
    return { ok: false, code: 'too_large', message: `This file is ${mb(bytes)}. The most one file can be is ${mb(limits.maxFileBytes)}. Trim the clip and try again.` };
  }
  if (usage.bytes + bytes > limits.capBytes) {
    return { ok: false, code: 'storage_full', message: `Storage is full (${mb(usage.bytes)} of ${mb(limits.capBytes)} used). Empty the Trash or ask the owner.` };
  }
  return { ok: true };
}

export function mb(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${(bytes / 1e6).toFixed(1)} MB`;
}

export type FilePlan =
  | { kind: 'video'; action: 'store' | 'transcode' }
  | { kind: 'image'; action: 'store' | 'convert' }
  | { kind: 'reject'; message: string };

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i;
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|heic|heif|avif)$/i;

/**
 * Decide what to do with a picked file. Video is always re-encoded when the
 * browser can (small files, one format); images that the backend cannot
 * store, or that are huge, are converted to jpeg.
 */
export function planFile(file: { name: string; type: string; size: number }, limits: Limits): FilePlan {
  const type = file.type || guessType(file.name);
  if (type.startsWith('video/') || VIDEO_EXT.test(file.name)) return { kind: 'video', action: 'transcode' };
  if (type.startsWith('image/') || IMAGE_EXT.test(file.name)) {
    const storable = limits.storeTypes.includes(type) && type !== 'image/heic';
    return { kind: 'image', action: storable && file.size < 4e6 ? 'store' : 'convert' };
  }
  return { kind: 'reject', message: 'Only videos and photos can go on the board.' };
}

export function guessType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
  };
  return map[ext] ?? '';
}

/** Build a snapshot from the live board (PRD D9). */
export function takeSnapshot(
  name: string, by: string, at: number,
  items: Map<string, Item>, groups: Map<string, Group>, board?: unknown,
): Snapshot {
  const snapItems: Snapshot['items'] = {};
  for (const [id, it] of items) {
    snapItems[id] = { x: it.x, y: it.y, w: it.w, title: it.title, tags: [...it.tags], ...(it.trashedAt ? { trashedAt: it.trashedAt } : {}) };
  }
  const snapGroups: Snapshot['groups'] = {};
  for (const [id, g] of groups) snapGroups[id] = { ...g };
  return { name, at, by, items: snapItems, groups: snapGroups, ...(board !== undefined ? { board } : {}) };
}

export type RestorePlan = {
  itemPatches: Array<[string, Partial<Item>]>;
  groupSets: Array<[string, Group]>;
  groupTrash: string[];
};

/**
 * Work out the writes that make the board match a snapshot. Items added after
 * the snapshot go to Trash rather than being deleted (Safety Law: no hard delete).
 */
export function planRestore(snap: Snapshot, items: Map<string, Item>, groups: Map<string, Group>, now: number): RestorePlan {
  const itemPatches: RestorePlan['itemPatches'] = [];
  for (const [id, it] of items) {
    const s = snap.items[id];
    if (!s) {
      if (!it.trashedAt) itemPatches.push([id, { trashedAt: now }]);
      continue;
    }
    const patch: Partial<Item> = {};
    if (it.x !== s.x || it.y !== s.y || it.w !== s.w) Object.assign(patch, { x: s.x, y: s.y, w: s.w });
    if (it.title !== s.title) patch.title = s.title;
    if (it.tags.join() !== s.tags.join()) patch.tags = [...s.tags];
    if ((it.trashedAt ?? 0) !== (s.trashedAt ?? 0)) patch.trashedAt = s.trashedAt ?? 0;
    if (Object.keys(patch).length) itemPatches.push([id, patch]);
  }
  const groupSets: RestorePlan['groupSets'] = Object.entries(snap.groups);
  const groupTrash = [...groups.keys()].filter((id) => !snap.groups[id] && !groups.get(id)!.trashedAt);
  return { itemPatches, groupSets, groupTrash };
}

/** Items still within their 30 days in Trash, and those past it (PRD Q4). */
export function trashSplit(items: Map<string, Item>, now: number, days = 30): { inTrash: string[]; expired: string[] } {
  const inTrash: string[] = [];
  const expired: string[] = [];
  for (const [id, it] of items) {
    if (!it.trashedAt) continue;
    (now - it.trashedAt > days * 864e5 ? expired : inTrash).push(id);
  }
  return { inTrash, expired };
}

/** Feed rows: live items, newest first, filtered by tag and group. */
export function feedItems(
  items: Map<string, Item>, groups: Map<string, Group>,
  filter: { tag?: string; group?: string; query?: string },
  membership?: Map<string, string | null>,
): Array<[string, Item]> {
  const q = filter.query?.trim().toLowerCase();
  return [...items]
    .filter(([id, it]) => {
      if (it.trashedAt) return false;
      if (filter.tag && !it.tags.includes(filter.tag)) return false;
      if (filter.group) {
        const g = membership ? membership.get(id) ?? null : groupOf(it, groups);
        if (g !== filter.group) return false;
      }
      if (q && !it.title.toLowerCase().includes(q) && !it.tags.some((t) => t.includes(q))) return false;
      return true;
    })
    .sort((a, b) => b[1].createdAt - a[1].createdAt);
}

/** Where a new card goes: inside a target group if given, else at the view centre, nudged off other cards. */
export function placeNewCard(
  at: { x: number; y: number }, w: number,
  items: Map<string, Item>, group?: Group,
): { x: number; y: number } {
  const h = Math.round(w * 0.75);
  let x = at.x - w / 2;
  let y = at.y - h / 2;
  if (group) {
    x = group.x + 24;
    y = group.y + 56;
  }
  const taken = (px: number, py: number) =>
    [...items.values()].some((it) => !it.trashedAt && Math.abs(it.x - px) < w * 0.6 && Math.abs(it.y - py) < h * 0.6);
  for (let i = 0; i < 60 && taken(x, y); i++) {
    if (group) {
      x += w + 16;
      if (x + w > group.x + group.w - 16) {
        x = group.x + 24;
        y += h + 40;
      }
    } else {
      x += 28;
      y += 28;
    }
  }
  return { x: Math.round(x), y: Math.round(y) };
}

export function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(at: number, now = Date.now()): string {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
