import { fromBase64, toBase64 } from "@atcute/multibase";

/** ATProto's JSON encoding of bytes: `{ "$bytes": <base64, unpadded> }`. */
export interface BytesJson {
  readonly $bytes: string;
}

export const encodeBytes = (bytes: Uint8Array): BytesJson => ({
  $bytes: toBase64(bytes),
});

const isBytesJson = (value: unknown): value is BytesJson =>
  typeof value === "object" &&
  value !== null &&
  "$bytes" in value &&
  typeof value.$bytes === "string";

/** Decodes `{ "$bytes": ... }`, or returns undefined if `value` isn't one. */
export const decodeBytes = (value: unknown): Uint8Array | undefined =>
  isBytesJson(value) ? fromBase64(value.$bytes) : undefined;
