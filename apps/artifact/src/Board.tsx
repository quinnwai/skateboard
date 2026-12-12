import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  cardHeight, cardState, groupOf, newId, placeNewCard,
  type BoardHandle, type BoardProps, type Group, type GroupColor, type Item,
} from '@crew/core';
import './board.css';

type Cam = { x: number; y: number; z: number };
type Pt = { x: number; y: number };

/** How long a finger rests on a card before it lifts (ms). */
const HOLD_MS = 380;
/** Movement that turns a touch into a pan instead of a press (px). */
const SLOP = 8;
const MIN_Z = 0.15;
const MAX_Z = 3;
const COLORS: GroupColor[] = ['yellow', 'pink', 'blue', 'green', 'purple', 'gray'];
const STARTERS = ['Moves', 'Choreo ideas', 'Inspiration (other skaters)', 'Practice clips'];

type Gesture =
  | { kind: 'none' }
  | { kind: 'press'; id: string; start: Pt; timer: number; pointer: number; mouse: boolean }
  | { kind: 'pan'; last: Pt }
  | { kind: 'drag'; id: string; last: Pt; moved: boolean; groupBefore: string | null }
  | { kind: 'label'; id: string; start: Pt; moved: boolean; mouse: boolean; inside: string[] }
  | { kind: 'resize'; id: string; last: Pt }
  | { kind: 'pinch'; dist: number; mid: Pt };

/**
 * Prototype A's board. Phone rules (see docs/plans/crew-board/AB-DESIGN.md):
 * one finger pans, two fingers zoom, tap opens, press-and-hold lifts a card,
 * groups only move from their menu.
 */
