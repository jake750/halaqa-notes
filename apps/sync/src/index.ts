import { routePartykitRequest, type Connection, type ConnectionContext, type WSMessage } from 'partyserver';
import { YServer } from 'y-partyserver';
import * as Y from 'yjs';
import { verifyRoomKey } from '@halaqa/core/capability';
import { toBase64 } from '@halaqa/core/bridge';

export interface Env {
  GroupRoom: DurableObjectNamespace<GroupRoom>;
  /** Connections per IP (Workers rate-limiting binding). Optional so local tests run without it. */
  CONNECT_LIMITER?: RateLimit;
  /** Comma-separated browser origins allowed to open sockets. Native apps send no Origin. */
  ALLOWED_ORIGINS?: string;
}

/** SQLite-backed DOs cap a single value at 2 MB; store the doc in 512 KB chunks. */
const CHUNK_BYTES = 512 * 1024;
/** Largest single WebSocket frame we accept (a long offline session's catch-up fits). */
const MAX_FRAME_BYTES = 2 * 1024 * 1024;
/** Past this encoded size a group becomes read-only, so one room can't exhaust DO memory. */
const MAX_DOC_BYTES = 24 * 1024 * 1024;
/** Devices connected to one group at the same time. */
const MAX_CONNECTIONS = 64;
/** Messages per connection per 10 s window (typing sends a few per second). */
const MAX_MESSAGES_PER_WINDOW = 400;
/** Time a socket may stay open without proving it knows the group key. */
const AUTH_DEADLINE_MS = 10_000;
/** Incremental saves before the whole doc is rewritten in one piece. */
const COMPACT_AFTER_ROWS = 200;
/** Server-side backups: at most one per hour of activity, the last 72 kept. */
const BACKUP_EVERY_MS = 60 * 60 * 1000;
const BACKUPS_KEPT = 72;

interface ConnState {
  authed?: boolean;
  openedAt?: number;
}

const ROOM_ID = /^[0-9a-f]{20}$/;

/**
 * One Durable Object per study group. It holds the merged Yjs document in memory,
 * relays updates and presence to every authenticated device, and persists the state
 * to its own SQLite storage. It hibernates between messages, so an idle group costs
 * nothing. A device's personal doc (its groups and review progress) is backed up the
 * same way, in a room only that device's recovery secret opens.
 *
 * Auth: the socket opens without any secret in the URL; the first message must be
 * `auth:<group key>`, checked against the room id (a hash of the key). Until then the
 * connection receives nothing and its messages are held back.
 */
export class GroupRoom extends YServer<Env> {
  static override options = { hibernate: true };
  static override callbackOptions = { debounceWait: 1500, debounceMaxWait: 8000 };

  /** Messages a socket sent before its auth message (held, then replayed in order). */
  private held = new Map<string, WSMessage[]>();
  private windows = new Map<string, { start: number; count: number }>();
  private pendingUpdates: Uint8Array[] = [];
  private docBytes = 0;

  /** SQLite in the DO. Blobs go in as Uint8Array views, which the runtime accepts. */
  private q<T extends Record<string, SqlStorageValue>>(query: string, ...args: unknown[]) {
    return this.ctx.storage.sql.exec<T>(query, ...(args as SqlStorageValue[]));
  }

  override async onStart(): Promise<void> {
    // History needs deleted content to stay rebuildable for clients that join later.
    this.document.gc = false;
    this.q(
      'CREATE TABLE IF NOT EXISTS doc_chunks (idx INTEGER PRIMARY KEY, data BLOB NOT NULL); ' +
        'CREATE TABLE IF NOT EXISTS doc_updates (id INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB NOT NULL); ' +
        'CREATE TABLE IF NOT EXISTS doc_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); ' +
        'CREATE TABLE IF NOT EXISTS backups (at INTEGER PRIMARY KEY, snap BLOB NOT NULL, bytes INTEGER NOT NULL);',
    );
    await super.onStart();
    this.docBytes = Number(this.meta('bytes') ?? 0);
    this.document.on('update', (update: Uint8Array) => {
      this.pendingUpdates.push(update);
    });
  }

  private meta(key: string): string | undefined {
    return this.q<{ value: string }>('SELECT value FROM doc_meta WHERE key = ?', key).toArray()[0]?.value;
  }

