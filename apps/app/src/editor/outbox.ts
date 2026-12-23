import * as Y from 'yjs';

/**
 * Edits and caret moves leave the editor at most this often. Every one of them is stored and
 * sent to the group on its own, and a held Backspace makes 30 of each per second: enough for
 * the sync server to take it for a flood and close the connection.
 */
const EVERY_MS = 120;

interface Out {
  update: (update: Uint8Array) => void;
  caret: (caret: string | null) => void;
}

/** The first change goes out at once, the rest of a burst together. */
export class Outbox {
  private updates: Uint8Array[] = [];
  private caret: string | null | undefined;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly out: Out) {}

  addUpdate(update: Uint8Array): void {
    this.updates.push(update);
    this.schedule();
  }

  /** Only the last place matters. */
  setCaret(caret: string | null): void {
    this.caret = caret;
    this.schedule();
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.updates.length > 0 || this.caret !== undefined) {
        this.send();
        this.schedule();
      }
    }, EVERY_MS);
    this.send();
  }

  private send(): void {
    const { updates, caret } = this;
    this.updates = [];
    this.caret = undefined;
    if (updates.length > 0) this.out.update(updates.length === 1 ? updates[0]! : Y.mergeUpdates(updates));
    // After the text it points into.
    if (caret !== undefined) this.out.caret(caret);
  }

  /** Send what is waiting now: the page is being left. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.send();
  }
}
