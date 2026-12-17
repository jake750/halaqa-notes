import { lazy } from 'react';

// Web: Tiptap, KaTeX and highlight.js are most of the bundle and only the note screen needs
// them, so they load as their own chunk when a note opens instead of before the first paint.
export const NoteEditorView = lazy(() => import('./NoteEditor'));
