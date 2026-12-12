import { useRef, useState } from 'react';
import { checkUpload, guessType, mb, parseTags, planFile, tagsInTitle } from '../logic';
import { newId, type Store } from '../store';
import type { Item, Person } from '../types';

type Props = {
  store: Store;
  me: Person;
  groups: Array<{ id: string; name: string }>;
  initialGroup?: string;
  place: (w: number, groupId?: string) => { x: number; y: number };
  onClose: () => void;
  onDone: (id: string, title: string) => void;
};

export const CARD_W = 240;
const MAX_SECONDS = 60;

/** Pick a clip, title it, tag it, convert it on the phone, upload it (PRD D3, D4, D11). */
export function UploadSheet({ store, me, groups, initialGroup, place, onClose, onDone }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('');
  const [credit, setCredit] = useState('');
  const [group, setGroup] = useState(initialGroup ?? '');
  const [busy, setBusy] = useState<{ step: string; p: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const plan = file ? planFile(file, store.limits) : null;

  const go = async () => {
    if (!file || !plan || plan.kind === 'reject' || !title.trim()) return;
    setError(null);
    try {
      // The converter is large: load it only when someone uploads.
      const { DEFAULT_VIDEO, canTranscode, convertImage, posterFrame, probeVideo, transcodeVideo } = await import('../media');
      let blob: Blob = file;
      let type = file.type || guessType(file.name);
      let meta: Partial<Item> = {};
      let thumb: Blob | null = null;
      let note = '';
      if (plan.kind === 'video') {
        if (await canTranscode()) {
          setBusy({ step: 'Making the clip smaller', p: 0 });
          const r = await transcodeVideo(file, { ...DEFAULT_VIDEO, onProgress: (p) => setBusy({ step: 'Making the clip smaller', p }) });
          blob = r.blob;
          type = r.type;
          meta = { durationSec: r.durationSec, width: r.width, height: r.height };
          if (r.audioDropped) note = ' (without sound: this browser cannot encode audio)';
        } else if (store.limits.storeTypes.includes(type) && file.size <= store.limits.maxFileBytes) {
          const p = await probeVideo(file);
          meta = p;
        } else {
          throw new Error(`This browser cannot convert ${file.name}, and it can’t be stored as it is. Try Chrome or Safari on a recent phone.`);
        }
        setBusy({ step: 'Grabbing a cover frame', p: 1 });
        thumb = await posterFrame(blob).catch(() => null);
      } else if (plan.action === 'convert') {
        setBusy({ step: 'Converting the photo', p: 0.5 });
        const r = await convertImage(file);
        blob = r.blob;
        type = 'image/jpeg';
        meta = { width: r.width, height: r.height };
      } else {
        const bmp = await createImageBitmap(file).catch(() => null);
        if (bmp) meta = { width: bmp.width, height: bmp.height };
      }

      const usage = await store.usage();
      const check = checkUpload(usage, blob.size + (thumb?.size ?? 0), store.limits);
      if (!check.ok) throw new Error(check.message);

      setBusy({ step: `Uploading ${mb(blob.size)}`, p: 1 });
      const up = await store.upload(blob, type);
      const th = thumb ? await store.upload(thumb, 'image/jpeg').catch(() => null) : null;

      const id = newId();
      const pos = place(CARD_W, group || undefined);
      const now = Date.now();
      const allTags = [...new Set([...tagsInTitle(title), ...parseTags(tags)])];
      const item: Item = {
        kind: plan.kind, title: title.trim(), tags: allTags, x: pos.x, y: pos.y, w: CARD_W,
        assetId: up.id, by: me.id, createdAt: now, updatedAt: now, uploadState: 'ready', ...meta,
        ...(th ? { thumbId: th.id } : {}), ...(credit.trim() ? { credit: credit.trim() } : {}),
      };
      await store.set('items', id, item);
      onDone(id, title.trim() + note);
    } catch (e) {
      setError((e as Error).message || String(e));
      setBusy(null);
    }
  };

  return (
    <div className="scrim" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="sheet" role="dialog" aria-label="Add a clip">
        <div className="grab" />
        <h2>Add a clip</h2>
        <input
          ref={input}
          type="file"
          accept="video/*,image/*,.mov,.heic"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setFile(f);
            setError(null);
            if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 60));
          }}
        />
        <button className="pick" onClick={() => input.current?.click()} disabled={!!busy}>
          {file ? <>📎 {file.name} · {mb(file.size)}<br /><span className="hint">Tap to choose another</span></> : <>🎬 Choose a video or photo<br /><span className="hint">Clips up to {MAX_SECONDS} s. Longer ones are cut.</span></>}
        </button>
        {plan?.kind === 'reject' && <p className="err">{plan.message}</p>}

        <label htmlFor="up-title">Title</label>
        <input id="up-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Crossover turn, left foot lead" required />
        <label htmlFor="up-tags">Tags</label>
        <input id="up-tags" type="text" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="[spin] [backwards]" />
        <label htmlFor="up-credit">Credit <span className="hint">optional</span></label>
        <input id="up-credit" type="text" value={credit} onChange={(e) => setCredit(e.target.value)} placeholder="@skater or https://…" />
        {groups.length > 0 && (
          <>
            <label htmlFor="up-group">Put it in</label>
            <select id="up-group" value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="">Where I’m looking on the board</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </>
        )}

        {busy && (
          <>
            <p className="hint">{busy.step}…</p>
            <div className="progress"><div style={{ width: `${Math.round(busy.p * 100)}%` }} /></div>
          </>
        )}
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn primary block" onClick={go} disabled={!file || !title.trim() || !!busy || plan?.kind === 'reject'}>
          {busy ? 'Working…' : 'Add to board'}
        </button>
        {!title.trim() && file && <p className="hint">Every clip needs a title.</p>}
      </div>
    </div>
  );
}
