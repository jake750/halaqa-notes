import { getRandomValues } from 'expo-crypto';

// Hermes has no Web Crypto. Yjs/lib0 and our id helpers only need getRandomValues.
const g = globalThis as unknown as { crypto?: { getRandomValues?: unknown } };
if (!g.crypto) g.crypto = {};
if (typeof g.crypto.getRandomValues !== 'function') {
  g.crypto.getRandomValues = getRandomValues as unknown;
}
