'use dom';

import './editor.css';
import './katex.css';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { Collaboration } from '@tiptap/extension-collaboration';
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Image } from '@tiptap/extension-image';
import { Highlight } from '@tiptap/extension-highlight';
import { Mathematics } from '@tiptap/extension-mathematics';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { Placeholder } from '@tiptap/extensions';
import { common, createLowlight } from 'lowlight';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate } from 'y-protocols/awareness';
import { useDOMImperativeHandle, type DOMImperativeFactory } from 'expo/dom';
import {
  Bold,
  Code2,
  Heading1,
  Heading2,
  Highlighter,
  ImagePlus,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Sigma,
  Sparkles,
  Strikethrough,
  Undo2,
} from 'lucide-react';
import type { EditorPalette, EditorUser, SelectionInfo } from '@halaqa/core/bridge';
import { applyTextDiff, fromBase64, toBase64 } from '@halaqa/core/bridge';

export interface NoteEditorRef extends DOMImperativeFactory {
  // Arguments cross the native/WebView bridge as JSON, hence the loose signatures.
  applyUpdate(...args: unknown[]): void;
  applyAwareness(...args: unknown[]): void;
  insertImage(...args: unknown[]): void;
  markCard(): void;
  focusEnd(): void;
}

interface Props {
  ref: Ref<NoteEditorRef>;
  noteId: string;
  user: EditorUser;
  palette: EditorPalette;
  editable: boolean;
  strings: { untitled: string; placeholder: string; makeCard: string; heading: string; done: string; mathHint: string };
  onReady: (stateVector: string) => Promise<void>;
  onLocalUpdate: (update: string) => Promise<void>;
  onCursor: (cursor: string | null) => Promise<void>;
  onMakeCard: (selection: SelectionInfo) => Promise<void>;
  onRequestImage: () => Promise<void>;
  dom?: import('expo/dom').DOMProps;
}

const lowlight = createLowlight(common);

