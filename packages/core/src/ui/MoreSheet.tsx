import { useEffect, useState, type RefObject } from 'react';
import { mb, planRestore, takeSnapshot, timeAgo, trashSplit } from '../logic';
import { newId, type Store, type Usage } from '../store';
import type { Activity, Person } from '../types';
import type { Data } from './App';
import type { BoardHandle } from './board';

type Props = {
  store: Store;
  me: Person;
  data: Data;
  variant: string;
  feedbackUrl?: string;
  nameOf: (id: string) => string;
  board: RefObject<BoardHandle | null>;
  onClose: () => void;
  log: (verb: Activity['verb'], label: string, target?: string) => void;
  toast: (m: string) => void;
};

/** Storage meter, snapshots, Trash and the activity trail (PRD D9, Q4). */
export function MoreSheet({ store, me, data, variant, feedbackUrl, nameOf, board, onClose, log, toast }: Props) {
  const [tab, setTab] = useState<'activity' | 'snapshots' | 'trash'>('activity');
  const [usage, setUsage] = useState<Usage | null>(null);
  const [snapName, setSnapName] = useState('');
  // The artifact sandbox refuses window.confirm, so risky actions ask inside the sheet.
  const [ask, setAsk] = useState<{ text: string; yes: string; run: () => Promise<void> } | null>(null);
  useEffect(() => {
    store.usage().then(setUsage).catch(() => setUsage(null));
  }, [store]);

  const { inTrash, expired } = trashSplit(data.items, Date.now());
  const trashIds = [...inTrash, ...expired];
  const activity = [...data.activity.values()].sort((a, b) => b.at - a.at).slice(0, 100);
  const snaps = [...data.snapshots].sort((a, b) => b[1].at - a[1].at);

  const snapshot = async () => {
    const name = snapName.trim() || new Date().toLocaleString();
    const s = takeSnapshot(name, me.id, Date.now(), data.items, data.groups, board.current?.exportState?.());
    await store.set('snapshots', newId(), s);
    log('snapshot', name);
    setSnapName('');
    toast(`Saved snapshot “${name}”`);
  };

  const restore = (id: string) => {
    const s = data.snapshots.get(id);
    if (s) setAsk({ text: `Restore “${s.name}”? Clips added since then go to Trash.`, yes: 'Restore', run: () => doRestore(id) });
  };

  const doRestore = async (id: string) => {
    const s = data.snapshots.get(id);
    if (!s) return;
    const plan = planRestore(s, data.items, data.groups, Date.now());
    for (const [iid, patch] of plan.itemPatches) await store.update('items', iid, patch);
    for (const [gid, g] of plan.groupSets) await store.set('groups', gid, g);
    for (const gid of plan.groupTrash) await store.update('groups', gid, { trashedAt: Date.now() });
    if (s.board !== undefined) await board.current?.importState?.(s.board);
    log('restored-snapshot', s.name);
    toast(`Restored “${s.name}”`);
    onClose();
  };

  const emptyTrash = (ids: string[]) => {
    if (ids.length) setAsk({ text: `Delete ${ids.length} clip(s) for good? This can’t be undone.`, yes: 'Delete for good', run: () => doEmpty(ids) });
  };

  const doEmpty = async (ids: string[]) => {
    for (const id of ids) {
      const it = data.items.get(id);
      if (!it) continue;
      // Remove notes and comments with the clip, then the bytes, then the item.
      for (const [nid, n] of data.notes) if (n.itemId === id) await store.remove('notes', nid);
      for (const [cid, c] of data.comments) if (c.itemId === id) await store.remove('comments', cid);
      for (const f of [it.assetId, it.thumbId]) if (f) await store.deleteFile(f).catch(() => undefined);
      await store.remove('items', id);
    }
    log('emptied-trash', `${ids.length} clip(s)`);
  };

  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-label="History">
        <div className="grab" />
        <h2>Crew Board</h2>
        <p className="hint">Signed in as {me.name || nameOf(me.id)} · {variant}</p>
        {usage && (
          <div style={{ margin: '8px 0 4px' }}>
            <div className="meter"><div style={{ width: `${Math.min(100, (usage.bytes / store.limits.capBytes) * 100)}%` }} /></div>
            <p className="hint">{store.limits.label}: {mb(usage.bytes)} of {mb(store.limits.capBytes)} used</p>
          </div>
        )}
        {feedbackUrl && <p className="hint"><a href={feedbackUrl} target="_blank" rel="noreferrer noopener">Send feedback on this prototype</a></p>}
        {ask && (
          <div className="confirm" role="alertdialog">
            <p>{ask.text}</p>
            <div className="row">
              <button className="btn" onClick={() => setAsk(null)}>Cancel</button>
              <button className="btn primary" onClick={() => { const a = ask; setAsk(null); void a.run(); }}>{ask.yes}</button>
            </div>
          </div>
        )}
        <div className="tabs">
          <button aria-pressed={tab === 'activity'} onClick={() => setTab('activity')}>Activity</button>
          <button aria-pressed={tab === 'snapshots'} onClick={() => setTab('snapshots')}>Snapshots</button>
          <button aria-pressed={tab === 'trash'} onClick={() => setTab('trash')}>Trash {trashIds.length || ''}</button>
        </div>
        {tab === 'activity' && (
          <div>
            {activity.length === 0 && <p className="hint">Nothing has happened yet.</p>}
            {activity.map((a, i) => (
              <div key={i} className="list-row">
                <div className="grow"><b>{nameOf(a.by)}</b> {a.verb.replace('-', ' ')} {a.label}</div>
                <span className="hint">{timeAgo(a.at)}</span>
              </div>
            ))}
          </div>
        )}
        {tab === 'snapshots' && (
          <div>
            <div className="row" style={{ margin: '8px 0' }}>
              <input type="text" value={snapName} onChange={(e) => setSnapName(e.target.value)} placeholder="Name, e.g. Before Saturday" style={{ flex: 1 }} aria-label="Snapshot name" />
              <button className="btn primary" onClick={snapshot}>Save</button>
            </div>
            {snaps.map(([id, s]) => (
              <div key={id} className="list-row">
                <div className="grow"><b>{s.name}</b><div className="hint">{nameOf(s.by)} · {timeAgo(s.at)} · {Object.keys(s.items).length} clips</div></div>
                <button className="btn" onClick={() => restore(id)}>Restore</button>
              </div>
            ))}
          </div>
        )}
        {tab === 'trash' && (
          <div>
            <p className="hint">Clips stay here for 30 days with their notes and comments.</p>
            {trashIds.map((id) => {
              const it = data.items.get(id)!;
              return (
                <div key={id} className="list-row">
                  <div className="grow"><b>{it.title}</b><div className="hint">trashed {timeAgo(it.trashedAt!)}</div></div>
                  <button className="btn" onClick={async () => {
                    await store.update('items', id, { trashedAt: 0 });
                    log('restored', it.title, id);
                  }}>Restore</button>
                </div>
              );
            })}
            {expired.length > 0 && <button className="btn block" onClick={() => emptyTrash(expired)}>Delete {expired.length} older than 30 days</button>}
            {trashIds.length > 0 && <button className="btn block" onClick={() => emptyTrash(trashIds)}>Empty Trash now</button>}
          </div>
        )}
      </div>
    </div>
  );
}
