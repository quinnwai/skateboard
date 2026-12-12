import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { newId, type Store } from '../store';
import type { Activity, CollectionName, Collections, Comment, Docs, Group, Item, Note, Person, Snapshot } from '../types';
import type { BoardHandle, BoardProps, Layout } from './board';
import { Feed } from './Feed';
import { MoreSheet } from './MoreSheet';
import { Player } from './Player';
import { UploadSheet } from './UploadSheet';
import './ui.css';

export type Data = {
  items: Docs<Item>;
  groups: Docs<Group>;
  notes: Docs<Note>;
  comments: Docs<Comment>;
  activity: Docs<Activity>;
  snapshots: Docs<Snapshot>;
};

const EMPTY: Data = {
  items: new Map(), groups: new Map(), notes: new Map(), comments: new Map(), activity: new Map(), snapshots: new Map(),
};

function useCollections(store: Store) {
  const [data, setData] = useState<Data>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const names: CollectionName[] = ['items', 'groups', 'notes', 'comments', 'activity', 'snapshots'];
    const seen = new Set<string>();
    const timer = setTimeout(() => !seen.has('items') && setError('The board can’t be reached yet. Check your connection.'), 10000);
    const unsubs = names.map((c) =>
      store.watch(c, (docs) => {
        seen.add(c);
        if (c === 'items') {
          setLoaded(true);
          setError(null);
        }
        setData((d) => ({ ...d, [c]: docs }));
      }, (m) => setError(m)),
    );
    return () => {
      clearTimeout(timer);
      unsubs.forEach((u) => u());
    };
  }, [store]);
  return { data, loaded, error };
}

export function usePeople(store: Store, ids: string[]) {
  const [names, setNames] = useState<Record<string, string>>({});
  const key = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    if (!key) return;
    let live = true;
    store.names(key.split(',')).then((n) => live && setNames(n));
    return () => {
      live = false;
    };
  }, [store, key]);
  return (id: string) => names[id] || 'Someone';
}

export type CrewAppProps = {
  store: Store;
  Board: ComponentType<BoardProps & { ref?: Ref<BoardHandle> }>;
  /** Shown in the More sheet so testers know which prototype they are in. */
  variant: string;
  feedbackUrl?: string;
};

const isPhone = () => window.matchMedia('(max-width: 767px)').matches;

export function CrewApp({ store, Board, variant, feedbackUrl }: CrewAppProps) {
  const { data, loaded, error } = useCollections(store);
  const [me, setMe] = useState<Person | null>(null);
  const [view, setView] = useState<'feed' | 'board'>(() => (isPhone() ? 'feed' : 'board'));
  const [filter, setFilter] = useState<{ tag?: string; group?: string; query?: string }>({});
  const [open, setOpen] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ groupId?: string } | null>(null);
  const [more, setMore] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [layout, setLayout] = useState<Layout>({ groups: [], membership: new Map() });
  const board = useRef<BoardHandle>(null);

  useEffect(() => {
    store.me().then(setMe);
  }, [store]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Back button closes the player first (A13), so the board keeps its place.
  useEffect(() => {
    const onPop = () => setOpen(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // History may be locked down inside the artifact frame, so fall back to plain state.
  const openItem = useCallback((id: string) => {
    try {
      history.pushState({ clip: id }, '');
    } catch {
      /* no history: Back button in the player still works */
    }
    setOpen(id);
  }, []);
  const closeItem = useCallback(() => {
    let usedHistory = false;
    try {
      if (history.state?.clip) {
        history.back();
        usedHistory = true;
      }
    } catch {
      /* ignore */
    }
    if (!usedHistory) setOpen(null);
  }, []);

  const log = useCallback(
    (verb: Activity['verb'], label: string, target?: string) => {
      if (!me) return;
      const a: Activity = { at: Date.now(), by: me.id, verb, label, ...(target ? { target } : {}) };
      void store.set('activity', `${Date.now().toString(36)}-${newId().slice(0, 4)}`, a);
      // Keep the log bounded: documents are capped on the artifact backend.
      if (data.activity.size > 400) {
        const old = [...data.activity].sort((x, y) => x[1].at - y[1].at).slice(0, 50);
        old.forEach(([id]) => void store.remove('activity', id));
      }
    },
    [store, me, data.activity],
  );

  const write = useMemo(
    () => ({
      set: <K extends CollectionName>(c: K, id: string, d: Collections[K]) => store.set(c, id, d).catch((e) => setToast(String(e.message ?? e))),
      update: <K extends CollectionName>(c: K, id: string, p: Partial<Collections[K]>) => store.update(c, id, p).catch((e) => setToast(String(e.message ?? e))),
    }),
    [store],
  );

  const peopleIds = useMemo(() => {
    const s = new Set<string>();
    for (const m of [data.items, data.comments, data.notes, data.activity, data.snapshots]) for (const v of m.values()) s.add((v as { by: string }).by);
    return [...s];
  }, [data]);
  const nameOf = usePeople(store, peopleIds);

  if (!me) return <div className="empty">Loading…</div>;
  const openIt = open ? data.items.get(open) : undefined;

  return (
    <div className="crew">
      <div className="crew-main">
        <Board
          ref={board}
          store={store}
          me={me}
          items={data.items}
          groups={data.groups}
          visible={view === 'board'}
          onOpen={openItem}
          onLayout={setLayout}
          onAddToGroup={(groupId) => setUpload({ groupId })}
          log={log}
        />
        {view === 'feed' && (
          <Feed
            store={store}
            items={data.items}
            groups={data.groups}
            layout={layout}
            notes={data.notes}
            comments={data.comments}
            filter={filter}
            setFilter={setFilter}
            nameOf={nameOf}
            onOpen={openItem}
            loaded={loaded}
            error={error}
          />
        )}
      </div>
      <nav className="bar">
        <div className="seg" role="group" aria-label="View">
          <button aria-pressed={view === 'feed'} onClick={() => setView('feed')}>Feed</button>
          <button aria-pressed={view === 'board'} onClick={() => setView('board')}>Board</button>
        </div>
        <div className="spacer" />
        <button className="icon-btn" aria-label="History, snapshots and trash" onClick={() => setMore(true)}>☰</button>
        <button className="fab" onClick={() => setUpload({ groupId: filter.group })}>
          <span>+</span>Add
        </button>
      </nav>
      {openIt && open && (
        <Player
          store={store}
          me={me}
          id={open}
          item={openIt}
          notes={data.notes}
          comments={data.comments}
          nameOf={nameOf}
          groupName={layout.groups.find((g) => g.id === layout.membership.get(open))?.name}
          onClose={closeItem}
          onShowOnBoard={() => {
            closeItem();
            setView('board');
            setTimeout(() => board.current?.reveal(open), 50);
          }}
          write={write}
          log={log}
        />
      )}
      {upload && (
        <UploadSheet
          store={store}
          me={me}
          groups={layout.groups}
          initialGroup={upload.groupId}
          place={(w, g) => board.current?.placeNew(w, g) ?? { x: 0, y: 0 }}
          onClose={() => setUpload(null)}
          onDone={(id, title) => {
            setUpload(null);
            setToast(`Added “${title}”`);
            log('added', title, id);
          }}
        />
      )}
      {more && (
        <MoreSheet
          store={store}
          me={me}
          data={data}
          variant={variant}
          feedbackUrl={feedbackUrl}
          nameOf={nameOf}
          board={board}
          onClose={() => setMore(false)}
          log={log}
          toast={setToast}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
