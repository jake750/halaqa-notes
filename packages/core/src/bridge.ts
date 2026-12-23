/**
 * Messages between the native app (which owns the Y.Doc, storage and network) and the
 * editor running in a DOM component (WebView on Android, inline on web). The editor
 * keeps a replica doc; both sides exchange Yjs updates as base64, so the editor never
 * talks to the network or disk itself.
 */

export interface EditorUser {
  id: string;
  name: string;
  color: string;
}

export interface EditorPalette {
  scheme: 'light' | 'dark';
  text: string;
  textMuted: string;
  background: string;
  surface: string;
  border: string;
  accent: string;
  /** Text on the accent colour. */
  accentText: string;
  accentSoft: string;
  highlight: string;
}

export interface SelectionInfo {
  text: string;
  /** surrounding block text, used as the card's context quote */
  context: string;
  /** where the selected text starts inside `context`, so the right occurrence becomes the blank */
  offset?: number;
  empty: boolean;
}

export type EditorCommand =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'quote'
  | 'codeBlock'
  | 'math'
  | 'divider'
  | 'undo'
  | 'redo'
  | 'highlight';

export interface EditorState {
  active: Partial<Record<EditorCommand, boolean>>;
  canUndo: boolean;
  canRedo: boolean;
  focused: boolean;
  words: number;
}