export const Board = forwardRef<BoardHandle, BoardProps>(function Board(
  { store, me, items, groups, visible, onOpen, onLayout, onAddToGroup, log }, ref,
) {
  const root = useRef<HTMLDivElement>(null);
  const [cam, setCam] = useState<Cam>(() => {
    const saved = sessionStorage.getItem('crew-cam');
    return saved ? JSON.parse(saved) : { x: -40, y: -80, z: 0.6 };
  });
  const camRef = useRef(cam);
  camRef.current = cam;
  const pointers = useRef(new Map<number, Pt>());
  const g = useRef<Gesture>({ kind: 'none' });
  const [over, setOver] = useState<Record<string, Partial<Item & Group>>>({});
  const overRef = useRef(over);
  overRef.current = over;
  const [lifted, setLifted] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ type: 'group' | 'card'; id: string } | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const edge = useRef<{ v: Pt; raf: number } | null>(null);

  useEffect(() => {
    sessionStorage.setItem('crew-cam', JSON.stringify(cam));
  }, [cam]);

  const liveGroups = useMemo(() => {
    const m = new Map<string, Group>();
    for (const [id, gr] of groups) if (!gr.trashedAt) m.set(id, { ...gr, ...(over[id] as Partial<Group>) });
    return m;
  }, [groups, over]);
  const liveItems = useMemo(() => {
    const m = new Map<string, Item>();
    for (const [id, it] of items) if (!it.trashedAt) m.set(id, { ...it, ...(over[id] as Partial<Item>) });
    return m;
  }, [items, over]);

  // Tell the app which group each clip is in (feed filters, PRD D7/D8).
  useEffect(() => {
    const membership = new Map<string, string | null>();
    for (const [id, it] of items) if (!it.trashedAt) membership.set(id, groupOf(it, groups));
    onLayout({
      groups: [...groups].filter(([, x]) => !x.trashedAt).sort((a, b) => a[1].createdAt - b[1].createdAt).map(([id, x]) => ({ id, name: x.name })),
      membership,
    });
  }, [items, groups, onLayout]);

  const toWorld = useCallback((p: Pt): Pt => {
    const c = camRef.current;
    const r = root.current!.getBoundingClientRect();
    return { x: (p.x - r.left) / c.z + c.x, y: (p.y - r.top) / c.z + c.y };
  }, []);

  const viewCentre = useCallback((): Pt => {
    const r = root.current?.getBoundingClientRect();
    const c = camRef.current;
    if (!r || r.width === 0) return { x: c.x + 400, y: c.y + 300 };
    return { x: c.x + r.width / 2 / c.z, y: c.y + r.height / 2 / c.z };
  }, []);

  const zoomAt = (p: Pt, factor: number) => {
    setCam((c) => {
      const r = root.current!.getBoundingClientRect();
      const z = Math.min(MAX_Z, Math.max(MIN_Z, c.z * factor));
      const wx = (p.x - r.left) / c.z + c.x;
      const wy = (p.y - r.top) / c.z + c.y;
      return { z, x: wx - (p.x - r.left) / z, y: wy - (p.y - r.top) / z };
    });
  };

  const fit = useCallback(() => {
    const r = root.current?.getBoundingClientRect();
    if (!r) return;
    const boxes = [
      ...[...liveItems.values()].map((it) => ({ x: it.x, y: it.y, w: it.w, h: cardHeight(it) })),
      ...[...liveGroups.values()].map((gr) => ({ x: gr.x, y: gr.y - 40, w: gr.w, h: gr.h + 40 })),
    ];
    if (!boxes.length) return setCam({ x: -40, y: -80, z: 0.6 });
    const x0 = Math.min(...boxes.map((b) => b.x)) - 40;
    const y0 = Math.min(...boxes.map((b) => b.y)) - 40;
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + 40;
    const y1 = Math.max(...boxes.map((b) => b.y + b.h)) + 40;
    const z = Math.min(MAX_Z, Math.max(MIN_Z, Math.min(r.width / (x1 - x0), r.height / (y1 - y0))));
    setCam({ z, x: x0 - (r.width / z - (x1 - x0)) / 2, y: y0 - (r.height / z - (y1 - y0)) / 2 });
  }, [liveItems, liveGroups]);

  useImperativeHandle(ref, () => ({
    placeNew: (w, groupId) => placeNewCard(viewCentre(), w, liveItems, groupId ? liveGroups.get(groupId) : undefined),
    reveal: (id) => {
      const it = liveItems.get(id);
      const r = root.current?.getBoundingClientRect();
      if (!it || !r) return;
      const z = Math.max(camRef.current.z, 0.9);
      setCam({ z, x: it.x + it.w / 2 - r.width / 2 / z, y: it.y + cardHeight(it) / 2 - r.height / 2 / z });
    },
  }), [viewCentre, liveItems, liveGroups]);

  // Auto-scroll when a lifted card nears the screen edge, so a phone can carry a card across the board.
  const runEdge = () => {
    const e = edge.current;
    if (!e) return;
    if (e.v.x || e.v.y) {
      setCam((c) => ({ ...c, x: c.x + e.v.x / c.z, y: c.y + e.v.y / c.z }));
      const gg = g.current;
      if (gg.kind === 'drag') {
        const o = overRef.current[gg.id] ?? {};
        const base = liveItems.get(gg.id);
        if (base) {
          const nx = (o.x ?? base.x) + e.v.x / camRef.current.z;
          const ny = (o.y ?? base.y) + e.v.y / camRef.current.z;
          setOver((m) => ({ ...m, [gg.id]: { ...m[gg.id], x: nx, y: ny } }));
        }
      }
    }
    e.raf = requestAnimationFrame(runEdge);
  };
  const stopEdge = () => {
    if (edge.current) cancelAnimationFrame(edge.current.raf);
    edge.current = null;
  };

  const target = (el: EventTarget | null) => {
    const t = el as HTMLElement | null;
    const card = t?.closest<HTMLElement>('[data-card]');
    if (card) return { type: 'card' as const, id: card.dataset.card! };
    const handle = t?.closest<HTMLElement>('[data-resize]');
    if (handle) return { type: 'resize' as const, id: handle.dataset.resize! };
    const label = t?.closest<HTMLElement>('[data-label]');
    if (label) return { type: 'label' as const, id: label.dataset.label! };
    return { type: 'space' as const, id: '' };
  };

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.board-ui')) return;
    root.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const cur = g.current;
    if (pointers.current.size === 2) {
      if (cur.kind === 'press') clearTimeout(cur.timer);
      if (cur.kind === 'drag') return; // keep dragging with the first finger
      const [a, b] = [...pointers.current.values()];
      g.current = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      return;
    }
    if (pointers.current.size > 2) return;
    const p = { x: e.clientX, y: e.clientY };
    const t = target(e.target);
    const mouse = e.pointerType === 'mouse';
    if (t.type === 'card') {
      const timer = mouse ? 0 : window.setTimeout(() => lift(t.id, p), HOLD_MS);
      g.current = { kind: 'press', id: t.id, start: p, timer, pointer: e.pointerId, mouse };
    } else if (t.type === 'label') {
      const inside = [...liveItems].filter(([, it]) => groupOf(it, liveGroups) === t.id).map(([id]) => id);
      g.current = { kind: 'label', id: t.id, start: p, moved: false, mouse, inside };
    } else if (t.type === 'resize') {
      g.current = { kind: 'resize', id: t.id, last: p };
    } else {
      g.current = { kind: 'pan', last: p };
    }
  };

  const lift = (id: string, p: Pt) => {
    const it = liveItems.get(id);
    if (!it) return;
    navigator.vibrate?.(12);
    setLifted(id);
    g.current = { kind: 'drag', id, last: p, moved: false, groupBefore: groupOf(it, liveGroups) };
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, p);
    const cur = g.current;
    const z = camRef.current.z;
    switch (cur.kind) {
      case 'pinch': {
        if (pointers.current.size < 2) return;
        const [a, b] = [...pointers.current.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        setCam((c) => ({ ...c, x: c.x - (mid.x - cur.mid.x) / c.z, y: c.y - (mid.y - cur.mid.y) / c.z }));
        zoomAt(mid, dist / cur.dist);
        g.current = { kind: 'pinch', dist, mid };
        return;
      }
      case 'press': {
        const d = Math.hypot(p.x - cur.start.x, p.y - cur.start.y);
        if (d <= SLOP) return;
        clearTimeout(cur.timer);
        if (cur.mouse) {
          // A mouse drags a card at once, as on any desktop whiteboard.
          lift(cur.id, cur.start);
          onMove(e);
        } else {
          g.current = { kind: 'pan', last: cur.start };
          onMove(e);
        }
        return;
      }
      case 'pan': {
        if (pointers.current.size > 1) return;
        setCam((c) => ({ ...c, x: c.x - (p.x - cur.last.x) / c.z, y: c.y - (p.y - cur.last.y) / c.z }));
        g.current = { kind: 'pan', last: p };
        return;
      }
      case 'drag': {
        if (e.pointerId !== [...pointers.current.keys()][0]) return;
        const it = liveItems.get(cur.id);
        if (!it) return;
        setOver((m) => ({ ...m, [cur.id]: { ...m[cur.id], x: it.x + (p.x - cur.last.x) / z, y: it.y + (p.y - cur.last.y) / z } }));
        g.current = { ...cur, last: p, moved: true };
        const r = root.current!.getBoundingClientRect();
        const band = 48;
        const v = {
          x: p.x < r.left + band ? -10 : p.x > r.right - band ? 10 : 0,
          y: p.y < r.top + band ? -10 : p.y > r.bottom - band ? 10 : 0,
        };
        if (!edge.current) {
          edge.current = { v, raf: 0 };
          edge.current.raf = requestAnimationFrame(runEdge);
        } else edge.current.v = v;
        return;
      }
      case 'label': {
        const d = Math.hypot(p.x - cur.start.x, p.y - cur.start.y);
        if (!cur.moved && d <= SLOP) return;
        // A group moves only in Move mode, or with a mouse. A finger on a label otherwise pans.
        if (moving !== cur.id && !cur.mouse) {
          g.current = { kind: 'pan', last: cur.start };
          onMove(e);
          return;
        }
        // Offsets from where the finger went down, applied to the stored positions.
        const gr = groups.get(cur.id)!;
        const dx = (p.x - cur.start.x) / z;
        const dy = (p.y - cur.start.y) / z;
        setOver((m) => {
          const next = { ...m, [cur.id]: { ...m[cur.id], x: gr.x + dx, y: gr.y + dy } };
          for (const iid of cur.inside) {
            const it = items.get(iid);
            if (it) next[iid] = { ...m[iid], x: it.x + dx, y: it.y + dy };
          }
          return next;
        });
        g.current = { ...cur, moved: true };
        return;
      }
      case 'resize': {
        const gr = liveGroups.get(cur.id)!;
        setOver((m) => ({ ...m, [cur.id]: { ...m[cur.id], w: Math.max(240, gr.w + (p.x - cur.last.x) / z), h: Math.max(200, gr.h + (p.y - cur.last.y) / z) } }));
        g.current = { ...cur, last: p };
        return;
      }
    }
  };

  const commit = async (ids: string[], kind: 'items' | 'groups') => {
    for (const id of ids) {
      const o = overRef.current[id];
      if (!o) continue;
      const patch = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v) : v]));
      if (kind === 'items') await store.update('items', id, { ...patch, updatedAt: Date.now() });
      else await store.update('groups', id, patch);
    }
    setOver((m) => {
      const n = { ...m };
      ids.forEach((id) => delete n[id]);
      return n;
    });
  };

  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const cur = g.current;
    if (pointers.current.size > 0) {
      if (cur.kind === 'pinch') {
        const [only] = [...pointers.current.values()];
        g.current = { kind: 'pan', last: only };
      }
      return;
    }
    stopEdge();
    g.current = { kind: 'none' };
    switch (cur.kind) {
      case 'press':
        clearTimeout(cur.timer);
        onOpen(cur.id);
        return;
      case 'drag': {
        setLifted(null);
        if (!cur.moved) {
          setMenu({ type: 'card', id: cur.id });
          return;
        }
        const it = liveItems.get(cur.id);
        const after = it ? groupOf(it, liveGroups) : null;
        void commit([cur.id], 'items');
        if (after !== cur.groupBefore && it) log('moved', `${it.title} → ${after ? liveGroups.get(after)?.name : 'open board'}`, cur.id);
        return;
      }
      case 'label':
        if (!cur.moved) setMenu({ type: 'group', id: cur.id });
        else void commit([cur.id], 'groups').then(() => commit(cur.inside, 'items'));
        return;
      case 'resize':
        void commit([cur.id], 'groups');
        return;
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) zoomAt({ x: e.clientX, y: e.clientY }, Math.exp(-e.deltaY * 0.01));
    else setCam((c) => ({ ...c, x: c.x + e.deltaX / c.z, y: c.y + e.deltaY / c.z }));
  };

  // Stop Safari's page pinch so two fingers zoom the board, not the page.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const stop = (ev: Event) => ev.preventDefault();
    el.addEventListener('gesturestart', stop);
    el.addEventListener('wheel', stop, { passive: false });
    return () => {
      el.removeEventListener('gesturestart', stop);
      el.removeEventListener('wheel', stop);
    };
  }, []);

  const addGroup = async (name = 'New group', at?: Pt, color: GroupColor = 'yellow', size = { w: 600, h: 440 }) => {
    const c = at ?? viewCentre();
    const id = newId();
    await store.set('groups', id, { name, x: Math.round(c.x - size.w / 2), y: Math.round(c.y - size.h / 2), ...size, color, by: me.id, createdAt: Date.now() });
    log('grouped', name, id);
    return id;
  };

  const addStarters = async () => {
    // Loose and staggered, taller than wide so it suits a phone held upright.
    const offsets = [{ x: 0, y: 0 }, { x: 560, y: 160 }, { x: 40, y: 520 }, { x: 600, y: 700 }];
    for (let i = 0; i < STARTERS.length; i++) {
      await addGroup(STARTERS[i], { x: offsets[i].x + 260, y: offsets[i].y + 220 }, COLORS[i], { w: 520, h: 440 });
    }
    setTimeout(fit, 100);
  };

  const empty = liveItems.size === 0 && liveGroups.size === 0;
  const world = `translate(${-cam.x * cam.z}px, ${-cam.y * cam.z}px) scale(${cam.z})`;
  const menuGroup = menu?.type === 'group' ? liveGroups.get(menu.id) : undefined;
  const menuItem = menu?.type === 'card' ? liveItems.get(menu.id) : undefined;

  return (
    <div
      ref={root}
      className={`board${visible ? '' : ' hide'}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onWheel={onWheel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="world" style={{ transform: world }}>
        {[...liveGroups].map(([id, gr]) => (
          <div key={id} className={`group g-${gr.color}${moving === id ? ' moving' : ''}`} style={{ left: gr.x, top: gr.y, width: gr.w, height: gr.h }}>
            <button className="group-label" data-label={id} style={{ fontSize: Math.max(18, 16 / cam.z) }}>
              {gr.name}
              {moving === id && <span className="hint-inline"> · drag to move</span>}
            </button>
            {moving === id && <div className="resize" data-resize={id} />}
          </div>
        ))}
        {[...liveItems].map(([id, it]) => {
          const state = cardState(it, false);
          const thumb = it.thumbId ? store.fileUrl(it.thumbId) : it.kind === 'image' && it.assetId ? store.fileUrl(it.assetId) : '';
          return (
            <div key={id} data-card={id} className={`card${lifted === id ? ' lifted' : ''}`} style={{ left: it.x, top: it.y, width: it.w }}>
              <div className="card-media" style={{ height: cardHeight(it) - 44 }}>
                {thumb && <img src={thumb} alt="" draggable={false} />}
                {it.kind === 'video' && <span className="play">▶</span>}
                {state === 'failed' && <span className="failed">Upload failed</span>}
              </div>
              <div className="card-title">{it.title}</div>
            </div>
          );
        })}
      </div>

      {empty && (
        <div className="board-ui starter">
          <h3>Start the crew board</h3>
          <p className="hint">Groups are loose areas you can draw anywhere. Clips inside a group show up under its filter in the feed.</p>
          <button className="btn primary block" onClick={addStarters}>Add suggested groups</button>
          <p className="hint" style={{ textAlign: 'center' }}>Moves · Choreo ideas · Inspiration · Practice clips</p>
          <button className="btn block" onClick={() => onAddToGroup('')}>Just add a clip</button>
        </div>
      )}

      <div className="board-ui tools">
        {moving ? (
          <button className="btn primary" onClick={() => setMoving(null)}>Done moving</button>
        ) : (
          <>
            <button className="btn" onClick={() => void addGroup().then((id) => setMenu({ type: 'group', id }))}>＋ Group</button>
            <button className="btn" onClick={fit} aria-label="Fit board to screen">⤢</button>
          </>
        )}
      </div>

      {menuGroup && menu && (
        <GroupMenu
          group={menuGroup}
          onClose={() => setMenu(null)}
          onRename={(name) => store.update('groups', menu.id, { name }).then(() => log('renamed', `group ${menuGroup.name} → ${name}`, menu.id))}
          onColor={(color) => store.update('groups', menu.id, { color })}
          onAdd={() => {
            setMenu(null);
            onAddToGroup(menu.id);
          }}
          onMove={() => {
            setMoving(menu.id);
            setMenu(null);
          }}
          onDelete={() => {
            void store.update('groups', menu.id, { trashedAt: Date.now() });
            log('trashed', `group ${menuGroup.name}`, menu.id);
            setMenu(null);
          }}
        />
      )}
      {menuItem && menu && (
        <CardMenu
          item={menuItem}
          groups={[...liveGroups]}
          current={groupOf(menuItem, liveGroups)}
          onClose={() => setMenu(null)}
          onOpen={() => {
            setMenu(null);
            onOpen(menu.id);
          }}
          onMoveTo={(gid) => {
            const others = new Map(liveItems);
            others.delete(menu.id);
            const pos = placeNewCard(viewCentre(), menuItem.w, others, liveGroups.get(gid));
            void store.update('items', menu.id, { ...pos, updatedAt: Date.now() });
            log('moved', `${menuItem.title} → ${liveGroups.get(gid)?.name}`, menu.id);
            setMenu(null);
          }}
          onTrash={() => {
            void store.update('items', menu.id, { trashedAt: Date.now() });
            log('trashed', menuItem.title, menu.id);
            setMenu(null);
          }}
        />
      )}
    </div>
  );
});

function GroupMenu({ group, onClose, onRename, onColor, onAdd, onMove, onDelete }: {
  group: Group; onClose: () => void; onRename: (n: string) => void; onColor: (c: GroupColor) => void;
  onAdd: () => void; onMove: () => void; onDelete: () => void;
}) {
  const [name, setName] = useState(group.name);
  return (
    <div className="scrim board-ui" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-label={`Group ${group.name}`}>
        <div className="grab" />
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onRename(name.trim()); onClose(); }}>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} aria-label="Group name" style={{ flex: 1 }} />
          <button className="btn primary" type="submit">Save</button>
        </form>
        <div className="row" style={{ margin: '14px 0' }}>
          {COLORS.map((c) => (
            <button key={c} className={`swatch g-${c}`} aria-label={c} aria-pressed={group.color === c} onClick={() => onColor(c)} />
          ))}
        </div>
        <button className="btn block" onClick={onAdd}>＋ Add a clip here</button>
        <button className="btn block" onClick={onMove}>Move or resize this group</button>
        <button className="btn block" onClick={onDelete}>Remove group (clips stay)</button>
      </div>
    </div>
  );
}

function CardMenu({ item, groups, current, onClose, onOpen, onMoveTo, onTrash }: {
  item: Item; groups: Array<[string, Group]>; current: string | null; onClose: () => void;
  onOpen: () => void; onMoveTo: (gid: string) => void; onTrash: () => void;
}) {
  return (
    <div className="scrim board-ui" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-label={item.title}>
        <div className="grab" />
        <h2>{item.title}</h2>
        <button className="btn primary block" onClick={onOpen}>Open</button>
        {groups.length > 0 && <label>Move into</label>}
        <div className="chips" style={{ flexWrap: 'wrap', padding: 0 }}>
          {groups.map(([gid, gr]) => (
            <button key={gid} className="chip" aria-pressed={current === gid} onClick={() => onMoveTo(gid)}>▢ {gr.name}</button>
          ))}
        </div>
        <p className="hint">Or hold a card and drag it. Drag near the screen edge to travel across the board.</p>
        <button className="btn block" onClick={onTrash}>Move to Trash</button>
      </div>
    </div>
  );
}
