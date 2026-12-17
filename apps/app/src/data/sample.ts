import * as Y from 'yjs';
import { addCard, createNote, noteFragment, touchNote } from '@halaqa/core';

type Inline = string | [string, Record<string, unknown>];

function text(parts: Inline[]): Y.XmlText {
  const t = new Y.XmlText();
  let at = 0;
  for (const part of parts) {
    // An explicit (empty) attribute set stops a run from inheriting the previous run's marks.
    const [s, marks] = typeof part === 'string' ? [part, {}] : part;
    t.insert(at, s, marks);
    at += s.length;
  }
  return t;
}

function el(name: string, children: (Y.XmlElement | Y.XmlText)[], attrs: Record<string, string | number | boolean> = {}): Y.XmlElement {
  const e = new Y.XmlElement(name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v as never);
  e.insert(0, children);
  return e;
}

const p = (...parts: Inline[]) => el('paragraph', [text(parts)]);
const h = (level: number, s: string) => el('heading', [text([s])], { level });
const li = (...parts: Inline[]) => el('listItem', [p(...parts)]);
const task = (checked: boolean, s: string) => el('taskItem', [p(s)], { checked });

/** A first note that shows what the editor can do (and gives the review screen something to show). */
export function addSampleContent(doc: Y.Doc, by: string): string {
  const id = createNote(doc, { by, title: 'Cell biology · بيولوجيا الخلية' });
  doc.transact(() => {
    noteFragment(doc, id).insert(0, [
      p('Welcome to Halaqa. This note is shared with everyone in the group, and it works offline too.'),
      h(2, 'The mitochondrion'),
      p('The ', ['mitochondrion', { bold: {} }], ' is the site of ', ['aerobic respiration', { highlight: {} }], ' and makes most of the cell’s ATP.'),
      el('bulletList', [li('Outer membrane: permeable to small molecules'), li('Inner membrane: folded into ', ['cristae', { italic: {} }]), li('Matrix: where the Krebs cycle runs')]),
      h(2, 'بالعربية أيضًا'),
      p('الميتوكوندريا هي «محطة الطاقة» في الخلية، وتنتج معظم الـ ATP عبر التنفس الخلوي.'),
      p('والأسطر المختلطة تُقرأ صحيحة: الغشاء الداخلي (inner membrane) ينطوي ليكوّن الأعراف (cristae).'),
      h(3, 'Energy yield'),
      el('blockMath', [], { latex: '\\mathrm{C_6H_{12}O_6} + 6\\,\\mathrm{O_2} \\rightarrow 6\\,\\mathrm{CO_2} + 6\\,\\mathrm{H_2O} + {\\sim}30\\,\\mathrm{ATP}' }),
      h(3, 'Group checklist'),
      el('taskList', [task(true, 'Read chapter 4'), task(false, 'Make cards for the Krebs cycle'), task(false, 'Quiz each other on Thursday')]),
      el('codeBlock', [text(['def atp_yield(glucose):\n    return glucose * 30'])], { language: 'python' }),
    ]);
  });
  addCard(doc, { noteId: id, front: 'Which organelle makes most of the cell’s ATP?', back: 'The mitochondrion', quote: 'The mitochondrion is the site of aerobic respiration.', by });
  addCard(doc, { noteId: id, front: 'What are the folds of the inner mitochondrial membrane called?', back: 'Cristae', by });
  addCard(doc, { noteId: id, front: 'Where does the Krebs cycle take place?', back: 'In the mitochondrial matrix', by });
  addCard(doc, { noteId: id, front: 'ما الذي تنتجه الميتوكوندريا؟', back: 'معظم الـ ATP في الخلية', by });
  touchNote(doc, id, by);
  return id;
}
