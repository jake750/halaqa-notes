import * as Y from 'yjs';
import { deleteNote, fragmentText, getNote, isNoteEmpty, noteFragment, safeTime, setNoteTrashed, wordCount, xmlTextPlain } from './group';
import { randomId } from './ids';
import { latexToText } from './math-text';

export interface Version {
  id: string;
  noteId: string;
  at: number;
  by: string;
  byName: string;
  label: string;
  words: number;
  /** Hash of the note's plain text, so "did anything change?" never rebuilds an old doc. */
  hash?: string;
  /**
   * Hash of the note's whole structure (checkboxes, formatting, images, formulas), so ticking
   * a task or adding a picture counts as a change too. Versions from app 1.1.1 and older lack it.
   */
  sig?: string;
  /** Y.encodeSnapshotV2 of the whole group doc at that moment (tiny: state vector + delete set). */
  snap: Uint8Array;
}

export function versionsArray(doc: Y.Doc): Y.Array<Version> {
  return doc.getArray('versions');
}

export function listVersions(doc: Y.Doc, noteId: string): Version[] {
  const out: Version[] = [];
  for (const v of versionsArray(doc).toArray() as (Version | null)[]) {
    // An entry without its snapshot can't be opened or restored: leave it out.
    if (!v || v.noteId !== noteId || !(v.snap instanceof Uint8Array)) continue;
    out.push({
      ...v,
      at: safeTime(v.at),
      byName: String(v.byName ?? '').slice(0, 80),
      label: String(v.label ?? ''),
      words: Number.isFinite(v.words) ? v.words : 0,
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

function latestVersion(doc: Y.Doc, noteId: string): Version | null {
  let latest: Version | null = null;
  for (const v of versionsArray(doc).toArray() as (Version | null)[]) {
    if (v && v.noteId === noteId && v.snap instanceof Uint8Array && (!latest || safeTime(v.at) >= safeTime(latest.at))) latest = v;
  }
  return latest;
}

function assertNoGc(doc: Y.Doc) {
  if (doc.gc) throw new Error('Version history needs a Y.Doc created with { gc: false }');
}

/** FNV-1a over UTF-16 units, 2 x 32 bits. Not cryptographic: it only spots "same text". */
export function textHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

/** Build a read-only copy of the doc as it was when the version was taken. */
export function docAtVersion(doc: Y.Doc, version: Pick<Version, 'snap'>): Y.Doc {
  assertNoGc(doc);
  return Y.createDocFromSnapshot(doc, Y.decodeSnapshotV2(version.snap), new Y.Doc({ gc: false }));
}

export function versionText(doc: Y.Doc, version: Pick<Version, 'snap' | 'noteId'>): string {
  const old = docAtVersion(doc, version);
  const text = fragmentText(noteFragment(old, version.noteId));
  old.destroy();
  return text;
}

/** A version as someone would read it in a list: like versionText, with formulas written out. */
export function versionPreview(doc: Y.Doc, version: Pick<Version, 'snap' | 'noteId'>): string {
  const old = docAtVersion(doc, version);
  const text = fragmentText(noteFragment(old, version.noteId), latexToText);
  old.destroy();
  return text;
}

/**
 * The text exactly as app 1.1.1 and older join it (a line break around every inline formula).
 * They compare `hash` with their own result, so it has to be made their way or a shared note
 * would collect a needless version each time it moves between an old and a new app.
 */
function legacyText(fragment: Y.XmlFragment): string {
  const walk = (node: Y.XmlFragment | Y.XmlElement): string[] =>
    node.toArray().flatMap((child) => {
      if (child instanceof Y.XmlText) return [xmlTextPlain(child)];
      if (!(child instanceof Y.XmlElement)) return [];
      const math = child.nodeName === 'blockMath' || child.nodeName === 'inlineMath';
      const joined = walk(child).join(child.nodeName === 'hardBreak' || child.nodeName === 'inlineMath' ? '' : '\n');
      return [math ? String(child.getAttribute('latex') ?? joined) : joined];
    });
  return walk(fragment)
    .filter((b) => b.length > 0)
    .join('\n')
    .trim();
}

/**
 * Record the current state of a note. Returns null when nothing changed since the
 * last version of that note, so automatic checkpoints never pile up duplicates.
 * Comparing uses the stored hashes: cheap enough to run on every autosave.
 */
export function saveVersion(
  doc: Y.Doc,
  opts: { noteId: string; by: string; byName: string; label?: string; now?: number; force?: boolean },
): Version | null {
  assertNoGc(doc);
  const body = noteFragment(doc, opts.noteId);
  const text = fragmentText(body);
  const hash = textHash(legacyText(body));
  const sig = textHash(body.toString());
  if (!opts.force) {
    const last = latestVersion(doc, opts.noteId);
    if (last && (last.sig ? last.sig === sig : (last.hash ?? textHash(versionText(doc, last))) === hash)) return null;
  }
  const version: Version = {
    id: randomId(),
    noteId: opts.noteId,
    at: opts.now ?? Date.now(),
    by: opts.by,
    byName: opts.byName,
    label: opts.label ?? '',
    words: wordCount(text),
    hash,
    sig,
    snap: Y.encodeSnapshotV2(Y.snapshot(doc)),
  };
  versionsArray(doc).push([version]);
  return version;
}

type Block = Y.XmlElement | Y.XmlText;

/** A block whose only child is one text run (paragraph, heading, code block...). */
function textBlock(node: Block): Y.XmlText | null {
  if (!(node instanceof Y.XmlElement) || node.length !== 1) return null;
  const child = node.get(0);
  return child instanceof Y.XmlText ? child : null;
}

function sameShell(a: Block, b: Block): boolean {
  return (
    a instanceof Y.XmlElement &&
    b instanceof Y.XmlElement &&
    a.nodeName === b.nodeName &&
    JSON.stringify(a.getAttributes()) === JSON.stringify(b.getAttributes())
  );
}

interface Unit {
  ch: string;
  attrs: Record<string, unknown> | undefined;
  key: string;
}

function units(text: Y.XmlText): Unit[] {
  const out: Unit[] = [];
  for (const op of text.toDelta() as { insert: unknown; attributes?: Record<string, unknown> }[]) {
    if (typeof op.insert !== 'string') continue;
    const key = op.attributes ? JSON.stringify(op.attributes) : '';
    for (const ch of op.insert) for (let i = 0; i < ch.length; i++) out.push({ ch: ch[i]!, attrs: op.attributes, key });
  }
  return out;
}

/**
 * Turn `target` (current) into `source` (old) by replacing only the middle region that
 * differs, formatting included. Text before and after it keeps its identity, so edits a
 * classmate makes there at the same time still land.
 */
function restoreText(target: Y.XmlText, source: Y.XmlText): void {
  const a = units(target);
  const b = units(source);
  let start = 0;
  while (start < a.length && start < b.length && a[start]!.ch === b[start]!.ch && a[start]!.key === b[start]!.key) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end]!.ch === b[b.length - 1 - end]!.ch &&
    a[a.length - 1 - end]!.key === b[b.length - 1 - end]!.key
  )
    end++;
  // Never split a surrogate pair.
  while (start > 0 && /[\uD800-\uDBFF]/.test(a[start - 1]!.ch)) start--;
  while (end > 0 && /[\uDC00-\uDFFF]/.test(a[a.length - end]!.ch)) end--;
  const removeCount = a.length - start - end;
  if (removeCount > 0) target.delete(start, removeCount);
  let pos = start;
  let i = start;
  while (i < b.length - end) {
    const key = b[i]!.key;
    let run = '';
    const attrs = b[i]!.attrs;
    while (i < b.length - end && b[i]!.key === key) run += b[i++]!.ch;
    // A fresh object every time: Yjs nulls out inherited marks on the object it is given.
    target.insert(pos, run, attrs ? { ...attrs } : {});
    pos += run.length;
  }
}

/**
 * Longest common subsequence of block keys, as index pairs. The equal blocks at both ends
 * are matched first: most restores touch a few blocks in the middle, and the table grows
 * with the product of the two lengths.
 */
function matchBlocks(cur: string[], old: string[]): [number, number][] {
  const pairs: [number, number][] = [];
  let start = 0;
  while (start < cur.length && start < old.length && cur[start] === old[start]) pairs.push([start, start++]);
  let tail = 0;
  while (tail < cur.length - start && tail < old.length - start && cur[cur.length - 1 - tail] === old[old.length - 1 - tail]) tail++;
  const n = cur.length - start - tail;
  const m = old.length - start - tail;
  if (n > 0 && m > 0) {
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * w + j] = cur[start + i] === old[start + j] ? dp[(i + 1) * w + j + 1]! + 1 : Math.max(dp[(i + 1) * w + j]!, dp[i * w + j + 1]!);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (cur[start + i] === old[start + j]) pairs.push([start + i++, start + j++]);
      else if (dp[(i + 1) * w + j]! >= dp[i * w + j + 1]!) i++;
      else j++;
    }
  }
  for (let k = tail; k > 0; k--) pairs.push([cur.length - k, old.length - k]);
  return pairs;
}

