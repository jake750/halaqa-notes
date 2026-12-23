// Runtime-agnostic base64 for Uint8Array (Hermes, browsers, workers, Node). Every edit and
// every server acknowledgement crosses the editor bridge or the socket this way, so it uses the
// engine's own conversion where there is one (about 40 times faster on a large note).
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const CODES = new Uint8Array(64);
const LOOKUP = new Uint8Array(256);
for (let i = 0; i < CHARS.length; i++) {
  CODES[i] = CHARS.charCodeAt(i);
  LOOKUP[CHARS.charCodeAt(i)] = i;
}
const PAD = 61; // '='

type NativeTo = { toBase64?: () => string };
type NativeFrom = { fromBase64?: (text: string) => Uint8Array };

export function toBase64(bytes: Uint8Array): string {
  const native = (bytes as Uint8Array & NativeTo).toBase64;
  return typeof native === 'function' ? native.call(bytes) : encodeBase64(bytes);
}

export function fromBase64(text: string): Uint8Array {
  const native = (Uint8Array as unknown as NativeFrom).fromBase64;
  if (typeof native === 'function') {
    try {
      return native.call(Uint8Array, text);
    } catch {
      // Not strictly valid (stray characters): the tolerant decoder below handles it.
    }
  }
  return decodeBase64(text);
}

/** The portable encoder: fills a buffer of character codes, then makes the string in slices. */
export function encodeBase64(bytes: Uint8Array): string {
  const codes = new Uint8Array(Math.ceil(bytes.length / 3) * 4);
  let o = 0;
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    codes[o++] = CODES[n >> 18]!;
    codes[o++] = CODES[(n >> 12) & 63]!;
    codes[o++] = CODES[(n >> 6) & 63]!;
    codes[o++] = CODES[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest > 0) {
    const n = (bytes[i]! << 16) | (rest === 2 ? bytes[i + 1]! << 8 : 0);
    codes[o++] = CODES[n >> 18]!;
    codes[o++] = CODES[(n >> 12) & 63]!;
    codes[o++] = rest === 2 ? CODES[(n >> 6) & 63]! : PAD;
    codes[o++] = PAD;
  }
  let out = '';
  // Engines limit how many arguments one call may take.
  for (let at = 0; at < codes.length; at += 8192) out += String.fromCharCode.apply(null, codes.subarray(at, at + 8192) as unknown as number[]);
  return out;
}

export function decodeBase64(text: string): Uint8Array {
  const clean = /^[A-Za-z0-9+/]*$/.test(text) ? text : text.replace(/[^A-Za-z0-9+/]/g, '');
  const length = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(length);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    // Past the end charCodeAt is NaN and the lookup undefined, which counts as 0 bits.
    const n =
      (LOOKUP[clean.charCodeAt(i)]! << 18) |
      (LOOKUP[clean.charCodeAt(i + 1)]! << 12) |
      (LOOKUP[clean.charCodeAt(i + 2)]! << 6) |
      LOOKUP[clean.charCodeAt(i + 3)]!;
    // Writes past the end of a typed array are ignored.
    out[o++] = n >> 16;
    out[o++] = n >> 8;
    out[o++] = n;
  }
  return out;
}
