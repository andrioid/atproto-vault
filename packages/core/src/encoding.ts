/**
 * Byte encodings the core needs without platform APIs (ARC-02): RFC 4648
 * base32 and UTF-8.
 */

export const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32, uppercase, without padding. */
export const toBase32 = (bytes: Uint8Array): string => {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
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

/** A random ID: 128 bits as lowercase base32, valid as an ATProto record key. */
export const randomId = (randomBytes: (length: number) => Uint8Array): string =>
  toBase32(randomBytes(16)).toLowerCase();

/** Raised for text or bytes that aren't valid Unicode or UTF-8. */
export class Utf8Error extends Error {
  public constructor() {
    super("Invalid UTF-8");
    this.name = "Utf8Error";
  }
}

const PERCENT_ESCAPE = /%([0-9A-F]{2})/gu;

/**
 * UTF-8 encoding. Rejects lone surrogates. Built on `encodeURIComponent`,
 * which every JavaScript engine has.
 */
export const utf8Encode = (text: string): Uint8Array => {
  let escaped: string;
  try {
    escaped = encodeURIComponent(text);
  } catch {
    throw new Utf8Error();
  }
  const bytes: number[] = [];
  let index = 0;
  for (const match of escaped.matchAll(PERCENT_ESCAPE)) {
    for (const char of escaped.slice(index, match.index)) {
      bytes.push(char.codePointAt(0) ?? 0);
    }
    bytes.push(Number.parseInt(match[1] ?? "", 16));
    index = match.index + match[0].length;
  }
  for (const char of escaped.slice(index)) {
    bytes.push(char.codePointAt(0) ?? 0);
  }
  return Uint8Array.from(bytes);
};

/** Strict UTF-8 decoding: rejects overlong forms, surrogates and truncation. */
export const utf8Decode = (bytes: Uint8Array): string => {
  try {
    return decodeURIComponent(
      Array.from(bytes, (byte) => `%${byte.toString(16).padStart(2, "0")}`).join(""),
    );
  } catch {
    throw new Utf8Error();
  }
};