export default function NoteEditor(props: Props) {
  const { noteId, user, palette, editable, strings } = props;
  const callbacks = useRef(props);
  useLayoutEffect(() => {
    callbacks.current = props;
  });

  // Replica of the group doc. The native side owns storage and network; this copy
  // only exists so ProseMirror can bind to it. gc stays off like everywhere else.
  const { doc, awareness } = useMemo(() => {
    const d = new Y.Doc({ gc: false });
    return { doc: d, awareness: new Awareness(d) };
  }, []);

  useEffect(() => {
    const onUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === 'native') return;
      void callbacks.current.onLocalUpdate(toBase64(update));
    };
    doc.on('update', onUpdate);
    const onAwareness = ({ added, updated }: { added: number[]; updated: number[] }, origin: unknown) => {
      if (origin === 'native') return;
      if (![...added, ...updated].includes(doc.clientID)) return;
      const cursor = (awareness.getLocalState() as { cursor?: unknown } | null)?.cursor;
      void callbacks.current.onCursor(cursor ? JSON.stringify(cursor) : null);
    };
    awareness.on('update', onAwareness);
    void callbacks.current.onReady(toBase64(Y.encodeStateVector(doc)));
    return () => {
      doc.off('update', onUpdate);
      awareness.off('update', onAwareness);
    };
  }, [doc, awareness]);

  const [mathEdit, setMathEdit] = useState<{ pos: number; latex: string; kind: 'inline' | 'block' } | null>(null);
  const savedSelection = useRef<{ from: number; to: number } | null>(null);
  const [, setTick] = useState(0);

  const editor = useEditor(
    {
      editable,
      textDirection: 'auto',
      immediatelyRender: true,
      extensions: [
        StarterKit.configure({ undoRedo: false, codeBlock: false, link: false, heading: { levels: [1, 2, 3] } }),
        Collaboration.configure({ document: doc, field: `note:${noteId}` }),
        CollaborationCaret.configure({
          provider: { awareness },
          user: { name: user.name, color: user.color },
          render: (u: Record<string, unknown>) => {
            const caret = document.createElement('span');
            caret.className = 'hq-caret';
            caret.style.setProperty('--caret', String(u.color ?? '#888'));
            const label = document.createElement('span');
            label.className = 'hq-caret-label';
            label.textContent = String(u.name ?? '');
            caret.append(label);
            return caret;
          },
          selectionRender: (u: Record<string, unknown>) => ({
            nodeName: 'span',
            class: 'hq-remote-selection',
            style: `background-color: ${String(u.color ?? '#888')}33`,
          }),
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Image.configure({ allowBase64: true }),
        Highlight,
        CodeBlockLowlight.configure({ lowlight, defaultLanguage: 'plaintext' }),
        Mathematics.configure({
          katexOptions: { throwOnError: false },
          inlineOptions: { onClick: (node, pos) => setMathEdit({ pos, latex: String(node.attrs.latex ?? ''), kind: 'inline' }) },
          blockOptions: { onClick: (node, pos) => setMathEdit({ pos, latex: String(node.attrs.latex ?? ''), kind: 'block' }) },
        }),
        Placeholder.configure({
          placeholder: ({ node }) => (node.type.name === 'heading' ? strings.heading : strings.placeholder),
        }),
      ],
      onSelectionUpdate: () => setTick((n) => n + 1),
      onTransaction: () => setTick((n) => n + 1),
    },
    [noteId],
  );

  useDOMImperativeHandle(
    // Expo's documented way to expose methods to native: the ref arrives as a prop.
    // eslint-disable-next-line react-hooks/refs
    props.ref,
    () => ({
      applyUpdate(b64: unknown) {
        Y.applyUpdate(doc, fromBase64(String(b64)), 'native');
      },
      applyAwareness(b64: unknown) {
        applyAwarenessUpdate(awareness, fromBase64(String(b64)), 'native');
      },
      insertImage(src: unknown, alt: unknown) {
        editor?.chain().focus().setImage({ src: String(src), alt: String(alt ?? '') }).run();
      },
      markCard() {
        const sel = savedSelection.current;
        if (!editor || !sel) return;
        editor.chain().setTextSelection(sel).setHighlight().run();
        savedSelection.current = null;
      },
      focusEnd() {
        editor?.commands.focus('end');
      },
    }),
    [doc, awareness, editor],
  );

  return (
    <div className="hq-root" style={paletteVars(palette)} data-scheme={palette.scheme}>
      <main className="hq-page">
        <TitleField doc={doc} noteId={noteId} placeholder={strings.untitled} editable={editable} />
        <EditorContent editor={editor} className="hq-content" />
        <div className="hq-bottom-space" />
      </main>
      {editable && editor ? (
        <Toolbar
          editor={editor}
          strings={strings}
          onMakeCard={() => {
            const info = selectionInfo(editor);
            if (info.empty) return;
            savedSelection.current = { from: editor.state.selection.from, to: editor.state.selection.to };
            void callbacks.current.onMakeCard(info);
          }}
          onImage={() => void callbacks.current.onRequestImage()}
          onMath={() => {
            const { empty } = editor.state.selection;
            const latex = empty ? 'E = mc^2' : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to);
            const isEmptyBlock = editor.state.selection.$from.parent.content.size === 0;
            if (isEmptyBlock) editor.chain().focus().insertBlockMath({ latex }).run();
            else editor.chain().focus().insertInlineMath({ latex }).run();
          }}
        />
      ) : null}
      {mathEdit && editor ? (
        <MathPanel
          initial={mathEdit.latex}
          hint={strings.mathHint}
          done={strings.done}
          onClose={(latex) => {
            if (latex != null) {
              if (mathEdit.kind === 'inline') editor.chain().setNodeSelection(mathEdit.pos).updateInlineMath({ latex }).focus().run();
              else editor.chain().setNodeSelection(mathEdit.pos).updateBlockMath({ latex }).focus().run();
            }
            setMathEdit(null);
          }}
        />
      ) : null}
    </div>
  );
}

function selectionInfo(editor: Editor): SelectionInfo {
  const { from, to, empty, $from } = editor.state.selection;
  const text = editor.state.doc.textBetween(from, to, ' ').trim();
  return { text, context: $from.parent.textContent.trim(), empty: empty || text.length === 0 };
}

function paletteVars(p: EditorPalette): React.CSSProperties {
  return {
    ['--text' as string]: p.text,
    ['--muted' as string]: p.textMuted,
    ['--bg' as string]: p.background,
    ['--surface' as string]: p.surface,
    ['--border' as string]: p.border,
    ['--accent' as string]: p.accent,
    ['--accent-soft' as string]: p.accentSoft,
    ['--highlight' as string]: p.highlight,
    colorScheme: p.scheme,
  };
}

