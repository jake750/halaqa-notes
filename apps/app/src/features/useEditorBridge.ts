import { useCallback, useEffect, useRef, type RefObject } from 'react';
import * as Y from 'yjs';
import { encodeAwarenessUpdate } from 'y-protocols/awareness';
import { dropIfEmpty, fromBase64, saveVersion, toBase64, touchNote } from '@halaqa/core';
import type { NoteEditorRef } from '../editor/NoteEditor';
import type { GroupSession } from '../data/store';

const VERSION_EVERY_MS = 10 * 60_000;
const TOUCH_EVERY_MS = 4_000;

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

/** Highest clock per client in an update (what the editor holds once it sent it). */
export function clocksIn(update: Uint8Array): Map<number, number> {
  const out = new Map<number, number>();
  for (const s of Y.decodeUpdate(update).structs) {
    const end = s.id.clock + s.length;
    if ((out.get(s.id.client) ?? 0) < end) out.set(s.id.client, end);
  }
  return out;
}

/**
 * Native half of the editor bridge. The app's Y.Doc stays the source of truth; the
 * WebView editor gets a replica:
 *   editor ready  -> send it exactly what it is missing (diff against its state vector)
 *   app update    -> forwarded only when it touches this note, as a diff against what
 *                    the editor already holds (typing elsewhere in the group costs it nothing)
 *   editor update -> apply here with origin 'editor' (then storage + network pick it up)
 *   presence      -> other people's carets flow in, my caret flows out through awareness
 */
export function useEditorBridge(session: GroupSession | undefined, noteId: string, ref: RefObject<NoteEditorRef | null>) {
  const ready = useRef(false);
  const edited = useRef(false);
  const lastTouch = useRef(0);
  const lastVersion = useRef(0);
  /** What the editor's replica holds, per client. */
  const editorClocks = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    if (!session) return;
    const { doc, awareness } = session;
    lastVersion.current = Date.now();
    edited.current = false;
    session.setPresence({ noteId, cursor: null });

    const onTransaction = (tr: Y.Transaction) => {
      if (tr.origin === 'editor' || !ready.current || !touchesNote(doc, tr, noteId)) return;
      // Diff against the editor's clocks: includes anything it skipped before, so its replica never has gaps.
      const diff = Y.encodeStateAsUpdate(doc, Y.encodeStateVector(editorClocks.current));
      editorClocks.current = Y.decodeStateVector(Y.encodeStateVector(doc));
      ref.current?.applyUpdate(toBase64(diff));
    };
    const onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }) => {
      if (!ready.current) return;
      const changed = [...added, ...updated, ...removed].filter((id) => id !== doc.clientID);
      if (changed.length) ref.current?.applyAwareness(toBase64(encodeAwarenessUpdate(awareness, changed)));
    };
    doc.on('afterTransaction', onTransaction);
    awareness.on('update', onAwareness);
    return () => {
      doc.off('afterTransaction', onTransaction);
      awareness.off('update', onAwareness);
      ready.current = false;
      session.setPresence({ noteId: null, cursor: null });
      const p = session.profile();
      // "New note" then back: don't leave an empty Untitled behind (unless a classmate is in it).
      const othersHere = session.presence().some((x) => x.noteId === noteId);
      if (!othersHere && dropIfEmpty(doc, noteId, p.id)) return;
      if (edited.current) saveVersion(doc, { noteId, by: p.id, byName: p.name });
    };
  }, [session, noteId, ref]);

  const onReady = useCallback(
    async (stateVector: string) => {
      if (!session) return;
      ready.current = true;
      // The first load sends the group doc once (the WebView starts empty); after that only diffs.
      const diff = Y.encodeStateAsUpdate(session.doc, fromBase64(stateVector));
      editorClocks.current = Y.decodeStateVector(Y.encodeStateVector(session.doc));
      ref.current?.applyUpdate(toBase64(diff));
      const others = [...session.awareness.getStates().keys()].filter((id) => id !== session.doc.clientID);
      if (others.length) ref.current?.applyAwareness(toBase64(encodeAwarenessUpdate(session.awareness, others)));
    },
    [session, ref],
  );

  const onLocalUpdate = useCallback(
    async (update: string) => {
      if (!session) return;
      const bytes = fromBase64(update);
      Y.applyUpdate(session.doc, bytes, 'editor');
      for (const [client, clock] of clocksIn(bytes)) {
        if ((editorClocks.current.get(client) ?? 0) < clock) editorClocks.current.set(client, clock);
      }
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
