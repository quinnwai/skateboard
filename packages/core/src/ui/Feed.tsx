import { useMemo } from 'react';
import { feedItems, formatTime, timeAgo } from '../logic';
import type { Store } from '../store';
import type { Comment, Docs, Group, Item, Note } from '../types';
import type { Layout } from './board';

type Props = {
  store: Store;
  items: Docs<Item>;
  groups: Docs<Group>;
  layout: Layout;
  notes: Docs<Note>;
  comments: Docs<Comment>;
  filter: { tag?: string; group?: string; query?: string };
  setFilter: (f: { tag?: string; group?: string; query?: string }) => void;
  nameOf: (id: string) => string;
  onOpen: (id: string) => void;
  loaded: boolean;
  error: string | null;
};

/** The phone's default view (PRD D8): newest first, filtered by tag or group. */
export function Feed({ store, items, groups, layout, notes, comments, filter, setFilter, nameOf, onOpen, loaded, error }: Props) {
  const rows = useMemo(() => feedItems(items, groups, filter, layout.membership), [items, groups, filter, layout.membership]);
  const tags = useMemo(() => {
    const count = new Map<string, number>();
    for (const it of items.values()) if (!it.trashedAt) for (const t of it.tags) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  }, [items]);
  const counts = useMemo(() => {
    const c = new Map<string, { n: number; c: number }>();
    const bump = (id: string, k: 'n' | 'c') => {
      const v = c.get(id) ?? { n: 0, c: 0 };
      v[k]++;
      c.set(id, v);
    };
    notes.forEach((n) => bump(n.itemId, 'n'));
    comments.forEach((m) => bump(m.itemId, 'c'));
    return c;
  }, [notes, comments]);
  const groupName = (id: string) => layout.groups.find((g) => g.id === layout.membership.get(id))?.name;

  return (
    <div className="feed">
      <input
        className="search"
        type="search"
        placeholder="Search titles and tags"
        value={filter.query ?? ''}
        onChange={(e) => setFilter({ ...filter, query: e.target.value })}
      />
      {(layout.groups.length > 0 || tags.length > 0) && (
        <div className="chips" role="toolbar" aria-label="Filters">
          <button className="chip" aria-pressed={!filter.tag && !filter.group} onClick={() => setFilter({ query: filter.query })}>All</button>
          {layout.groups.map((g) => (
            <button key={g.id} className="chip group" aria-pressed={filter.group === g.id} onClick={() => setFilter({ ...filter, group: filter.group === g.id ? undefined : g.id })}>
              ▢ {g.name}
            </button>
          ))}
          {tags.map((t) => (
            <button key={t} className="chip" aria-pressed={filter.tag === t} onClick={() => setFilter({ ...filter, tag: filter.tag === t ? undefined : t })}>
              [{t}]
            </button>
          ))}
        </div>
      )}
      {error && <p className="err" style={{ padding: '0 12px' }}>{error}</p>}
      {!loaded && !error && <p className="empty">Loading the board…</p>}
      {loaded && rows.length === 0 && (
        <p className="empty">{items.size === 0 ? 'Nothing here yet. Tap + Add to post the first clip.' : 'No clips match this filter.'}</p>
      )}
      <div className="feed-list">
        {rows.map(([id, it]) => {
          const thumb = it.thumbId ? store.fileUrl(it.thumbId) : it.kind === 'image' && it.assetId ? store.fileUrl(it.assetId) : '';
          const c = counts.get(id);
          const g = groupName(id);
          return (
            <button key={id} className="feed-card" onClick={() => onOpen(id)} data-item={id}>
              <div className="media">
                {thumb ? <img src={thumb} alt="" loading="lazy" /> : null}
                {it.kind === 'video' && it.durationSec ? <span className="dur">▶ {formatTime(it.durationSec)}</span> : null}
              </div>
              <div className="body">
                <h3>{it.title}</h3>
                <div className="meta">
                  <span>{nameOf(it.by)}</span>
                  <span>{timeAgo(it.createdAt)}</span>
                  {g && <span>▢ {g}</span>}
                  {c?.n ? <span>✎ {c.n}</span> : null}
                  {c?.c ? <span>💬 {c.c}</span> : null}
                </div>
                {it.tags.length > 0 && (
                  <div className="tags">{it.tags.map((t) => <span key={t} className="tag">[{t}]</span>)}</div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
