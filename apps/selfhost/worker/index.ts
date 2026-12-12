/**
 * Prototype B backend: one Worker, one Durable Object for the board, R2 for files.
 * Cloudflare Access (email PIN) sits in front of the whole hostname in production,
 * so every request carries the member's verified email. See apps/selfhost/README.md.
 */
import { DurableObject } from 'cloudflare:workers';

export interface Env {
  BOARD: DurableObjectNamespace<BoardRoom>;
  BUCKET: R2Bucket;
  ASSETS: Fetcher;
  /** Comma-separated emails allowed in, as a second check behind Access. Empty: anyone Access lets through. */
  ALLOWED_EMAILS?: string;
  /** "1" only for local development: accepts a tester name instead of an Access identity. */
  DEV_MODE?: string;
  /** Your Zero Trust team domain, e.g. "mycrew.cloudflareaccess.com". */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's Audience (AUD) tag. */
  ACCESS_AUD?: string;
}

/** Workers Free accepts request bodies up to 100 MB. */
const MAX_FILE = 95 * 1024 * 1024;
/** Stop uploads before R2's 10 GB free tier (Safety Law). */
const CAP_BYTES = 9e9;
const STORE_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'];

type Who = { id: string; name: string };

type Jwk = JsonWebKey & { kid: string };
let certs: { at: number; keys: Jwk[] } | null = null;

/**
 * Verify the token Cloudflare Access signs for every request, so the email
 * cannot be faked even if someone reaches the Worker directly.
 */
async function accessEmail(req: Request, env: Env): Promise<string | null> {
  const token = req.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const [h, p, sig] = token.split('.');
  if (!h || !p || !sig) return null;
  const dec = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const header = JSON.parse(new TextDecoder().decode(dec(h))) as { kid: string; alg: string };
  const payload = JSON.parse(new TextDecoder().decode(dec(p))) as { aud: string | string[]; exp: number; email?: string; iss: string };
  if (header.alg !== 'RS256') return null;
  if (!certs || Date.now() - certs.at > 3600e3) {
    const r = await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
    certs = { at: Date.now(), keys: ((await r.json()) as { keys: Jwk[] }).keys };
  }
  const jwk = certs.keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, dec(sig), new TextEncoder().encode(`${h}.${p}`));
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!ok || !auds.includes(env.ACCESS_AUD) || payload.exp * 1000 < Date.now()) return null;
  if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
  return payload.email?.toLowerCase() ?? null;
}

async function identify(req: Request, env: Env): Promise<Who | null> {
  // Fails closed: with Access not configured, only DEV_MODE gets in.
  const email = await accessEmail(req, env);
  if (email) {
    const allowed = (env.ALLOWED_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (allowed.length && !allowed.includes(email)) return null;
    // Store a hash, not the address, in shared board data.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
    const id = [...new Uint8Array(digest)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
    return { id, name: email.split('@')[0] };
  }
  if (env.DEV_MODE === '1') {
    const url = new URL(req.url);
    const name = req.headers.get('X-Dev-User') || url.searchParams.get('dev') || 'Tester';
    return { id: 'dev-' + name.toLowerCase().replace(/[^a-z0-9]/g, ''), name };
  }
  return null;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    const who = await identify(req, env);
    if (!who) return json({ error: 'Not invited. Ask the board owner to add your email.' }, 403);
    const room = env.BOARD.get(env.BOARD.idFromName('crew'));

    if (url.pathname === '/api/me') {
      await room.hello(who);
      return json(who);
    }
    if (url.pathname === '/api/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket' }, 426);
      const fwd = new Request(req.url, req);
      fwd.headers.set('X-Who', JSON.stringify(who));
      return room.fetch(fwd);
    }
    if (url.pathname === '/api/usage') return json(await room.usage());

    if (url.pathname === '/api/files' && req.method === 'PUT') {
      const type = (req.headers.get('content-type') ?? '').split(';')[0].trim();
      const size = Number(req.headers.get('content-length') ?? 0);
      if (!STORE_TYPES.includes(type)) return json({ code: 'unsupported_type', error: `Cannot store ${type || 'this file'}` }, 415);
      if (!size || size > MAX_FILE) return json({ code: 'too_large', error: 'File too large' }, 413);
      const usage = await room.usage();
      if (usage.bytes + size > CAP_BYTES) return json({ code: 'storage_full', error: 'Storage is full' }, 507);
      const id = crypto.randomUUID().replace(/-/g, '');
      const obj = await env.BUCKET.put(id, req.body, { httpMetadata: { contentType: type } });
      await room.addFile(id, obj.size, type);
      return json({ id, bytes: obj.size });
    }

    const m = url.pathname.match(/^\/api\/files\/([a-f0-9]{32})$/);
    if (m) {
      const id = m[1];
      if (req.method === 'DELETE') {
        await env.BUCKET.delete(id);
        await room.removeFile(id);
        return json({ deleted: true });
      }
      // Range support: iPhone Safari will not play video without it.
      const range = parseRange(req.headers.get('range'));
      const obj = await env.BUCKET.get(id, range ? { range } : undefined);
      if (!obj) return new Response('Not found', { status: 404 });
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set('etag', obj.httpEtag);
      headers.set('accept-ranges', 'bytes');
      headers.set('cache-control', 'private, max-age=31536000, immutable');
      if (range && 'offset' in range) {
        const start = range.offset ?? 0;
        const end = range.length ? start + range.length - 1 : obj.size - 1;
        headers.set('content-range', `bytes ${start}-${end}/${obj.size}`);
        headers.set('content-length', String(end - start + 1));
        return new Response(obj.body, { status: 206, headers });
      }
      if (range && 'suffix' in range) {
        const start = obj.size - range.suffix;
        headers.set('content-range', `bytes ${start}-${obj.size - 1}/${obj.size}`);
        return new Response(obj.body, { status: 206, headers });
      }
      headers.set('content-length', String(obj.size));
      return new Response(obj.body, { headers });
    }
    return json({ error: 'Not found' }, 404);
  },
};