/** Title lives in a Y.Text next to the body, so concurrent title edits merge too. */
function TitleField({ doc, noteId, placeholder, editable }: { doc: Y.Doc; noteId: string; placeholder: string; editable: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState('');
  const titleText = () => {
    const note = doc.getMap<Y.Map<unknown>>('notes').get(noteId);
    const t = note?.get('title');
    return t instanceof Y.Text ? t : null;
  };
  useEffect(() => {
    const sync = () => {
      const t = titleText();
      const next = t ? t.toString() : '';
      setValue((prev) => (prev === next ? prev : next));
    };
    sync();
    doc.on('update', sync);
    return () => doc.off('update', sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, noteId]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      className="hq-title"
      dir="auto"
      rows={1}
      value={value}
      placeholder={placeholder}
      readOnly={!editable}
      onChange={(e) => {
        const next = e.target.value.replace(/\n/g, ' ');
        setValue(next);
        const t = titleText();
        if (t) applyTextDiff(t, next);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          (document.querySelector('.hq-content .ProseMirror') as HTMLElement | null)?.focus();
        }
      }}
    />
  );
}

type ToolProps = { editor: Editor; strings: Props['strings']; onMakeCard: () => void; onImage: () => void; onMath: () => void };

function Toolbar({ editor, strings, onMakeCard, onImage, onMath }: ToolProps) {
  const hasSelection = !editor.state.selection.empty && editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to).trim().length > 0;
  const chain = () => editor.chain().focus();
  const can = editor.can();
  const items: { key: string; label: string; icon: React.ReactNode; active?: boolean; run: () => void; disabled?: boolean; sep?: boolean }[] = [
    { key: 'undo', label: 'Undo', icon: <Undo2 />, run: () => chain().undo().run(), disabled: !can.undo() },
    { key: 'redo', label: 'Redo', icon: <Redo2 />, run: () => chain().redo().run(), disabled: !can.redo(), sep: true },
    { key: 'h1', label: 'Heading 1', icon: <Heading1 />, active: editor.isActive('heading', { level: 1 }), run: () => chain().toggleHeading({ level: 1 }).run() },
    { key: 'h2', label: 'Heading 2', icon: <Heading2 />, active: editor.isActive('heading', { level: 2 }), run: () => chain().toggleHeading({ level: 2 }).run(), sep: true },
    { key: 'bold', label: 'Bold', icon: <Bold />, active: editor.isActive('bold'), run: () => chain().toggleBold().run() },
    { key: 'italic', label: 'Italic', icon: <Italic />, active: editor.isActive('italic'), run: () => chain().toggleItalic().run() },
    { key: 'strike', label: 'Strikethrough', icon: <Strikethrough />, active: editor.isActive('strike'), run: () => chain().toggleStrike().run() },
    { key: 'mark', label: 'Highlight', icon: <Highlighter />, active: editor.isActive('highlight'), run: () => chain().toggleHighlight().run(), sep: true },
    { key: 'bullet', label: 'Bulleted list', icon: <List />, active: editor.isActive('bulletList'), run: () => chain().toggleBulletList().run() },
    { key: 'ordered', label: 'Numbered list', icon: <ListOrdered />, active: editor.isActive('orderedList'), run: () => chain().toggleOrderedList().run() },
    { key: 'task', label: 'Checklist', icon: <ListChecks />, active: editor.isActive('taskList'), run: () => chain().toggleTaskList().run(), sep: true },
    { key: 'quote', label: 'Quote', icon: <Quote />, active: editor.isActive('blockquote'), run: () => chain().toggleBlockquote().run() },
    { key: 'code', label: 'Code block', icon: <Code2 />, active: editor.isActive('codeBlock'), run: () => chain().toggleCodeBlock().run() },
    { key: 'math', label: 'Math', icon: <Sigma />, run: onMath },
    { key: 'image', label: 'Image', icon: <ImagePlus />, run: onImage },
    { key: 'hr', label: 'Divider', icon: <Minus />, run: () => chain().setHorizontalRule().run() },
  ];
  return (
    <div className="hq-toolbar-wrap" role="toolbar" aria-label="Formatting">
      <div className="hq-toolbar">
        <button
          type="button"
          className={`hq-card-btn ${hasSelection ? 'is-on' : ''}`}
          aria-hidden={!hasSelection}
          tabIndex={hasSelection ? 0 : -1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onMakeCard}
        >
          <Sparkles aria-hidden />
          <span>{strings.makeCard}</span>
        </button>
        <div className="hq-tools">
          {items.map((it) => (
            <span key={it.key} className="hq-tool-slot">
              <button
                type="button"
                className={`hq-tool ${it.active ? 'is-active' : ''}`}
                aria-label={it.label}
                title={it.label}
                aria-pressed={it.active ?? undefined}
                disabled={it.disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={it.run}
              >
                {it.icon}
              </button>
              {it.sep ? <span className="hq-sep" aria-hidden /> : null}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function MathPanel({ initial, hint, done, onClose }: { initial: string; hint: string; done: string; onClose: (latex: string | null) => void }) {
  const [latex, setLatex] = useState(initial);
  return (
    <div className="hq-sheet-backdrop" onClick={() => onClose(null)}>
      <div className="hq-sheet" role="dialog" aria-label="Edit math" onClick={(e) => e.stopPropagation()}>
        <label className="hq-sheet-label" htmlFor="hq-latex">
          LaTeX
        </label>
        <textarea
          id="hq-latex"
          className="hq-latex"
          dir="ltr"
          autoFocus
          value={latex}
          onChange={(e) => setLatex(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose(null);
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onClose(latex);
          }}
        />
        <p className="hq-sheet-hint">{hint}</p>
        <button type="button" className="hq-primary" onClick={() => onClose(latex)}>
          {done}
        </button>
      </div>
    </div>
  );
}
