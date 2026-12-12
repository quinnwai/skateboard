import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTime, parseTags, timeAgo } from '../logic';
import { newId, type Store } from '../store';
import type { Activity, CollectionName, Collections, Comment, Docs, Item, Note, Person, Stroke } from '../types';
import { Sketch } from './Sketch';

type Write = {
  set: <K extends CollectionName>(c: K, id: string, d: Collections[K]) => Promise<unknown>;
  update: <K extends CollectionName>(c: K, id: string, p: Partial<Collections[K]>) => Promise<unknown>;
};

type Props = {
  store: Store;
  me: Person;
  id: string;
  item: Item;
  notes: Docs<Note>;
  comments: Docs<Comment>;
  nameOf: (id: string) => string;
  groupName?: string;
  onClose: () => void;
  onShowOnBoard: () => void;
  write: Write;
  log: (verb: Activity['verb'], label: string, target?: string) => void;
};

const COLORS = ['#ffd23f', '#ff4d4d', '#3ddc84', '#4da3ff', '#ffffff'];

/** Full-screen playback with timestamp notes and sketches (PRD D5, D6, D13). */
export function Player({ store, me, id, item, notes, comments, nameOf, groupName, onClose, onShowOnBoard, write, log }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(item.durationSec ?? 0);
  const [playing, setPlaying] = useState(false);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ t: number; strokes: Stroke[]; text: string } | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [tab, setTab] = useState<'notes' | 'comments' | 'info'>('notes');
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const src = item.assetId ? store.fileUrl(item.assetId) : '';

  const myNotes = useMemo(
    () => [...notes].filter(([, n]) => n.itemId === id).sort((a, b) => a[1].t - b[1].t),
    [notes, id],
  );
  const myComments = useMemo(
    () => [...comments].filter(([, c]) => c.itemId === id).sort((a, b) => a[1].createdAt - b[1].createdAt),
    [comments, id],
  );
  const activeNote = active ? notes.get(active) : undefined;

  // Fit the media box inside the stage, keeping its aspect ratio, so the sketch lines up with the frame.
  useEffect(() => {
    const fit = () => {
      const s = stage.current;
      const v = video.current;
      const iw = v?.videoWidth || item.width || 16;
      const ih = v?.videoHeight || item.height || 9;
      if (!s) return;
      const sw = s.clientWidth;
      const sh = s.clientHeight;
      const k = Math.min(sw / iw, sh / ih);
      setBox({ w: Math.floor(iw * k), h: Math.floor(ih * k) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (stage.current) ro.observe(stage.current);
    return () => ro.disconnect();
  }, [item.width, item.height, expanded, !!draft]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      if (video.current) setT(video.current.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const seek = (to: number) => {
    const v = video.current;
    if (v) v.currentTime = Math.max(0, Math.min(to, dur || to));
    setT(to);
  };
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    setActive(null);
    if (v.paused) void v.play();
    else v.pause();
  };
  const openNote = (nid: string) => {
    const n = notes.get(nid);
    if (!n) return;
    video.current?.pause();
    seek(n.t);
    setActive(nid);
  };
  const startNote = () => {
    video.current?.pause();
    setActive(null);
    setDraft({ t: video.current?.currentTime ?? 0, strokes: [], text: '' });
  };
  const saveNote = async () => {
    if (!draft || (!draft.text.trim() && draft.strokes.length === 0)) return;
    const nid = newId();
    await write.set('notes', nid, { itemId: id, t: Math.round(draft.t * 100) / 100, text: draft.text.trim(), strokes: draft.strokes, by: me.id, createdAt: Date.now() });
    log('noted', `${item.title} at ${formatTime(draft.t)}`, id);
    setDraft(null);
    setActive(nid);
  };

  const scrubFrom = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * dur);
  };

  const isVideo = item.kind === 'video';

  return (
    <div className="player" role="dialog" aria-label={item.title}>
      <div className="player-top">
        <button className="icon-btn" aria-label="Back" onClick={onClose}>←</button>
        <div className="title">{item.title}</div>
        <button className="icon-btn" aria-label="Show on board" onClick={onShowOnBoard}>⌖</button>
      </div>

      <div className="stage" ref={stage}>
        <div className="stage-box" style={box ? { width: box.w, height: box.h } : undefined}>
          {failed || !src ? (
            <div className="empty" style={{ color: '#ccc' }}>Upload failed or the file is missing.</div>
          ) : isVideo ? (
            <video
              ref={video}
              src={src}
              playsInline
              preload="auto"
              style={box ? { width: box.w, height: box.h } : undefined}
              onLoadedMetadata={(e) => {
                setDur(e.currentTarget.duration);
                window.dispatchEvent(new Event('resize'));
                stage.current && setBox((b) => b && { ...b });
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => {
                setPlaying(false);
                setT(video.current?.currentTime ?? 0);
              }}
              onSeeked={() => setT(video.current?.currentTime ?? 0)}
              onError={() => setFailed(true)}
              onClick={draft ? undefined : toggle}
            />
          ) : (
            <img className="media" src={src} alt={item.title} style={box ? { width: box.w, height: box.h } : undefined} onError={() => setFailed(true)} />
          )}
          {draft ? (
            <Sketch strokes={draft.strokes} pen={{ color, width: 4, onStroke: (s) => setDraft({ ...draft, strokes: [...draft.strokes, s] }) }} />
          ) : activeNote ? (
            <Sketch strokes={activeNote.strokes} />
          ) : null}
          {activeNote && !draft && (
            <div className="note-pop">
              <b>{formatTime(activeNote.t)}</b> · {nameOf(activeNote.by)}
              {activeNote.text && <div>{activeNote.text}</div>}
            </div>
          )}
        </div>
      </div>

      {draft ? (
        <div className="pen-bar">
          {COLORS.map((c) => (
            <button key={c} className="swatch" style={{ background: c }} aria-label={`Pen ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} />
          ))}
          <button className="icon-btn" aria-label="Undo stroke" onClick={() => setDraft({ ...draft, strokes: draft.strokes.slice(0, -1) })}>↶</button>
          <input
            type="text"
            placeholder={`Note at ${formatTime(draft.t)}`}
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            aria-label="Note text"
          />
          <button className="btn" onClick={() => setDraft(null)}>Cancel</button>
          <button className="btn primary" onClick={saveNote} disabled={!draft.text.trim() && draft.strokes.length === 0}>Save note</button>
        </div>
      ) : (
        <div className="controls">
          {isVideo && (
            <div className="scrub" onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('.marker')) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              video.current?.pause();
              setActive(null);
              scrubFrom(e);
            }} onPointerMove={(e) => e.buttons && e.currentTarget.hasPointerCapture(e.pointerId) && scrubFrom(e)}>
              <div className="track" />
              <div className="fill" style={{ width: `${dur ? (t / dur) * 100 : 0}%` }} />
              <div className="knob" style={{ left: `${dur ? (t / dur) * 100 : 0}%` }} />
              {myNotes.map(([nid, n]) => (
                <button
                  key={nid}
                  className="marker"
                  style={{ left: `${dur ? (n.t / dur) * 100 : 0}%` }}
                  aria-label={`Note at ${formatTime(n.t)}`}
                  aria-pressed={active === nid}
                  onClick={() => openNote(nid)}
                />
              ))}
            </div>
          )}
          <div className="ctl-row">
            {isVideo && <button className="icon-btn" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? '❚❚' : '▶'}</button>}
            {isVideo && <button className="icon-btn" aria-label="Back one frame" onClick={() => { video.current?.pause(); seek(t - 1 / 30); }}>‹</button>}
            {isVideo && <button className="icon-btn" aria-label="Forward one frame" onClick={() => { video.current?.pause(); seek(t + 1 / 30); }}>›</button>}
            <span className="time">{isVideo ? `${formatTime(t)} / ${formatTime(dur)}` : ''}</span>
            <button className="btn primary" onClick={startNote}>✎ Note</button>
          </div>
        </div>
      )}

      {!draft && (
        <div className={`details${expanded ? ' open' : ''}`}>
          <div className="tabs" onClick={() => setExpanded(true)}>
            <button aria-pressed={tab === 'notes'} onClick={() => setTab('notes')}>Notes {myNotes.length || ''}</button>
            <button aria-pressed={tab === 'comments'} onClick={() => setTab('comments')}>Comments {myComments.length || ''}</button>
            <button aria-pressed={tab === 'info'} onClick={() => setTab('info')}>Info</button>
          </div>
          {tab === 'notes' && (
            <div>
              {myNotes.length === 0 && <p className="hint">Pause on a moment, tap ✎ Note, draw on the frame and write what you see.</p>}
              {myNotes.map(([nid, n]) => (
                <button key={nid} className="list-row" style={{ width: '100%', border: 0, borderBottom: '1px solid var(--line)', background: 'none', textAlign: 'left' }} onClick={() => openNote(nid)}>
                  <b>{formatTime(n.t)}</b>
                  <span className="grow">{n.text || (n.strokes.length ? 'Sketch' : '')}</span>
                  <span className="hint">{nameOf(n.by)}</span>
                </button>
              ))}
            </div>
          )}
          {tab === 'comments' && <Comments id={id} me={me} list={myComments} nameOf={nameOf} write={write} log={log} title={item.title} />}
          {tab === 'info' && <Info id={id} item={item} groupName={groupName} nameOf={nameOf} write={write} log={log} onClose={onClose} />}
        </div>
      )}
    </div>
  );
}

function Comments({ id, me, list, nameOf, write, log, title }: {
  id: string; me: Person; list: Array<[string, Comment]>; nameOf: (id: string) => string; write: Write;
  log: Props['log']; title: string;
}) {
  const [text, setText] = useState('');
  const send = async () => {
    const v = text.trim();
    if (!v) return;
    setText('');
    await write.set('comments', newId(), { itemId: id, text: v, by: me.id, createdAt: Date.now() });
    log('commented', title, id);
  };
  return (
    <div>
      {list.length === 0 && <p className="hint">No comments yet.</p>}
      {list.map(([cid, c]) => (
        <div key={cid} className="comment">
          <b>{nameOf(c.by)}</b>
          <span className="hint">{timeAgo(c.createdAt)}</span>
          <div>{c.text}</div>
        </div>
      ))}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a comment" aria-label="Comment" />
        <button className="btn primary" type="submit" disabled={!text.trim()}>Send</button>
      </form>
    </div>
  );
}

function Info({ id, item, groupName, nameOf, write, log, onClose }: {
  id: string; item: Item; groupName?: string; nameOf: (id: string) => string; write: Write; log: Props['log']; onClose: () => void;
}) {
  const [title, setTitle] = useState(item.title);
  const [tags, setTags] = useState(item.tags.map((t) => `[${t}]`).join(' '));
  const [credit, setCredit] = useState(item.credit ?? '');
  const dirty = title !== item.title || parseTags(tags).join() !== item.tags.join() || credit !== (item.credit ?? '');
  const save = async () => {
    if (!title.trim()) return;
    const next = parseTags(tags);
    await write.update('items', id, { title: title.trim(), tags: next, credit: credit.trim(), updatedAt: Date.now() });
    if (title.trim() !== item.title) log('renamed', `${item.title} → ${title.trim()}`, id);
    if (next.join() !== item.tags.join()) log('tagged', `${title.trim()}: ${next.map((t) => `[${t}]`).join(' ')}`, id);
  };
  const creditUrl = /^https:\/\//.test(item.credit ?? '') ? item.credit : undefined;
  return (
    <div className="sheet" style={{ padding: 0, animation: 'none', maxHeight: 'none' }}>
      <label htmlFor="ti">Title</label>
      <input id="ti" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
      <label htmlFor="tg">Tags</label>
      <input id="tg" type="text" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="[spin] [backwards]" />
      <label htmlFor="cr">Credit (original skater or link)</label>
      <input id="cr" type="text" value={credit} onChange={(e) => setCredit(e.target.value)} placeholder="@skater or https://…" />
      {creditUrl && <p className="hint"><a href={creditUrl} target="_blank" rel="noreferrer noopener">Open credit link</a></p>}
      <p className="hint">Posted by {nameOf(item.by)} · {timeAgo(item.createdAt)}{groupName ? ` · in ${groupName}` : ''}</p>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn primary" disabled={!dirty || !title.trim()} onClick={save}>Save</button>
        <span className="spacer" style={{ flex: 1 }} />
        <button className="btn" onClick={async () => {
          await write.update('items', id, { trashedAt: Date.now() });
          log('trashed', item.title, id);
          onClose();
        }}>Move to Trash</button>
      </div>
    </div>
  );
}
