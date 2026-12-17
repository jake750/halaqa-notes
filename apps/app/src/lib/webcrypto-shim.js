// Native replacement for lib0/webcrypto. crypto.getRandomValues is installed by
// src/lib/polyfills.ts (expo-crypto) before Yjs is imported. `subtle` is unused by Yjs.
export const subtle = globalThis.crypto && globalThis.crypto.subtle;
export const getRandomValues = (array) => globalThis.crypto.getRandomValues(array);