/**
 * Restore = write the old content as new edits. Nothing is rewound, so the restore
 * itself syncs and merges like any other change, and it can be undone by restoring
 * the "Before restore" checkpoint that is saved first.
 *
 * Only what differs is touched: blocks that are the same in both stay as they are,
 * and a block that changed but kept its type is edited in place (text diff). So a
 * classmate typing in the note while someone restores keeps their words, unless they
 * were typing inside a block that did not exist yet in the restored version.
 *
 * Returns false, and saves nothing, when the note already reads exactly like the version.
 */
export function restoreVersion(doc: Y.Doc, version: Version, opts: { by: string; byName: string; now?: number }): boolean {
  const oldDoc = docAtVersion(doc, version);
  const old = noteFragment(oldDoc, version.noteId);
  const current = noteFragment(doc, version.noteId);
  const differs = old.toString() !== current.toString();
  if (differs) {
    saveVersion(doc, { noteId: version.noteId, by: opts.by, byName: opts.byName, label: 'Before restore', now: opts.now, force: true });
    doc.transact(() => restoreFragment(current, old), 'restore');
  }
  oldDoc.destroy();
  return differs;
}

/** True when some saved version of the note has anything in it (text, a picture, a task...). */
function hasSavedContent(doc: Y.Doc, noteId: string): boolean {
  return listVersions(doc, noteId).some((v) => {
    if (v.words > 0) return true;
    const old = docAtVersion(doc, v);
    const empty = !getNote(old, noteId) || isNoteEmpty(old, noteId);
    old.destroy();
    return !empty;
  });
}

