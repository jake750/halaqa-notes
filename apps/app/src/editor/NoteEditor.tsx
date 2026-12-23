'use dom';

import './editor.css';
import './katex.css';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react';
import { Extension, type Editor, type MappablePosition } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { Collaboration } from '@tiptap/extension-collaboration';
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Image } from '@tiptap/extension-image';
import { Highlight } from '@tiptap/extension-highlight';
import { Mathematics } from '@tiptap/extension-mathematics';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { Placeholder } from '@tiptap/extensions';
import { createLowlight } from 'lowlight';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import python from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate } from 'y-protocols/awareness';
import { useDOMImperativeHandle, type DOMImperativeFactory } from 'expo/dom';
import type { EditorPalette, EditorUser, SelectionInfo } from '@halaqa/core/bridge';
import { fromBase64, inkOn, toBase64 } from '@halaqa/core/bridge';
import { blockDirections, safeImage, selectionInfo } from './logic';
import { imageFiles } from './image-files';
import { KATEX, MathPanel, type MathEdit } from './MathPanel';
import { Outbox } from './outbox';
import { TitleField } from './TitleField';
import { Toolbar } from './Toolbar';

export interface NoteEditorRef extends DOMImperativeFactory {
  // Arguments cross the native/WebView bridge as JSON, hence the loose signatures.
  applyUpdate(...args: unknown[]): void;
  applyAwareness(...args: unknown[]): void;
  insertImage(...args: unknown[]): void;
  markCard(): void;
}

interface Props {
  ref: Ref<NoteEditorRef>;
  noteId: string;
  user: EditorUser;
  palette: EditorPalette;
  editable: boolean;
  strings: EditorStrings;
  /** Interface direction: empty lines, the placeholder and the toolbar follow it; text blocks follow their own first letter. */
  rtl?: boolean;
  onReady: (stateVector: string) => Promise<void>;
  onLocalUpdate: (update: string) => Promise<void>;
  onCursor: (cursor: string | null) => Promise<void>;
  onMakeCard: (selection: SelectionInfo) => Promise<void>;
  onRequestImage: () => Promise<void>;
  /** A pasted or dropped picture could not be read. */
  onImageFailed: () => Promise<void>;
  dom?: import('expo/dom').DOMProps;
}

// The languages students paste most; lowlight's `common` set alone was ~300 KB of the bundle.
const lowlight = createLowlight({ bash, c, cpp, css, java, javascript, json, python, sql, typescript, xml });

export type ToolKey = 'undo' | 'redo' | 'h1' | 'h2' | 'bold' | 'italic' | 'strike' | 'mark' | 'bullet' | 'ordered' | 'task' | 'quote' | 'code' | 'math' | 'image' | 'hr';

export interface EditorStrings {
  untitled: string;
  placeholder: string;
  makeCard: string;
  heading: string;
  done: string;
  cancel: string;
  guest: string;
  mathHint: string;
  mathError: string;
  tools: Record<ToolKey | 'toolbar' | 'more' | 'editMath' | 'deleteMath' | 'language' | 'plainText', string>;
}

const HEX = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#6B7280';
/** Room kept between the caret and the floating toolbar when typing scrolls the page. */
const CARET_ROOM = { top: 24, right: 0, bottom: 120, left: 0 };

/** Pictures from outside show their description instead (see safeImage), and pasting one leaves it out. */
const NoteImage = Image.extend({
  parseHTML: () => [{ tag: 'img[src^="data:image/"]' }],
  renderHTML({ HTMLAttributes }) {
    return ['img', { ...HTMLAttributes, src: safeImage(HTMLAttributes.src), loading: 'lazy', decoding: 'async' }];
  },
});

/** Awareness comes from other devices: only a 6-digit hex colour and a short name get into the page. */
function caretUser(u: Record<string, unknown>, guest: string): { id: string; name: string; color: string } {
  const color = typeof u.color === 'string' && HEX.test(u.color) ? u.color : FALLBACK_COLOR;
  const name = (typeof u.name === 'string' ? u.name : '').trim().slice(0, 40) || guest;
  return { id: typeof u.id === 'string' ? u.id.slice(0, 64) : '', name, color };
}

function paintCaret(caret: HTMLElement, u: { color: string }) {
  caret.style.setProperty('--caret', u.color);
  caret.style.setProperty('--caret-ink', inkOn(u.color));
}

/**
 * ProseMirror keeps a caret widget's DOM while its key (the client) is the same, so a
 * new name or colour would never show. Update the live carets in place instead.
 */
