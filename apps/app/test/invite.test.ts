import { describe, expect, it } from 'vitest';
import { inviteUrl, recoveryUrl } from '@halaqa/core';
import { inviteFromRoute, recoveryFromRoute } from '../src/lib/invite';

const SECRET = 'a1B2c3D4e5F6g7H8j9K0mNpQ';

describe('invite links reach the join screen on every platform', () => {
  it('web: reads the fragment from the full URL', () => {
    const url = inviteUrl('https://halaqa.example', { secret: SECRET, name: 'Bio 101' });
    expect(inviteFromRoute({}, url)).toEqual({ secret: SECRET, name: 'Bio 101' });
  });

  it("Android App Link: expo-router puts the fragment in params['#']", () => {
    const fragment = inviteUrl('https://halaqa.example', { secret: SECRET, name: 'كيمياء' }).split('#')[1]!;
    expect(inviteFromRoute({ '#': fragment })).toEqual({ secret: SECRET, name: 'كيمياء' });
    expect(inviteFromRoute({ '#': `#${fragment}` })?.secret).toBe(SECRET);
  });

  it('legacy query parameters still work', () => {
    expect(inviteFromRoute({ k: SECRET, n: 'Chem' })).toEqual({ secret: SECRET, name: 'Chem' });
  });

  it('rejects links without a valid key', () => {
    expect(inviteFromRoute({})).toBeNull();
    expect(inviteFromRoute({ '#': 'k=short' })).toBeNull();
    expect(inviteFromRoute({ k: 'not a key!' })).toBeNull();
  });

  it('recovery links work the same way', () => {
    const url = recoveryUrl('https://halaqa.example', SECRET);
    expect(recoveryFromRoute({}, url)).toBe(SECRET);
    expect(recoveryFromRoute({ '#': url.split('#')[1]! })).toBe(SECRET);
    expect(recoveryFromRoute({ '#': 'p=nope' })).toBeNull();
  });
});
