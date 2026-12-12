import { describe, expect, it } from 'vitest';
import {
  cardState, checkUpload, feedItems, groupOf, parseTags, planFile, planRestore,
  placeNewCard, tagsInTitle, takeSnapshot, trashSplit,
} from './logic';
import type { Limits } from './store';
import type { Group, Item } from './types';

const limits: Limits = {
  maxFileBytes: 32 * 1024 * 1024,
  capBytes: 950e6,
  storeTypes: ['video/mp4', 'video/webm', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'],
  label: 'test',
};

const item = (p: Partial<Item> = {}): Item => ({
  kind: 'video', title: 'Clip', tags: [], x: 0, y: 0, w: 200, by: 'u1', createdAt: 1, updatedAt: 1,
  assetId: 'a1', uploadState: 'ready', ...p,
});
const group = (p: Partial<Group> = {}): Group => ({
  name: 'Choreo', x: 0, y: 0, w: 1000, h: 800, color: 'yellow', by: 'u1', createdAt: 1, ...p,
});

describe('tags', () => {
  it('parses mixed separators and marks', () => {
    expect(parseTags('Spin, [backwards] #footwork spin')).toEqual(['spin', 'backwards', 'footwork']);
  });
  it('reads square-bracket tags from a title', () => {
    expect(tagsInTitle('Crossover [spin] left [Jam]')).toEqual(['spin', 'jam']);
  });
});

describe('groupOf', () => {
  it('files a card in the group that holds its centre', () => {
    const groups = new Map([['g1', group()], ['g2', group({ x: 2000 })]]);
    expect(groupOf(item({ x: 100, y: 100 }), groups)).toBe('g1');
    expect(groupOf(item({ x: 2100, y: 100 }), groups)).toBe('g2');
    expect(groupOf(item({ x: 5000, y: 100 }), groups)).toBeNull();
  });
  it('prefers the smallest group when groups nest', () => {
    const groups = new Map([['big', group()], ['small', group({ x: 50, y: 50, w: 400, h: 400 })]]);
    expect(groupOf(item({ x: 100, y: 100 }), groups)).toBe('small');
  });
  it('ignores trashed groups', () => {
    const groups = new Map([['g1', group({ trashedAt: 5 })]]);
    expect(groupOf(item({ x: 100, y: 100 }), groups)).toBeNull();
  });
});

describe('cardState precedence (D12)', () => {
  it('hides a missing or trashed item', () => {
    expect(cardState(undefined, false)).toBe('hidden');
    expect(cardState(item({ trashedAt: 3 }), false)).toBe('hidden');
  });
  it('shows upload failed when the file is missing', () => {
    expect(cardState(item(), true)).toBe('failed');
    expect(cardState(item({ assetId: undefined }), false)).toBe('failed');
  });
  it('shows a ready card otherwise', () => {
    expect(cardState(item(), false)).toBe('ready');
    expect(cardState(item({ uploadState: 'uploading' }), false)).toBe('uploading');
  });
});

describe('checkUpload (storage cap)', () => {
  it('refuses past the cap and writes nothing', () => {
    const r = checkUpload({ bytes: 949e6, maxBytes: 1 << 30 }, 2e6, limits);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('storage_full');
  });
  it('refuses a file over the per-file limit', () => {
    const r = checkUpload({ bytes: 0, maxBytes: 1 << 30 }, 40e6, limits);
    expect(r.ok === false && r.code).toBe('too_large');
  });
  it('accepts under both limits', () => {
    expect(checkUpload({ bytes: 100e6, maxBytes: 1 << 30 }, 10e6, limits).ok).toBe(true);
  });
});

describe('planFile', () => {
  it('re-encodes every video, mov included', () => {
    expect(planFile({ name: 'a.mov', type: 'video/quicktime', size: 1 }, limits)).toEqual({ kind: 'video', action: 'transcode' });
    expect(planFile({ name: 'a.mp4', type: '', size: 1 }, limits)).toEqual({ kind: 'video', action: 'transcode' });
  });
  it('converts heic and large photos, stores small jpegs', () => {
    expect(planFile({ name: 'a.heic', type: 'image/heic', size: 1 }, limits)).toEqual({ kind: 'image', action: 'convert' });
    expect(planFile({ name: 'a.jpg', type: 'image/jpeg', size: 9e6 }, limits)).toEqual({ kind: 'image', action: 'convert' });
    expect(planFile({ name: 'a.jpg', type: 'image/jpeg', size: 1e6 }, limits)).toEqual({ kind: 'image', action: 'store' });
  });
  it('rejects other files', () => {
    expect(planFile({ name: 'a.pdf', type: 'application/pdf', size: 1 }, limits).kind).toBe('reject');
  });
});

describe('snapshots (D9)', () => {
  it('round-trips layout and sends newer items to Trash', () => {
    const items = new Map([['i1', item({ x: 10, title: 'Old' })]]);
    const groups = new Map([['g1', group()]]);
    const snap = takeSnapshot('Mon', 'u1', 100, items, groups);
    items.set('i1', item({ x: 500, title: 'New', tags: ['spin'] }));
    items.set('i2', item({ title: 'Added later' }));
    groups.set('g2', group({ name: 'Later' }));
    const plan = planRestore(snap, items, groups, 200);
    expect(plan.itemPatches).toContainEqual(['i1', { x: 10, y: 0, w: 200, title: 'Old', tags: [] }]);
    expect(plan.itemPatches).toContainEqual(['i2', { trashedAt: 200 }]);
    expect(plan.groupTrash).toEqual(['g2']);
    expect(plan.groupSets.map(([id]) => id)).toEqual(['g1']);
  });
});

describe('trash and feed', () => {
  it('splits trash at 30 days', () => {
    const now = 100 * 864e5;
    const items = new Map([['a', item({ trashedAt: now - 5 * 864e5 })], ['b', item({ trashedAt: now - 31 * 864e5 })], ['c', item()]]);
    expect(trashSplit(items, now)).toEqual({ inTrash: ['a'], expired: ['b'] });
  });
  it('filters the feed by tag and by group (A8, A9)', () => {
    const groups = new Map([['choreo', group()]]);
    const items = new Map([
      ['in', item({ x: 10, y: 10, tags: ['spin'], createdAt: 2 })],
      ['out', item({ x: 5000, tags: ['spin'], createdAt: 3 })],
      ['gone', item({ x: 10, trashedAt: 9 })],
    ]);
    expect(feedItems(items, groups, { group: 'choreo' }).map(([id]) => id)).toEqual(['in']);
    expect(feedItems(items, groups, { tag: 'spin' }).map(([id]) => id)).toEqual(['out', 'in']);
  });
  it('places a new card inside the chosen group without overlap', () => {
    const g = group({ x: 1000, y: 0 });
    const items = new Map([['a', item({ x: 1024, y: 56 })]]);
    const p = placeNewCard({ x: 0, y: 0 }, 200, items, g);
    expect(p.x).toBeGreaterThan(1024 + 100);
    expect(p.y).toBe(56);
  });
});
