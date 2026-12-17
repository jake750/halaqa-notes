import { useCallback, useEffect, useRef, type RefObject } from 'react';
import * as Y from 'yjs';
import { encodeAwarenessUpdate } from 'y-protocols/awareness';
import { fromBase64, saveVersion, toBase64, touchNote } from '@halaqa/core';
import type { NoteEditorRef } from '../editor/NoteEditor';
import { getStore, type GroupSession } from '../data/store';

const VERSION_EVERY_MS = 10 * 60_000;
const TOUCH_EVERY_MS = 4_000;

/**
 * Native half of the editor bridge. The app's Y.Doc stays the source of truth; the
 * WebView editor gets a replica:
 *   editor ready  -> send it exactly what it is missing (diff against its state vector)
 *   app update    -> forward to the editor (unless it came from the editor)
 *   editor update -> apply here with origin 'editor' (then storage + network pick it up)
 *   presence      -> other people's carets flow in, my caret flows out through awareness
 */
export function useEditorBridge(session: GroupSession | undefined, noteId: string, ref: RefObject<NoteEditorRef | null>) {
  const ready = useRef(false);
  const edited = useRef(false);
  const lastTouch = useRef(0);
  const lastVersion = useRef(0);

  useEffect(() => {
    if (!session) return;
    const { doc, awareness } = session;
    lastVersion.current = Date.now();
    session.setPresence({ noteId, cursor: null });

    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'editor' || !ready.current) return;
      ref.current?.applyUpdate(toBase64(update));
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
      if (edited.current) {
        const p = getStore().profile;
        saveVersion(doc, { noteId, by: p.id, byName: p.name });
      }
    };
  }, [session, noteId, ref]);

  const onReady = useCallback(
    async (stateVector: string) => {
      if (!session) return;
      ready.current = true;
      const diff = Y.encodeStateAsUpdate(session.doc, fromBase64(stateVector));
      ref.current?.applyUpdate(toBase64(diff));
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
      const now = Date.now();
      const p = getStore().profile;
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