  override async onLoad(): Promise<void> {
    const rows = this.q<{ data: ArrayBuffer }>('SELECT data FROM doc_chunks ORDER BY idx').toArray();
    if (rows.length > 0) {
      const parts = rows.map((r) => new Uint8Array(r.data));
      const update = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let offset = 0;
      for (const p of parts) {
        update.set(p, offset);
        offset += p.length;
      }
      Y.applyUpdate(this.document, update);
    }
    for (const row of this.q<{ data: ArrayBuffer }>('SELECT data FROM doc_updates ORDER BY id')) {
      Y.applyUpdate(this.document, new Uint8Array(row.data));
    }
  }

  /**
   * Saves are incremental: each debounce appends only what changed. Every
   * COMPACT_AFTER_ROWS saves the whole doc is rewritten once and the log cleared.
   */
  override async onSave(): Promise<void> {
    const pending = this.pendingUpdates.splice(0);
    if (pending.length === 0) return;
    const logRows = Number(this.q<{ n: number }>('SELECT COUNT(*) AS n FROM doc_updates').one().n);
    const hasBase = Number(this.q<{ n: number }>('SELECT COUNT(*) AS n FROM doc_chunks').one().n) > 0;
    const now = Date.now();
    this.ctx.storage.transactionSync(() => {
      if (!hasBase || logRows + 1 >= COMPACT_AFTER_ROWS) {
        const full = Y.encodeStateAsUpdate(this.document);
        this.docBytes = full.length;
        this.q('DELETE FROM doc_chunks');
        this.q('DELETE FROM doc_updates');
        for (let i = 0, idx = 0; i < full.length; i += CHUNK_BYTES, idx++) {
          this.q('INSERT INTO doc_chunks (idx, data) VALUES (?, ?)', idx, full.subarray(i, i + CHUNK_BYTES));
        }
      } else {
        const merged = Y.mergeUpdates(pending);
        this.docBytes += merged.length;
        this.q('INSERT INTO doc_updates (data) VALUES (?)', merged);
      }
      this.q("INSERT OR REPLACE INTO doc_meta (key, value) VALUES ('bytes', ?), ('savedAt', ?)", String(this.docBytes), String(now));
      this.backupIfDue(now);
    });
  }

  /**
   * With gc off, a Yjs snapshot (state vector + delete set, a few hundred bytes) is
   * enough to rebuild the whole group as it was. If a member deletes everything, any
   * member can restore the group from one of these.
   */
  private backupIfDue(now: number): void {
    const last = this.q<{ at: number | null }>('SELECT MAX(at) AS at FROM backups').one().at;
    if (last && now - Number(last) < BACKUP_EVERY_MS) return;
    const snap = Y.encodeSnapshotV2(Y.snapshot(this.document));
    this.q('INSERT OR REPLACE INTO backups (at, snap, bytes) VALUES (?, ?, ?)', now, snap, this.docBytes);
    this.q('DELETE FROM backups WHERE at NOT IN (SELECT at FROM backups ORDER BY at DESC LIMIT ?)', BACKUPS_KEPT);
  }

  /** Over the size cap the group only accepts reads, so it can never grow past DO memory. */
  override isReadOnly(_connection: Connection): boolean {
    return this.docBytes > MAX_DOC_BYTES;
  }

  /** Unauthenticated sockets never receive document or presence broadcasts. */
  override *getConnections<TState = unknown>(tag?: string): Iterable<Connection<TState>> {
    for (const conn of super.getConnections<TState>(tag)) {
      if (tag || (conn.state as ConnState | null)?.authed) yield conn;
    }
  }

  override onConnect(conn: Connection, _ctx: ConnectionContext): void {
    // Count every open socket, and close any that never authenticated in time.
    let count = 0;
    const now = Date.now();
    for (const other of super.getConnections()) {
      const st = other.state as ConnState | null;
      if (other !== conn && !st?.authed && now - (st?.openedAt ?? now) > AUTH_DEADLINE_MS) {
        other.close(4401, 'auth required');
        continue;
      }
      count++;
    }
    if (count > MAX_CONNECTIONS) {
      conn.close(4413, 'group is busy');
      return;
    }
    conn.setState({ authed: false, openedAt: Date.now() } satisfies ConnState);
    // The normal Yjs handshake (YServer.onConnect) runs only after `auth:` arrives.
  }