function parseRange(h: string | null): R2Range | undefined {
  const m = h?.match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return undefined;
  if (m[1] === '' && m[2] !== '') return { suffix: Number(m[2]) };
  const offset = Number(m[1]);
  return m[2] === '' ? { offset } : { offset, length: Number(m[2]) - offset + 1 };
}

type Msg =
  | { t: 'set'; rid: number; c: string; id: string; data: Record<string, unknown> }
  | { t: 'update'; rid: number; c: string; id: string; patch: Record<string, unknown> }
  | { t: 'del'; rid: number; c: string; id: string }
  | { t: 'scene'; elements: SceneEl[] }
  | { t: 'name'; name: string };

type SceneEl = { id: string; version: number; versionNonce: number; [k: string]: unknown };

const COLLECTIONS = new Set(['items', 'groups', 'notes', 'comments', 'activity', 'snapshots']);

/**
 * The board's single source of truth. Holds documents (items, notes, comments…),
 * the Excalidraw scene and the file ledger, and relays changes to every open socket.
 * Uses WebSocket hibernation so idle sockets cost nothing on the free plan.
 */
export class BoardRoom extends DurableObject<Env> {
  private loaded = false;
  private docs = new Map<string, unknown>();
  private scene = new Map<string, SceneEl>();
  private files = new Map<string, { bytes: number; type: string }>();
  private people = new Map<string, string>();

  private async load() {
    if (this.loaded) return;
    const all = await this.ctx.storage.list<unknown>();
    for (const [k, v] of all) {
      if (k.startsWith('d:')) this.docs.set(k.slice(2), v);
      else if (k.startsWith('e:')) this.scene.set(k.slice(2), v as SceneEl);
      else if (k.startsWith('f:')) this.files.set(k.slice(2), v as { bytes: number; type: string });
      else if (k.startsWith('p:')) this.people.set(k.slice(2), v as string);
    }
    this.loaded = true;
  }

  async hello(who: Who) {
    await this.load();
    if (!this.people.has(who.id)) {
      this.people.set(who.id, who.name);
      await this.ctx.storage.put('p:' + who.id, who.name);
      this.broadcast({ t: 'people', people: Object.fromEntries(this.people) });
    }
  }

  async usage() {
    await this.load();
    let bytes = 0;
    for (const f of this.files.values()) bytes += f.bytes;
    return { bytes, maxBytes: 10e9 };
  }

  async addFile(id: string, bytes: number, type: string) {
    await this.load();
    this.files.set(id, { bytes, type });
    await this.ctx.storage.put('f:' + id, { bytes, type });
  }

  async removeFile(id: string) {
    await this.load();
    this.files.delete(id);
    await this.ctx.storage.delete('f:' + id);
  }

  async fetch(req: Request): Promise<Response> {
    await this.load();
    const who = JSON.parse(req.headers.get('X-Who') ?? '{}') as Who;
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(who);
    await this.hello(who);
    pair[1].send(JSON.stringify({
      t: 'init',
      docs: Object.fromEntries(this.docs),
      elements: [...this.scene.values()],
      people: Object.fromEntries(this.people),
    }));
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    await this.load();
    const who = ws.deserializeAttachment() as Who;
    let msg: Msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    if (msg.t === 'scene') {
      const accepted: SceneEl[] = [];
      for (const el of msg.elements ?? []) {
        const cur = this.scene.get(el.id);
        // Excalidraw's rule: higher version wins; on a tie the lower nonce wins.
        if (!cur || el.version > cur.version || (el.version === cur.version && el.versionNonce < cur.versionNonce)) {
          this.scene.set(el.id, el);
          accepted.push(el);
        }
      }
      if (accepted.length) {
        await this.ctx.storage.put(Object.fromEntries(accepted.map((e) => ['e:' + e.id, e])));
        this.broadcast({ t: 'scene', elements: accepted }, ws);
      }
      return;
    }
    if (msg.t === 'name') {
      const name = String(msg.name).slice(0, 40);
      this.people.set(who.id, name);
      await this.ctx.storage.put('p:' + who.id, name);
      this.broadcast({ t: 'people', people: Object.fromEntries(this.people) });
      return;
    }
    if (!COLLECTIONS.has(msg.c) || !/^[A-Za-z0-9_.~:@+-]{1,64}$/.test(msg.id)) {
      ws.send(JSON.stringify({ t: 'ack', rid: msg.rid, ok: false, error: 'Bad path' }));
      return;
    }
    const key = `${msg.c}/${msg.id}`;
    let data: unknown = null;
    if (msg.t === 'set') data = msg.data;
    else if (msg.t === 'update') {
      const cur = this.docs.get(key) as Record<string, unknown> | undefined;
      if (!cur) {
        ws.send(JSON.stringify({ t: 'ack', rid: msg.rid, ok: false, error: 'No such document' }));
        return;
      }
      data = { ...cur, ...msg.patch };
    }
    if (data === null) {
      this.docs.delete(key);
      await this.ctx.storage.delete('d:' + key);
    } else {
      this.docs.set(key, data);
      await this.ctx.storage.put('d:' + key, data);
    }
    ws.send(JSON.stringify({ t: 'ack', rid: msg.rid, ok: true }));
    this.broadcast({ t: 'doc', c: msg.c, id: msg.id, data }, ws);
  }

  private broadcast(msg: unknown, except?: WebSocket) {
    const s = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      try {
        ws.send(s);
      } catch {
        /* closed */
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }
}
