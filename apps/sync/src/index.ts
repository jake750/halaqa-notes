import { routePartykitRequest, type Connection, type ConnectionContext } from 'partyserver';
import { YServer } from 'y-partyserver';
import * as Y from 'yjs';
import { verifyRoomKey } from '@halaqa/core/capability';

export interface Env {
  GroupRoom: DurableObjectNamespace<GroupRoom>;
}

/** SQLite-backed DOs cap a single value at 2 MB; store the doc in 512 KB chunks. */
const CHUNK_BYTES = 512 * 1024;

/**
 * One Durable Object per study group (and one per person's private doc).
 * It holds the merged Yjs document in memory, relays updates and presence to
 * every connected device, and persists the state to its own SQLite storage.
 * It hibernates between messages, so an idle group costs nothing.
 */
export class GroupRoom extends YServer<Env> {
  static override options = { hibernate: true };
  static override callbackOptions = { debounceWait: 1500, debounceMaxWait: 8000 };

  override async onStart(): Promise<void> {
    // History needs deleted content to stay rebuildable for clients that join later.
    this.document.gc = false;
    this.ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS doc_chunks (idx INTEGER PRIMARY KEY, data BLOB NOT NULL); ' +
        'CREATE TABLE IF NOT EXISTS doc_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);',
    );
    await super.onStart();
  }

  override async onLoad(): Promise<void> {
    const rows = this.ctx.storage.sql.exec<{ data: ArrayBuffer }>('SELECT data FROM doc_chunks ORDER BY idx').toArray();
    if (rows.length === 0) return;
    const parts = rows.map((r) => new Uint8Array(r.data));
    const total = parts.reduce((n, p) => n + p.length, 0);
    const update = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      update.set(p, offset);
      offset += p.length;
    }
    Y.applyUpdate(this.document, update);
  }

  override async onSave(): Promise<void> {
    const update = Y.encodeStateAsUpdate(this.document);
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec('DELETE FROM doc_chunks');
      for (let i = 0, idx = 0; i < update.length; i += CHUNK_BYTES, idx++) {
        this.ctx.storage.sql.exec('INSERT INTO doc_chunks (idx, data) VALUES (?, ?)', idx, update.subarray(i, i + CHUNK_BYTES));
      }
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO doc_meta (key, value) VALUES ('bytes', ?), ('savedAt', ?)",
        String(update.length),
        String(Date.now()),
      );
    });
  }

  override onConnect(conn: Connection, ctx: ConnectionContext): void {
    // Defence in depth: the Worker already rejected bad keys before routing here.
    const key = new URL(ctx.request.url).searchParams.get('key');
    if (!verifyRoomKey(this.name, key)) {
      conn.close(4401, 'invalid key');
      return;
    }
    super.onConnect(conn, ctx);
  }
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'halaqa-sync', protocol: 'y-websocket' }), { headers: JSON_HEADERS });
    }
    const routed = await routePartykitRequest(request, env as unknown as Record<string, unknown>, {
      onBeforeConnect: (req, lobby) => {
        const key = new URL(req.url).searchParams.get('key');
        if (lobby.className !== 'GroupRoom' || !verifyRoomKey(lobby.name, key)) {
          return new Response('Unauthorized', { status: 401 });
        }
        return undefined;
      },
      onBeforeRequest: () => new Response('Not found', { status: 404 }),
    });
    return routed ?? new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
