import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  CaptureUpdateAction, Excalidraw, convertToExcalidrawElements, newElementWith, reconcileElements,
} from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { placeNewCard, type BoardHandle, type BoardProps, type Group, type Item } from '@crew/core';
import type { SelfhostStore, SceneEl } from './selfhostStore';

/* Excalidraw's element and API types are deep; this board only needs a few fields. */
type El = SceneEl & {
  type: string; x: number; y: number; width: number; height: number; isDeleted: boolean;
  frameId: string | null; groupIds: readonly string[]; name?: string | null; text?: string; link?: string | null;
};
type Api = {
  getSceneElementsIncludingDeleted(): readonly El[];
  getAppState(): { scrollX: number; scrollY: number; zoom: { value: number }; width: number; height: number; selectedElementIds: Record<string, boolean> };
  updateScene(d: { elements?: readonly unknown[]; captureUpdate?: unknown }): void;
  addFiles(f: Array<{ id: string; dataURL: string; mimeType: string; created: number }>): void;
  scrollToContent(target?: unknown, opts?: { fitToContent?: boolean; animate?: boolean }): void;
};

const STARTERS = ['Moves', 'Choreo ideas', 'Inspiration (other skaters)', 'Practice clips'];
const clipId = (el: El) => (el.id.startsWith('clip-') ? el.id.slice(5) : el.id.startsWith('title-') ? el.id.slice(6) : null);
const bump = (el: El, patch: Partial<El>) => newElementWith(el as never, patch as never) as unknown as El;
const asEls = (x: unknown) => x as unknown as El[];

/**
 * Prototype B's board: stock Excalidraw. Clips are image elements with a title
 * under them, frames are the groups. The scene syncs through the Durable Object
 * with Excalidraw's own version rules.
 */
