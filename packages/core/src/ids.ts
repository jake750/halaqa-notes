const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  // Typed loosely: browsers, Hermes (polyfilled), Node and Workers all provide it.
  (globalThis as unknown as { crypto: { getRandomValues(a: Uint8Array): Uint8Array } }).crypto.getRandomValues(bytes);
  return bytes;
}

/** URL-safe random id. 12 chars of base62 is ~71 bits, plenty for notes and cards. */
export function randomId(length = 12): string {
  let out = '';
  // Rejection sampling keeps the distribution uniform (62 does not divide 256).
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < 248) out += ALPHABET[byte % 62];
      if (out.length === length) break;
    }
  }
  return out;
}

/** Group secrets are 128+ bits: they are the capability that grants access to a group. */
export function randomSecret(): string {
  return randomId(24);
}

const COLORS = ['#E5484D', '#F76B15', '#D6A100', '#30A46C', '#12A594', '#0090FF', '#3E63DD', '#8E4EC6', '#D6409F'] as const;

export const PRESENCE_COLORS: readonly string[] = COLORS;

export function colorFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length] ?? COLORS[0];
}
