import { useEffect, useMemo, useRef, useState } from 'react';
import katex, { type KatexOptions } from 'katex';
import type { EditorStrings } from './NoteEditor';

/** A formula comes from the whole group: it can't run links or HTML, define endless macros or cover the page. */
export const KATEX: KatexOptions = { throwOnError: false, trust: false, strict: false, maxSize: 20, maxExpand: 300, errorColor: 'currentColor' };

export interface MathEdit {
  latex: string;
  kind: 'inline' | 'block';
  /** Not in the note yet. */
  isNew: boolean;
}

/** Writes or edits one formula, with a live preview. `null` leaves the note as it was, '' deletes the formula. */
export function MathPanel({ edit, strings, onClose }: { edit: MathEdit; strings: EditorStrings; onClose: (latex: string | null) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [latex, setLatex] = useState(edit.latex);
  const text = latex.trim();
  const preview = useMemo(() => {
    if (!text) return null;
    try {
      return { ok: true, html: katex.renderToString(text, { ...KATEX, throwOnError: true, displayMode: edit.kind === 'block' }) };
    } catch {
      return { ok: false, html: '' };
    }
  }, [text, edit.kind]);

  // A real modal dialog: it sits above everything whatever the page around it does, keeps the
  // keyboard inside, and closes with Escape or Android's back gesture.
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="hq-sheet"
      aria-label={edit.isNew ? strings.tools.math : strings.tools.editMath}
      onCancel={(e) => {
        e.preventDefault();
        onClose(null);
      }}
      onClick={(e) => {
        // The backdrop belongs to the dialog element itself.
        if (e.target === dialog.current) onClose(null);
      }}
    >
      <div className="hq-sheet-body">
        <label className="hq-sheet-label" htmlFor="hq-latex">
          LaTeX
        </label>
        <textarea
          id="hq-latex"
          className="hq-latex"
          dir="ltr"
          autoFocus
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={latex}
          aria-invalid={preview ? !preview.ok : undefined}
          aria-describedby="hq-latex-hint"
          onChange={(e) => setLatex(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onClose(text);
          }}
        />
        <div className="hq-math-preview" dir="ltr" aria-live="polite">
          {/* KaTeX escapes its input, and `trust: false` keeps links and HTML out. */}
          {preview?.ok ? <div dangerouslySetInnerHTML={{ __html: preview.html }} /> : <span className="hq-sheet-hint">{preview ? strings.mathError : ''}</span>}
        </div>
        <p id="hq-latex-hint" className="hq-sheet-hint">
          {strings.mathHint}
        </p>
        <div className="hq-sheet-actions">
          <button type="button" className="hq-secondary" onClick={() => onClose(edit.isNew ? null : '')}>
            {edit.isNew ? strings.cancel : strings.tools.deleteMath}
          </button>
          <button type="button" className="hq-primary" disabled={edit.isNew && !text} onClick={() => onClose(text)}>
            {strings.done}
          </button>
        </div>
      </div>
    </dialog>
  );
}
