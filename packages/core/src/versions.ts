import * as Y from 'yjs';
import { fragmentText, noteFragment, wordCount } from './group';
import { randomId } from './ids';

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
  /** Y.encodeSnapshotV2 of the whole group doc at that moment (tiny: state vector + delete set). */
  snap: Uint8Array;
}

export function versionsArray(doc: Y.Doc): Y.Array<Version> {
  return doc.getArray('versions');
}

export function listVersions(doc: Y.Doc, noteId: string): Version[] {
  return versionsArray(doc)
    .toArray()
    .filter((v) => v.noteId === noteId)
    .sort((a, b) => b.at - a.at);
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

export function versionText(doc: Y.Doc, version: Version): string {
  return fragmentText(noteFragment(docAtVersion(doc, version), version.noteId));
}

/**
 * Record the current state of a note. Returns null when nothing changed since the
 * last version of that note, so automatic checkpoints never pile up duplicates.
 * Comparing uses the stored text hash: cheap enough to run on every autosave.
 */
export function saveVersion(
  doc: Y.Doc,
  opts: { noteId: string; by: string; byName: string; label?: string; now?: number; force?: boolean },
): Version | null {
  assertNoGc(doc);
  const text = fragmentText(noteFragment(doc, opts.noteId));
  const hash = textHash(text);
  const last = listVersions(doc, opts.noteId)[0];
  if (!opts.force && last && (last.hash ?? textHash(versionText(doc, last))) === hash) return null;
  const version: Version = {
    id: randomId(),
    noteId: opts.noteId,
    at: opts.now ?? Date.now(),
    by: opts.by,
    byName: opts.byName,
    label: opts.label ?? '',
    words: wordCount(text),
    hash,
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

/** Longest common subsequence of block keys, as index pairs. */
function matchBlocks(cur: string[], old: string[]): [number, number][] {
  const n = cur.length;
  const m = old.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i]![j] = cur[i] === old[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (cur[i] === old[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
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
 */
export function restoreVersion(doc: Y.Doc, version: Version, opts: { by: string; byName: string; now?: number }): void {
  const old = noteFragment(docAtVersion(doc, version), version.noteId);
  saveVersion(doc, { noteId: version.noteId, by: opts.by, byName: opts.byName, label: 'Before restore', now: opts.now, force: true });
  doc.transact(() => restoreFragment(noteFragment(doc, version.noteId), old), 'restore');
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
