import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { applyTextDiff } from '@halaqa/core/bridge';
import { shiftCaret } from './logic';

interface Props {
  doc: Y.Doc;
  noteId: string;
  placeholder: string;
  editable: boolean;
  /** Enter or the down arrow: go on to the note's text. */
  onLeave: () => void;
}

function titleOf(doc: Y.Doc, noteId: string): Y.Text | null {
  const title = doc.getMap<Y.Map<unknown>>('notes').get(noteId)?.get('title');
  return title instanceof Y.Text ? title : null;
}

/** Title lives in a Y.Text next to the body, so concurrent title edits merge too. */
export function TitleField({ doc, noteId, placeholder, editable, onLeave }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState('');
  /** What the field shows, and where the caret goes once a classmate's change is on screen. */
  const shown = useRef('');
  const caret = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    let first = true;
    const sync = () => {
      const title = titleOf(doc, noteId);
      if (!title) return;
      const next = title.toString();
      const el = ref.current;
      if (next !== shown.current) {
        if (el && document.activeElement === el) {
          caret.current = { start: shiftCaret(shown.current, next, el.selectionStart), end: shiftCaret(shown.current, next, el.selectionEnd) };
        }
        shown.current = next;
        setValue(next);
      }
      if (first) {
        first = false;
        // A brand-new note: start typing right away.
        const body = doc.getXmlFragment(`note:${noteId}`);
        if (editable && !next && (body.length === 0 || body.toString() === '<paragraph></paragraph>')) el?.focus({ preventScroll: true });
      }
    };
    sync();
    doc.on('update', sync);
    return () => doc.off('update', sync);
  }, [doc, noteId, editable]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (caret.current) el.setSelectionRange(caret.current.start, caret.current.end);
    caret.current = null;
  }, [value]);

  // Grows with the text, and again when the page gets narrower (rotation, resized window).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = -1;
    const fit = () => {
      el.style.height = '0px';
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [value]);

  return (
    <textarea
      ref={ref}
      className="hq-title"
      dir="auto"
      rows={1}
      value={value}
      placeholder={placeholder}
      aria-label={placeholder}
      readOnly={!editable}
      enterKeyHint="next"
      onChange={(e) => {
        const next = e.target.value.replace(/\s*\n\s*/g, ' ');
        shown.current = next;
        setValue(next);
        const title = titleOf(doc, noteId);
        if (title) applyTextDiff(title, next);
      }}
      onKeyDown={(e) => {
        // Enter also confirms a word in a Chinese, Japanese or Korean keyboard.
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === value.length)) {
          e.preventDefault();
          onLeave();
        }
      }}
    />
  );
}
