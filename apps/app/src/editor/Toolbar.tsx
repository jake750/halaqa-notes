import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import {
  Bold,
  ChevronRight,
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
} from './icons';
import type { EditorStrings, ToolKey } from './NoteEditor';

/** In the order they are offered. '' is plain text. */
const LANGUAGES: Record<string, string> = {
  python: 'Python',
  java: 'Java',
  c: 'C',
  cpp: 'C++',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  sql: 'SQL',
  xml: 'HTML',
  css: 'CSS',
  json: 'JSON',
  bash: 'Bash',
};

/** Set here and not in editor.css: the CSS build keeps only the -webkit- name, which Chrome ignores. */
const GLASS: CSSProperties = { backdropFilter: 'blur(20px) saturate(170%)' };

interface Props {
  editor: Editor;
  strings: EditorStrings;
  onMakeCard: () => void;
  onImage: () => void;
  onMath: () => void;
}

export function Toolbar({ editor, strings, onMakeCard, onImage, onMath }: Props) {
  // Asked after every change, but the toolbar is drawn again only when an answer is different.
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { from, to, empty } = e.state.selection;
      const can = e.can();
      return {
        selected: !empty && e.state.doc.textBetween(from, to).trim().length > 0,
        undo: can.undo(),
        redo: can.redo(),
        h1: e.isActive('heading', { level: 1 }),
        h2: e.isActive('heading', { level: 2 }),
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        strike: e.isActive('strike'),
        mark: e.isActive('highlight'),
        bullet: e.isActive('bulletList'),
        ordered: e.isActive('orderedList'),
        task: e.isActive('taskList'),
        quote: e.isActive('blockquote'),
        code: e.isActive('codeBlock'),
        language: String(e.getAttributes('codeBlock').language ?? ''),
      };
    },
  });
  const chain = () => editor.chain().focus();
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    // scrollLeft is negative in RTL; the distance from the start is what matters.
    const from = Math.abs(el.scrollLeft);
    const next = { start: from > 4, end: from + el.clientWidth < el.scrollWidth - 4 };
    setEdges((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const tools = strings.tools;
  const items: { key: ToolKey; icon: ReactNode; active?: boolean; run: () => void; disabled?: boolean; sep?: boolean }[] = [
    { key: 'undo', icon: <Undo2 />, run: () => chain().undo().run(), disabled: !s.undo },
    { key: 'redo', icon: <Redo2 />, run: () => chain().redo().run(), disabled: !s.redo, sep: true },
    { key: 'h1', icon: <Heading1 />, active: s.h1, run: () => chain().toggleHeading({ level: 1 }).run() },
    { key: 'h2', icon: <Heading2 />, active: s.h2, run: () => chain().toggleHeading({ level: 2 }).run(), sep: true },
    { key: 'bold', icon: <Bold />, active: s.bold, run: () => chain().toggleBold().run() },
    { key: 'italic', icon: <Italic />, active: s.italic, run: () => chain().toggleItalic().run() },
    { key: 'strike', icon: <Strikethrough />, active: s.strike, run: () => chain().toggleStrike().run() },
    { key: 'mark', icon: <Highlighter />, active: s.mark, run: () => chain().toggleHighlight().run(), sep: true },
    { key: 'bullet', icon: <List />, active: s.bullet, run: () => chain().toggleBulletList().run() },
    { key: 'ordered', icon: <ListOrdered />, active: s.ordered, run: () => chain().toggleOrderedList().run() },
    { key: 'task', icon: <ListChecks />, active: s.task, run: () => chain().toggleTaskList().run(), sep: true },
    { key: 'quote', icon: <Quote />, active: s.quote, run: () => chain().toggleBlockquote().run() },
    { key: 'code', icon: <Code2 />, active: s.code, run: () => chain().toggleCodeBlock().run() },
    { key: 'math', icon: <Sigma />, run: onMath },
    { key: 'image', icon: <ImagePlus />, run: onImage },
    { key: 'hr', icon: <Minus />, run: () => chain().setHorizontalRule().run() },
  ];
  const known = s.language in LANGUAGES ? s.language : '';

  return (
    <div className="hq-toolbar-wrap" role="toolbar" aria-label={tools.toolbar}>
      <div className="hq-toolbar">
        <button
          type="button"
          className={`hq-card-btn ${s.selected ? 'is-on' : ''}`}
          aria-hidden={!s.selected}
          tabIndex={s.selected ? 0 : -1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onMakeCard}
        >
          <Sparkles aria-hidden />
          <span>{strings.makeCard}</span>
        </button>
        {s.code ? (
          <select
            className="hq-language"
            aria-label={tools.language}
            value={known}
            onChange={(e) => chain().updateAttributes('codeBlock', { language: e.target.value || 'plaintext' }).run()}
          >
            <option value="">{tools.plainText}</option>
            {Object.entries(LANGUAGES).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        ) : null}
        <div ref={scroller} className={`hq-tools ${edges.start ? 'fade-start' : ''} ${edges.end ? 'fade-end' : ''}`} style={GLASS} onScroll={measure}>
          {items.map((it) => (
            <span key={it.key} className="hq-tool-slot">
              <button
                type="button"
                className={`hq-tool ${it.active ? 'is-active' : ''}`}
                aria-label={tools[it.key]}
                title={tools[it.key]}
                aria-pressed={it.active}
                disabled={it.disabled}
                // Keeps the caret (and Android's keyboard) where they are.
                onMouseDown={(e) => e.preventDefault()}
                onClick={it.run}
              >
                {it.icon}
              </button>
              {it.sep ? <span className="hq-sep" aria-hidden /> : null}
            </span>
          ))}
        </div>
        {edges.start || edges.end ? (
          <button
            type="button"
            className={`hq-more ${edges.end ? '' : 'is-back'}`}
            aria-label={tools.more}
            title={tools.more}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const el = scroller.current;
              if (!el) return;
              const dir = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
              // Ahead while there is more to see, then back to the start.
              if (edges.end) el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: 'smooth' });
              else el.scrollTo({ left: 0, behavior: 'smooth' });
            }}
          >
            <ChevronRight aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}