function refreshCarets(root: HTMLElement | null, awareness: Awareness, guest: string) {
  if (!root?.querySelector('.hq-caret')) return;
  awareness.getStates().forEach((state) => {
    const raw = (state as { user?: Record<string, unknown> }).user;
    if (!raw) return;
    const u = caretUser(raw, guest);
    if (!u.id) return;
    root.querySelectorAll<HTMLElement>(`.hq-caret[data-user="${CSS.escape(u.id)}"]`).forEach((caret) => {
      paintCaret(caret, u);
      const label = caret.querySelector('.hq-caret-label');
      if (label && label.textContent !== u.name) label.textContent = u.name;
    });
  });
  // A name that would run off the page opens towards the middle instead.
  const page = root.getBoundingClientRect();
  root.querySelectorAll<HTMLElement>('.hq-caret').forEach((caret) => {
    const label = caret.querySelector<HTMLElement>('.hq-caret-label');
    if (!label) return;
    const x = caret.getBoundingClientRect().left - page.left;
    label.classList.toggle('opens-left', x + label.offsetWidth > page.width - 4);
  });
}

const remember = (e: Editor, from: number, to: number) => ({ from: e.utils.createMappablePosition(from), to: e.utils.createMappablePosition(to) });

export default function NoteEditor(props: Props) {
  const { noteId, user, palette, editable, strings, rtl } = props;
  const callbacks = useRef(props);
  useLayoutEffect(() => {
    callbacks.current = props;
  });
  const root = useRef<HTMLDivElement>(null);

  // Replica of the group doc. The native side owns storage and network; this copy
  // only exists so ProseMirror can bind to it. gc stays off like everywhere else.
  const { doc, awareness } = useMemo(() => {
    const d = new Y.Doc({ gc: false });
    return { doc: d, awareness: new Awareness(d) };
  }, []);

  const outbox = useRef<Outbox | null>(null);
  // In a layout effect, so what is waiting goes out before the note screen says goodbye to the note.
  useLayoutEffect(() => {
    const box = new Outbox({
      update: (update) => void callbacks.current.onLocalUpdate(toBase64(update)),
      caret: (caret) => void callbacks.current.onCursor(caret),
    });
    outbox.current = box;
    const flush = () => box.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
      flush();
    };
  }, []);

  useEffect(() => {
    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'native') return;
      outbox.current?.addUpdate(update);
    };
    doc.on('update', onUpdate);
    const onAwareness = ({ added, updated }: { added: number[]; updated: number[] }, origin: unknown) => {
      if (origin === 'native') return;
      if (![...added, ...updated].includes(doc.clientID)) return;
      const cursor = (awareness.getLocalState() as { cursor?: unknown } | null)?.cursor;
      outbox.current?.setCaret(cursor ? JSON.stringify(cursor) : null);
    };
    awareness.on('update', onAwareness);
    void callbacks.current.onReady(toBase64(Y.encodeStateVector(doc)));
    return () => {
      doc.off('update', onUpdate);
      awareness.off('update', onAwareness);
    };
  }, [doc, awareness]);

  const [math, setMath] = useState<(MathEdit & { from: number; to: number }) | null>(null);
  /** Places in the note to come back to. They move with the text while classmates keep typing. */
  const cardMark = useRef<{ from: MappablePosition; to: MappablePosition } | null>(null);
  const mathAt = useRef<{ from: MappablePosition; to: MappablePosition } | null>(null);
  const frame = useRef(0);
  const refresh = useRef(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => refreshCarets(root.current, awareness, callbacks.current.strings.guest));
  });
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const editor = useEditor(
    {
      editable,
      textDirection: 'auto',
      immediatelyRender: true,
      editorProps: {
        attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': strings.placeholder },
        scrollThreshold: CARET_ROOM,
        scrollMargin: CARET_ROOM,
      },
      extensions: [
        StarterKit.configure({ undoRedo: false, codeBlock: false, link: false, heading: { levels: [1, 2, 3] } }),
        Collaboration.configure({ document: doc, field: `note:${noteId}` }),
        CollaborationCaret.configure({
          provider: { awareness },
          user: { name: user.name, color: user.color },
          render: (raw: Record<string, unknown>) => {
            const u = caretUser(raw, strings.guest);
            const caret = document.createElement('span');
            caret.className = 'hq-caret';
            caret.dataset.user = u.id;
            paintCaret(caret, u);
            const label = document.createElement('span');
            label.className = 'hq-caret-label';
            label.dir = 'auto';
            label.textContent = u.name;
            caret.append(label);
            return caret;
          },
          selectionRender: (raw: Record<string, unknown>) => ({
            nodeName: 'span',
            class: 'hq-remote-selection',
            style: `--caret: ${caretUser(raw, '').color}`,
          }),
        }),
        TaskList,
        TaskItem.configure({ nested: true, a11y: { checkboxLabel: (node) => node.textContent || strings.tools.task } }),
        NoteImage.configure({ allowBase64: true }),
        // Runs later, on a paste or a drop.
        // eslint-disable-next-line react-hooks/refs
        imageFiles(() => void callbacks.current.onImageFailed()),
        Highlight,
        CodeBlockLowlight.configure({ lowlight, defaultLanguage: 'plaintext' }),
        Mathematics.configure({
          katexOptions: KATEX,
          inlineOptions: { onClick: (node, pos) => editable && setMath({ latex: String(node.attrs.latex ?? ''), kind: 'inline', isNew: false, from: pos, to: pos + 1 }) },
          blockOptions: { onClick: (node, pos) => editable && setMath({ latex: String(node.attrs.latex ?? ''), kind: 'block', isNew: false, from: pos, to: pos + 1 }) },
        }),
        Placeholder.configure({
          placeholder: ({ node }) => (node.type.name === 'heading' ? strings.heading : strings.placeholder),
        }),
        Extension.create({ name: 'blockDirections', addProseMirrorPlugins: () => [blockDirections(rtl ? 'rtl' : 'ltr')] }),
      ],
      onTransaction: ({ editor: e, transaction }) => {
        if (!transaction.docChanged) return;
        for (const place of [cardMark.current, mathAt.current]) {
          if (!place) continue;
          place.from = e.utils.getUpdatedPosition(place.from, transaction).position;
          place.to = e.utils.getUpdatedPosition(place.to, transaction).position;
        }
        refresh.current();
      },
    },
    [noteId],
  );

  useLayoutEffect(() => {
    mathAt.current = editor && math ? remember(editor, math.from, math.to) : null;
  }, [editor, math]);

  function newMath() {
    if (!editor) return;
    const { from, to, $from } = editor.state.selection;
    const emptyLine = $from.parent.isTextblock && $from.parent.content.size === 0;
    setMath({ latex: editor.state.doc.textBetween(from, to), kind: emptyLine ? 'block' : 'inline', isNew: true, from, to });
  }

  function finishMath(latex: string | null) {
    const at = mathAt.current;
    const edit = math;
    setMath(null);
    if (!editor || !at || !edit) return;
    const from = at.from.position;
    if (latex === null) return void editor.commands.focus();
    if (edit.isNew) {
      if (!latex) return;
      const to = Math.max(from, at.to.position);
      const type = edit.kind === 'block' ? 'blockMath' : 'inlineMath';
      editor.chain().insertContentAt({ from, to }, { type, attrs: { latex } }).focus().run();
      return;
    }
    // Someone may have deleted the formula while the panel was open.
    const node = editor.state.doc.nodeAt(from);
    if (node?.type.name !== (edit.kind === 'block' ? 'blockMath' : 'inlineMath')) return;
    if (!latex) editor.chain().deleteRange({ from, to: from + node.nodeSize }).focus().run();
    else if (edit.kind === 'block') editor.chain().updateBlockMath({ latex, pos: from }).focus().run();
    else editor.chain().updateInlineMath({ latex, pos: from }).focus().run();
  }

  useDOMImperativeHandle(
    // Expo's documented way to expose methods to native: the ref arrives as a prop.
    props.ref,
    () => ({
      applyUpdate(b64: unknown) {
        Y.applyUpdate(doc, fromBase64(String(b64)), 'native');
      },
      applyAwareness(b64: unknown) {
        applyAwarenessUpdate(awareness, fromBase64(String(b64)), 'native');
        refresh.current();
      },
      insertImage(src: unknown, alt: unknown) {
        editor?.chain().focus().setImage({ src: String(src), alt: String(alt ?? '') }).run();
      },
      markCard() {
        const place = cardMark.current;
        cardMark.current = null;
        if (!editor || !place) return;
        const [from, to] = [place.from.position, place.to.position];
        if (from < to) editor.chain().setTextSelection({ from, to }).setHighlight().run();
      },
    }),
    [doc, awareness, editor],
  );

  return (
    <div
      ref={root}
      className="hq-root"
      dir={rtl ? 'rtl' : 'ltr'}
      lang={rtl ? 'ar' : 'en'}
      style={paletteVars(palette)}
      data-scheme={palette.scheme}
      // A file let go beside the text must not open in place of the app.
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
    >
      <main className="hq-page">
        <TitleField doc={doc} noteId={noteId} placeholder={strings.untitled} editable={editable} onLeave={() => editor?.commands.focus('start')} />
        <EditorContent editor={editor} className="hq-content" />
        {/* The empty space under a short note is part of the page: clicking it goes on writing. */}
        <div className="hq-bottom-space" onClick={() => editable && editor?.commands.focus('end')} />
      </main>
      {editable && editor ? (
        <Toolbar
          editor={editor}
          strings={strings}
          onMakeCard={() => {
            const info = selectionInfo(editor.state);
            if (info.empty) return;
            const { from, to } = editor.state.selection;
            cardMark.current = remember(editor, from, to);
            void callbacks.current.onMakeCard(info);
          }}
          onImage={() => void callbacks.current.onRequestImage()}
          onMath={newMath}
        />
      ) : null}
      {math && editor ? <MathPanel edit={math} strings={strings} onClose={finishMath} /> : null}
    </div>
  );
}

function paletteVars(p: EditorPalette): CSSProperties {
  return {
    ['--text' as string]: p.text,
    ['--muted' as string]: p.textMuted,
    ['--bg' as string]: p.background,
    ['--surface' as string]: p.surface,
    ['--border' as string]: p.border,
    ['--accent' as string]: p.accent,
    ['--accent-text' as string]: p.accentText,
    ['--accent-soft' as string]: p.accentSoft,
    ['--highlight' as string]: p.highlight,
    colorScheme: p.scheme,
  };
}
