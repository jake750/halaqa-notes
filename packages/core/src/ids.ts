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

/** Mix two #rrggbb colours; `t` is how much of `b`. */
function mix(a: string, b: string, t: number): string {
  let out = '#';
  for (const i of [1, 3, 5]) {
    const value = Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
    out += value.toString(16).padStart(2, '0');
  }
  return out;
}

const INK = '#141210';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** White or near-black, whichever reads better on a #rrggbb colour (white on yellow is barely there). */
export function inkOn(color: string): string {
  const l = luminance(color);
  return 1.05 / (l + 0.05) >= (l + 0.05) / (luminance(INK) + 0.05) ? '#FFFFFF' : INK;
}

/** The same colour, dark (or light) enough to be text on a pale tint of itself. */
export function readable(color: string, scheme: 'light' | 'dark'): string {
  return scheme === 'dark' ? mix(color, '#FFFFFF', 0.35) : mix(color, '#000000', 0.45);
}

export function colorFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length] ?? COLORS[0];
}
