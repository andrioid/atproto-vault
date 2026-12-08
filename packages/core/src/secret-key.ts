/**
 * Human-readable form of the 256-bit secret key (UNL-01), shown once at
 * account creation and typed in on a new device. RFC 4648 base32 without
 * padding, uppercase, in dash-separated groups of four.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const GROUP = 4;
const SECRET_KEY_BYTES = 32;

/** Raised when a typed secret key can't be parsed. */
export class SecretKeyFormatError extends Error {
  public constructor() {
    super("That doesn't look like a secret key");
    this.name = "SecretKeyFormatError";
  }
}

const toBase32 = (bytes: Uint8Array): string => {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += ALPHABET.charAt((value << (5 - bits)) & 31);
  }
  return out;
};

const fromBase32 = (text: string): Uint8Array => {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) {
      throw new SecretKeyFormatError();
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
};

/** Formats a secret key for display, e.g. `ABCD-EFGH-...`. */
export const formatSecretKey = (secretKey: Uint8Array): string =>
  toBase32(secretKey)
    .match(new RegExp(`.{1,${GROUP}}`, "gu"))
    ?.join("-") ?? "";

/**
 * Parses a typed secret key. Ignores case, spaces and dashes, and maps the
 * look-alikes 0, 1 and 8 to O, I and B.
 */
export const parseSecretKey = (typed: string): Uint8Array => {
  const cleaned = typed
    .toUpperCase()
    .replaceAll(/[\s-]/gu, "")
    .replaceAll("0", "O")
    .replaceAll("1", "I")
    .replaceAll("8", "B");
  const bytes = fromBase32(cleaned);
  if (bytes.length !== SECRET_KEY_BYTES || formatSecretKey(bytes).replaceAll("-", "") !== cleaned) {
    throw new SecretKeyFormatError();
  }
  return bytes;
};
