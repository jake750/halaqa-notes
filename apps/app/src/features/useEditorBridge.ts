import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import * as Y from 'yjs';
import { encodeAwarenessUpdate } from 'y-protocols/awareness';
import { dropIfEmpty, fromBase64, saveVersion, toBase64, touchNote } from '@halaqa/core';
import type { NoteEditorRef } from '../editor/NoteEditor';
import type { GroupSession } from '../data/store';

const VERSION_EVERY_MS = 10 * 60_000;
const TOUCH_EVERY_MS = 4_000;
/** Skipped updates are folded together once there are this many. */
const FOLD_AT = 64;

/** Does this transaction change the open note's body or title? */
export function touchesNote(doc: Y.Doc, tr: Y.Transaction, noteId: string): boolean {
  const body = doc.share.get(`note:${noteId}`);
  const notes = doc.share.get('notes');
  for (const [type, keys] of tr.changed) {
    let t = type as Y.AbstractType<unknown>;
    let sub: string | null = null;
    while (t._item) {
      sub = t._item.parentSub;
      t = t._item.parent as Y.AbstractType<unknown>;
    }
    if (body && t === body) return true;
    if (notes && t === notes && (type === notes ? keys.has(noteId) : sub === noteId)) return true;
  }
  return false;
}

/**
 * Decides what the editor's copy is sent. Changes elsewhere in the group wait here, because
 * the editor doesn't show them; they go along with the next change to its own note, so its
 * copy never has a gap. Only the updates themselves travel. (Asking Yjs for "everything newer
 * than this" instead repeats every deletion the group ever made, on each letter a classmate
 * types.)
 */
export class EditorFeed {
  private waiting: Uint8Array[] = [];

  /** The editor just got the whole state: nothing is owed to it. */
  reset(): void {
    this.waiting = [];
  }

  /** Returns what to send now, or null when it can wait. */
  next(update: Uint8Array, touches: boolean): Uint8Array | null {
    if (!touches) {
      this.waiting.push(update);
      if (this.waiting.length >= FOLD_AT) this.waiting = [Y.mergeUpdates(this.waiting)];
      return null;
    }
    const out = this.waiting.length === 0 ? update : Y.mergeUpdates([...this.waiting, update]);
    this.waiting = [];
    return out;
  }
}

/**
 * Native half of the editor bridge. The app's Y.Doc stays the source of truth; the
 * WebView editor gets a replica:
 *   editor ready  -> send it exactly what it is missing (diff against its state vector)
 *   app update    -> forwarded only when it touches this note, together with whatever was
 *                    held back since (typing elsewhere in the group costs it nothing)
 *   editor update -> apply here with origin 'editor' (then storage + network pick it up)
 *   presence      -> other people's carets flow in, my caret flows out through awareness
 *
 * `onEmptyTrashed` is told when leaving the note moved it to the trash because its text had
 * been cleared.
 */
export function useEditorBridge(session: GroupSession | undefined, noteId: string, ref: RefObject<NoteEditorRef | null>, onEmptyTrashed: () => void) {
  const ready = useRef(false);
  const edited = useRef(false);
  const lastTouch = useRef(0);
  const lastVersion = useRef(0);
  const feed = useRef(new EditorFeed());
  const trashed = useRef(onEmptyTrashed);
  useLayoutEffect(() => {
    trashed.current = onEmptyTrashed;
  });

  useEffect(() => {
    if (!session) return;
    const { doc, awareness } = session;
    lastVersion.current = Date.now();
    edited.current = false;
    session.setPresence({ noteId, cursor: null });

    const onUpdate = (update: Uint8Array, origin: unknown, _doc: Y.Doc, tr: Y.Transaction) => {
      if (origin === 'editor' || !ready.current) return;
      const send = feed.current.next(update, touchesNote(doc, tr, noteId));
      if (send) ref.current?.applyUpdate(toBase64(send));
    };
    const onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
      if (!ready.current) return;
      const changed = [...added, ...updated, ...removed].filter((id) => id !== doc.clientID);
      if (changed.length) ref.current?.applyAwareness(toBase64(encodeAwarenessUpdate(awareness, changed)));
    };
    doc.on('update', onUpdate);
    awareness.on('update', onAwareness);
    return () => {
      doc.off('update', onUpdate);
      awareness.off('update', onAwareness);
      ready.current = false;
      session.setPresence({ noteId: null, cursor: null });
      const p = session.profile();
      // "New note" then back: don't leave an empty Untitled behind (unless a classmate is in it).
      const othersHere = session.presence().some((x) => x.noteId === noteId);
      const dropped = !othersHere && dropIfEmpty(doc, noteId, p.id);
      if (dropped === 'trashed') trashed.current();
      if (!dropped && edited.current) saveVersion(doc, { noteId, by: p.id, byName: p.name });
    };
  }, [session, noteId, ref]);

  const onReady = useCallback(
    async (stateVector: string) => {
      if (!session) return;
      ready.current = true;
      feed.current.reset();
      // The first load sends the group doc once (the WebView starts empty); after that only updates.
      ref.current?.applyUpdate(toBase64(Y.encodeStateAsUpdate(session.doc, fromBase64(stateVector))));
      const others = [...session.awareness.getStates().keys()].filter((id) => id !== session.doc.clientID);
      if (others.length) ref.current?.applyAwareness(toBase64(encodeAwarenessUpdate(session.awareness, others)));
    },
    [session, ref],
  );

  const onLocalUpdate = useCallback(
    async (update: string) => {
      if (!session) return;
      Y.applyUpdate(session.doc, fromBase64(update), 'editor');
      edited.current = true;
      session.markEdited(noteId);
      const now = Date.now();
      const p = session.profile();
      if (now - lastTouch.current > TOUCH_EVERY_MS) {
        lastTouch.current = now;
        touchNote(session.doc, noteId, p.id, now);
      }
      if (now - lastVersion.current > VERSION_EVERY_MS) {
        lastVersion.current = now;
        saveVersion(session.doc, { noteId, by: p.id, byName: p.name, now });
      }
    },
    [session, noteId],
  );

  const onCursor = useCallback(
    async (cursor: string | null) => {
      session?.setPresence({ noteId, cursor: cursor ? (JSON.parse(cursor) as unknown) : null });
    },
    [session, noteId],
  );

  return { onReady, onLocalUpdate, onCursor };
}
