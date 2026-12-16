import * as Y from 'yjs';

/** Deterministic PRNG so fuzz failures are reproducible from the seed. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Exchange only what each side is missing, the way the sync protocol does (step 1 / step 2). */
export function syncDocs(a: Y.Doc, b: Y.Doc): void {
  const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, toB, 'remote');
  Y.applyUpdate(a, toA, 'remote');
}

/** A client that is "offline": it queues its updates until reconnect() flushes them. */
export class OfflineClient {
  readonly doc: Y.Doc;
  readonly outbox: Uint8Array[] = [];
  constructor(clientID: number, gc = false) {
    this.doc = new Y.Doc({ gc });
    this.doc.clientID = clientID;
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') this.outbox.push(update);
    });
  }
  /** Deliver queued updates (in a shuffled order, which CRDTs must tolerate). */
  flushTo(other: Y.Doc, rand: () => number = Math.random): void {
    const batch = this.outbox.splice(0);
    for (let i = batch.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [batch[i], batch[j]] = [batch[j]!, batch[i]!];
    }
    for (const u of batch) Y.applyUpdate(other, u, 'remote');
  }
}

export function paragraph(text: string): Y.XmlElement {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  return p;
}