  override onMessage(conn: Connection, message: WSMessage): void {
    const size = typeof message === 'string' ? message.length : message.byteLength;
    if (size > MAX_FRAME_BYTES) {
      conn.close(1009, 'message too big');
      return;
    }
    if (!this.withinRate(conn.id)) {
      conn.close(4429, 'too many messages');
      return;
    }
    const state = (conn.state as ConnState | null) ?? {};
    if (!state.authed) {
      if (typeof message === 'string' && message.startsWith('__YPS:auth:')) {
        this.authenticate(conn, message.slice('__YPS:auth:'.length));
        return;
      }
      const held = this.held.get(conn.id) ?? [];
      if (Date.now() - (state.openedAt ?? 0) > AUTH_DEADLINE_MS || held.length >= 8) {
        this.held.delete(conn.id);
        conn.close(4401, 'auth required');
        return;
      }
      held.push(message);
      this.held.set(conn.id, held);
      return;
    }
    super.onMessage(conn, message);
  }

  private authenticate(conn: Connection, key: string): void {
    if (!verifyRoomKey(this.name, key)) {
      this.held.delete(conn.id);
      conn.close(4401, 'invalid key');
      return;
    }
    conn.setState((prev: ConnState | null) => ({ ...prev, authed: true }));
    this.sendCustomMessage(conn, 'auth:ok');
    super.onConnect(conn, {} as ConnectionContext);
    for (const message of this.held.get(conn.id) ?? []) super.onMessage(conn, message);
    this.held.delete(conn.id);
    if (this.isReadOnly(conn)) this.sendCustomMessage(conn, 'full');
  }

  /**
   * Custom messages from authenticated devices:
   *   sv           -> sv:<base64 state vector>  (lets a device confirm the server has its edits)
   *   backups      -> backups:<json [{at, bytes}]>
   *   backup:<at>  -> backup:<at>:<base64 snapshot>
   */
  override onCustomMessage(conn: Connection, message: string): void {
    if (!(conn.state as ConnState | null)?.authed) return;
    if (message === 'sv') {
      this.sendCustomMessage(conn, `sv:${toBase64(Y.encodeStateVector(this.document))}`);
    } else if (message === 'backups') {
      const list = this.q<{ at: number; bytes: number }>('SELECT at, bytes FROM backups ORDER BY at DESC').toArray();
      this.sendCustomMessage(conn, `backups:${JSON.stringify(list)}`);
    } else if (message.startsWith('backup:')) {
      const at = Number(message.slice('backup:'.length));
      const row = this.q<{ snap: ArrayBuffer }>('SELECT snap FROM backups WHERE at = ?', at).toArray()[0];
      if (row) this.sendCustomMessage(conn, `backup:${at}:${toBase64(new Uint8Array(row.snap))}`);
    }
  }

  override onClose(connection: Connection, code: number, reason: string, wasClean: boolean): void {
    this.held.delete(connection.id);
    this.windows.delete(connection.id);
    super.onClose(connection, code, reason, wasClean);
  }

  private withinRate(connId: string): boolean {
    const now = Date.now();
    const w = this.windows.get(connId);
    if (!w || now - w.start > 10_000) {
      this.windows.set(connId, { start: now, count: 1 });
      return true;
    }
    w.count++;
    return w.count <= MAX_MESSAGES_PER_WINDOW;
  }
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' };

function originAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get('origin');
  // Native apps and server-side clients send no Origin; browsers always do.
  if (!origin) return true;
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowed.length === 0 || allowed.includes(origin)) return true;
  // Local development of the web app.
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'halaqa-sync', protocol: 'y-websocket' }), { headers: JSON_HEADERS });
    }
    const routed = await routePartykitRequest(request, env as unknown as Record<string, unknown>, {
      onBeforeConnect: async (req, lobby) => {
        if (lobby.className !== 'GroupRoom' || !ROOM_ID.test(lobby.name)) return new Response('Not found', { status: 404 });
        if (!originAllowed(req, env)) return new Response('Forbidden origin', { status: 403 });
        if (env.CONNECT_LIMITER) {
          const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
          const { success } = await env.CONNECT_LIMITER.limit({ key: ip });
          if (!success) return new Response('Too many connections', { status: 429 });
        }
        return undefined;
      },
      onBeforeRequest: () => new Response('Not found', { status: 404 }),
    });
    return routed ?? new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