export const ExcalidrawBoard = forwardRef<BoardHandle, BoardProps>(function ExcalidrawBoard(
  { store, items, visible, onOpen, onLayout, onAddToGroup, log }, ref,
) {
  const s = store as SelfhostStore;
  const [api, setApi] = useState<Api | null>(null);
  const [synced, setSynced] = useState(false);
  const [selClip, setSelClip] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const known = useRef(new Map<string, number>());
  const files = useRef(new Set<string>());
  const alive = useRef(new Set<string>());
  const layoutKey = useRef('');
  const pending = useRef<number | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // Other people's scene changes, merged with Excalidraw's reconcile rules.
  useEffect(() => {
    if (!api) return;
    return s.watchScene((remote, initial) => {
      const local = api.getSceneElementsIncludingDeleted();
      const merged = asEls(reconcileElements(local as never, remote as never, api.getAppState() as never));
      for (const el of merged) known.current.set(el.id, el.version);
      api.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
      if (initial) setSynced(true);
    });
  }, [api, s]);

  // Every clip document gets an image and a title on the board; trashed clips are hidden.
  useEffect(() => {
    if (!api || !synced) return;
    const els = api.getSceneElementsIncludingDeleted();
    const byId = new Map(els.map((e) => [e.id, e]));
    const frames = els.filter((e) => e.type === 'frame' && !e.isDeleted);
    const next = new Map(byId);
    let changed = false;
    for (const [id, it] of items) {
      const img = byId.get('clip-' + id);
      const txt = byId.get('title-' + id);
      const fileId = it.thumbId ?? (it.kind === 'image' ? it.assetId : undefined);
      if (it.trashedAt) {
        for (const e of [img, txt]) if (e && !e.isDeleted) (next.set(e.id, bump(e, { isDeleted: true })), (changed = true));
        continue;
      }
      if (it.uploadState !== 'ready' || !fileId) continue;
      if (fileId && !files.current.has(fileId)) {
        files.current.add(fileId);
        s.dataUrl(fileId)
          .then((dataURL) => api.addFiles([{ id: fileId, dataURL, mimeType: dataURL.slice(5, dataURL.indexOf(';')), created: Date.now() }]))
          .catch(() => files.current.delete(fileId));
      }
      if (!img) {
        // Keep the clip's shape: portrait phone recordings get a narrower card.
        const ratio = it.width && it.height ? it.height / it.width : 9 / 16;
        const w = ratio > 1.2 ? Math.round(it.w * 0.6) : it.w;
        const h = Math.round(w * ratio);
        const cx = it.x + w / 2;
        const cy = it.y + h / 2;
        const frame = frames.find((f) => cx >= f.x && cx <= f.x + f.width && cy >= f.y && cy <= f.y + f.height);
        const made = asEls(convertToExcalidrawElements([
          { type: 'image', id: 'clip-' + id, x: it.x, y: it.y, width: w, height: h, fileId: fileId as never, link: `${location.origin}/#clip-${id}`, groupIds: ['g-' + id], frameId: frame?.id ?? null } as never,
          { type: 'text', id: 'title-' + id, x: it.x, y: it.y + h + 8, text: it.title, fontSize: 20, groupIds: ['g-' + id], frameId: frame?.id ?? null } as never,
        ], { regenerateIds: false }));
        for (const e of made) next.set(e.id, { ...e, status: 'saved' } as El);
        changed = true;
        continue;
      }
      if (img.isDeleted) {
        next.set(img.id, bump(img, { isDeleted: false }));
        if (txt) next.set(txt.id, bump(txt, { isDeleted: false }));
        changed = true;
      }
      if (txt && txt.text !== it.title) {
        next.set(txt.id, bump(txt, { text: it.title, originalText: it.title, width: Math.max(40, it.title.length * 11) } as Partial<El>));
        changed = true;
      }
    }
    if (changed) api.updateScene({ elements: [...next.values()], captureUpdate: CaptureUpdateAction.NEVER });
  }, [api, synced, items, s]);

  const flush = useCallback(() => {
    pending.current = null;
    if (!api) return;
    const out: SceneEl[] = [];
    for (const el of api.getSceneElementsIncludingDeleted()) {
      if (el.version > (known.current.get(el.id) ?? 0)) {
        known.current.set(el.id, el.version);
        out.push(el);
      }
    }
    s.sendScene(out);
  }, [api, s]);

  const onChange = useCallback(() => {
    if (!api || !synced) return;
    if (pending.current === null) pending.current = window.setTimeout(flush, 60);
    const els = api.getSceneElementsIncludingDeleted();

    // Deleting a clip on the board sends it to Trash (PRD Q4), never a hard delete.
    const nowAlive = new Set<string>();
    for (const el of els) if (el.id.startsWith('clip-') && !el.isDeleted) nowAlive.add(el.id.slice(5));
    for (const id of alive.current) {
      const it = itemsRef.current.get(id);
      if (!nowAlive.has(id) && it && !it.trashedAt) {
        void s.update('items', id, { trashedAt: Date.now() });
        log('trashed', it.title, id);
      }
    }
    alive.current = nowAlive;

    const sel = Object.keys(api.getAppState().selectedElementIds);
    const picked = new Set(sel.map((id) => els.find((e) => e.id === id)).filter(Boolean).map((e) => clipId(e as El)).filter(Boolean));
    setSelClip(picked.size === 1 ? [...picked][0] : null);

    const frames = els.filter((e) => e.type === 'frame' && !e.isDeleted);
    const membership = new Map<string, string | null>();
    for (const el of els) if (el.id.startsWith('clip-') && !el.isDeleted) membership.set(el.id.slice(5), el.frameId);
    const key = frames.map((f) => `${f.id}:${f.name}`).join('|') + '#' + [...membership].map(([a, b]) => `${a}:${b}`).join('|');
    if (key !== layoutKey.current) {
      layoutKey.current = key;
      onLayout({ groups: frames.map((f) => ({ id: f.id, name: f.name || 'Frame' })), membership });
    }
    setEmpty(els.every((e) => e.isDeleted) && itemsRef.current.size === 0);
  }, [api, synced, flush, onLayout, log, s]);

  useEffect(() => {
    if (synced) onChange();
  }, [synced, onChange]);

  const viewCentre = () => {
    const a = api?.getAppState();
    if (!a) return { x: 0, y: 0 };
    return { x: -a.scrollX + a.width / 2 / a.zoom.value, y: -a.scrollY + a.height / 2 / a.zoom.value };
  };

  useImperativeHandle(ref, () => ({
    placeNew: (w, groupId) => {
      const els = api?.getSceneElementsIncludingDeleted() ?? [];
      const f = groupId ? els.find((e) => e.id === groupId) : undefined;
      const positions = new Map<string, Item>();
      for (const el of els) if (el.id.startsWith('clip-') && !el.isDeleted) positions.set(el.id, { x: el.x, y: el.y, w: el.width } as Item);
      const group = f ? ({ x: f.x, y: f.y, w: f.width, h: f.height } as Group) : undefined;
      return placeNewCard(viewCentre(), w, positions, group);
    },
    reveal: (id) => {
      const el = api?.getSceneElementsIncludingDeleted().find((e) => e.id === 'clip-' + id);
      if (el) api!.scrollToContent(el, { fitToContent: false, animate: true });
    },
    exportState: () => api?.getSceneElementsIncludingDeleted().filter((e) => !e.isDeleted),
    importState: async (state) => {
      if (!api || !Array.isArray(state)) return;
      const snap = new Map((state as El[]).map((e) => [e.id, e]));
      const cur = api.getSceneElementsIncludingDeleted();
      const out: El[] = [];
      for (const e of cur) {
        const sEl = snap.get(e.id);
        if (sEl) out.push({ ...sEl, version: Math.max(e.version, sEl.version) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), isDeleted: false });
        else out.push(e.isDeleted ? e : bump(e, { isDeleted: true }));
        snap.delete(e.id);
      }
      out.push(...snap.values());
      api.updateScene({ elements: out, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    },
  }), [api]);

  const addStarters = () => {
    if (!api) return;
    const offsets = [{ x: 0, y: 0 }, { x: 560, y: 160 }, { x: 40, y: 520 }, { x: 600, y: 700 }];
    const frames = asEls(convertToExcalidrawElements(STARTERS.map((name, i) => ({ type: 'frame', children: [], name, x: offsets[i].x, y: offsets[i].y, width: 520, height: 440 })) as never, { regenerateIds: false }));
    api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...frames], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    setTimeout(() => api.scrollToContent(undefined, { fitToContent: true }), 50);
    log('grouped', 'suggested frames');
  };

  const selItem = selClip ? items.get(selClip) : undefined;

  return (
    <div className={`ex-board${visible ? '' : ' hide'}`}>
      <Excalidraw
        excalidrawAPI={(a) => setApi(a as unknown as Api)}
        onChange={onChange}
        onLinkOpen={(el, ev) => {
          const id = clipId(el as unknown as El);
          if (id) {
            ev.preventDefault();
            onOpen(id);
          }
        }}
        onPaste={(data) => {
          // Clips must go through + Add so they are converted and stored in R2.
          if (data.files && Object.keys(data.files).length) {
            onAddToGroup('');
            return false;
          }
          return true;
        }}
        UIOptions={{ tools: { image: false }, canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: true } }}
        initialData={{ appState: { viewBackgroundColor: '#f6f4ef', currentItemFontFamily: 5 } }}
      />
      {!synced && <div className="ex-overlay"><p>Connecting to the board…</p></div>}
      {synced && empty && (
        <div className="ex-overlay">
          <div className="starter">
            <h3>Start the crew board</h3>
            <p className="hint">Frames are Excalidraw’s groups. Clips inside a frame show up under its filter in the feed.</p>
            <button className="btn primary block" onClick={addStarters}>Add suggested frames</button>
            <button className="btn block" onClick={() => onAddToGroup('')}>Just add a clip</button>
          </div>
        </div>
      )}
      {selItem && selClip && (
        <button className="fab ex-open" onClick={() => onOpen(selClip)}>▶ Open “{selItem.title}”</button>
      )}
    </div>
  );
});
