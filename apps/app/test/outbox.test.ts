import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { Outbox } from '../src/editor/outbox';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup() {
  const from = new Y.Doc();
  const to = new Y.Doc();
  const log: string[] = [];
  const outbox = new Outbox({
    update: (u) => {
      Y.applyUpdate(to, u);
      log.push('text');
    },
    caret: (c) => log.push(`caret ${c}`),
  });
  from.on('update', (u: Uint8Array) => outbox.addUpdate(u));
  return { from, to, log, outbox, type: (s: string) => from.getText('t').insert(from.getText('t').length, s), read: () => to.getText('t').toString() };
}

describe('what the editor sends while someone types', () => {
  it('sends the first letter at once and the rest of a burst together', () => {
    const { type, read, log } = setup();
    type('a');
    expect(read()).toBe('a');
    for (const ch of 'bcdefghij') type(ch);
    expect(read()).toBe('a');
    vi.advanceTimersByTime(200);
    expect(read()).toBe('abcdefghij');
    expect(log).toEqual(['text', 'text']);
  });

  it('stays far below the 400 messages in 10 seconds the server allows, with a key held down', () => {
    const { type, outbox, log, read } = setup();
    for (let i = 0; i < 300; i++) {
      type('x');
      outbox.setCaret(String(i));
      vi.advanceTimersByTime(33);
    }
    expect(log.length).toBeLessThan(200);
    vi.advanceTimersByTime(200);
    expect(read()).toHaveLength(300);
    expect(log.at(-1)).toBe('caret 299');
  });

  it('sends what is waiting when the note is left', () => {
    const { type, read, outbox, log } = setup();
    type('a');
    type('b');
    outbox.setCaret(null);
    outbox.flush();
    expect(read()).toBe('ab');
    expect(log.at(-1)).toBe('caret null');
    const sent = log.length;
    vi.advanceTimersByTime(1000);
    expect(log).toHaveLength(sent);
  });
});
