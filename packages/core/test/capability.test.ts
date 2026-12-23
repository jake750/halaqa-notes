import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { inviteUrl, parseInvite, randomSecret, roomIdFor, sha256, toHex, verifyRoomKey } from '../src';

describe('capability links', () => {
  it('sha256 matches the reference implementation', () => {
    const inputs = ['', 'abc', 'halaqa', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), 'حلقة 🧠'.repeat(40)];
    for (const s of inputs) {
      expect(toHex(sha256(new TextEncoder().encode(s)))).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });

  it('room id is derived from the secret and verifies only with it', () => {
    const secret = randomSecret();
    const room = roomIdFor(secret);
    expect(room).toMatch(/^[0-9a-f]{20}$/);
    expect(verifyRoomKey(room, secret)).toBe(true);
    expect(verifyRoomKey(room, randomSecret())).toBe(false);
    expect(verifyRoomKey(room, room)).toBe(false);
    expect(verifyRoomKey(room, null)).toBe(false);
    expect(verifyRoomKey(room, '')).toBe(false);
  });

  it('invite links round-trip and keep the secret in the fragment', () => {
    const secret = randomSecret();
    const url = inviteUrl('https://halaqa.pages.dev/', { secret, name: 'Biology · أحياء' });
    expect(url.startsWith('https://halaqa.pages.dev/join#k=')).toBe(true);
    expect(parseInvite(url)).toEqual({ secret, name: 'Biology · أحياء' });
    expect(parseInvite(`halaqa://join?k=${secret}&n=Bio`)).toEqual({ secret, name: 'Bio' });
    expect(parseInvite(secret)).toEqual({ secret, name: '' });
    expect(parseInvite('https://evil.example/join#k=short')).toBeNull();
  });

  it('finds the invite inside a pasted message', () => {
    const secret = randomSecret();
    const url = inviteUrl('https://halaqa.example', { secret, name: 'C# notes' });
    expect(parseInvite(`C# notes, join here: ${url} see you there #exam?`)).toEqual({ secret, name: 'C# notes' });
    expect(parseInvite(`${url}\nسنبدأ مساءً`)).toEqual({ secret, name: 'C# notes' });
    expect(parseInvite(`https://halaqa.example/join#n=Bio&k=${secret}`)).toEqual({ secret, name: 'Bio' });
  });

  it('refuses a key that lost its end, and keeps names short', () => {
    const secret = randomSecret();
    expect(parseInvite(`https://halaqa.example/join#k=${secret.slice(0, 18)}`)).toBeNull();
    expect(parseInvite(secret.slice(0, 23))).toBeNull();
    const long = parseInvite(inviteUrl('https://halaqa.example', { secret, name: `🧠${'x'.repeat(5000)}` }))!;
    expect(Array.from(long.name)).toHaveLength(60);
    expect(long.name.startsWith('🧠')).toBe(true);
  });
});