/**
 * Clear away a note this person created and left empty ("New note" then back). A note that
 * was written in and then emptied goes to the trash with its history instead, so clearing
 * the text by mistake never destroys the saved versions.
 */
export function dropIfEmpty(doc: Y.Doc, noteId: string, by: string): 'deleted' | 'trashed' | false {
  const meta = getNote(doc, noteId);
  if (!meta || meta.trashed || meta.createdBy !== by || !isNoteEmpty(doc, noteId)) return false;
  if (hasSavedContent(doc, noteId)) {
    setNoteTrashed(doc, noteId, true);
    return 'trashed';
  }
  deleteNote(doc, noteId);
  return 'deleted';
}

/** Make `current` read like `old`, touching only the blocks that differ (see restoreVersion). */
export function restoreFragment(current: Y.XmlFragment, old: Y.XmlFragment): void {
  const curBlocks = current.toArray() as Block[];
  const oldBlocks = old.toArray() as Block[];
  const pairs = matchBlocks(
    curBlocks.map((b) => b.toString()),
    oldBlocks.map((b) => b.toString()),
  );
  pairs.push([curBlocks.length, oldBlocks.length]);
  // Walk the gaps between matched blocks from the end, so earlier indexes stay valid.
  const gaps: { c0: number; c1: number; o0: number; o1: number }[] = [];
  let prevC = 0;
  let prevO = 0;
  for (const [c, o] of pairs) {
    gaps.push({ c0: prevC, c1: c, o0: prevO, o1: o });
    prevC = c + 1;
    prevO = o + 1;
  }
  for (const gap of gaps.reverse()) {
    const curRun = curBlocks.slice(gap.c0, gap.c1);
    const oldRun = oldBlocks.slice(gap.o0, gap.o1);
    // Pair blocks of the same kind position by position and edit them in place.
    let k = 0;
    while (k < curRun.length && k < oldRun.length && sameShell(curRun[k]!, oldRun[k]!) && textBlock(curRun[k]!) && textBlock(oldRun[k]!)) {
      restoreText(textBlock(curRun[k]!)!, textBlock(oldRun[k]!)!);
      k++;
    }
    const at = gap.c0 + k;
    const extraCur = curRun.length - k;
    if (extraCur > 0) current.delete(at, extraCur);
    const inserts = oldRun.slice(k).map((node) => node.clone()) as Block[];
    if (inserts.length > 0) current.insert(at, inserts);
  }
}

/**
 * Save a checkpoint of notes edited while offline, right before reconnecting. If a
 * classmate restored an older version meanwhile, these words stay one tap away in
 * the history instead of vanishing in the merge.
 */
export function checkpointOfflineEdits(doc: Y.Doc, noteIds: Iterable<string>, opts: { by: string; byName: string; now?: number }): Version[] {
  const saved: Version[] = [];
  for (const noteId of noteIds) {
    const v = saveVersion(doc, { noteId, by: opts.by, byName: opts.byName, label: 'Offline edits', now: opts.now, force: true });
    if (v) saved.push(v);
  }
  return saved;
}
