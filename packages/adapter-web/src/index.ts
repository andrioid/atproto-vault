/**
 * Web platform adapters for `@atproto-vault/core` (RFC 001 §6): storage on
 * IndexedDB, crypto on Web Crypto, and authenticators on WebAuthn.
 *
 * Browser-extension APIs do not belong here. They stay in the extension app,
 * so other web clients can reuse these adapters.
 */

/** Returns `length` bytes from the platform CSPRNG (RFC 002). */
export const randomBytes = (length: number): Uint8Array =>
  crypto.getRandomValues(new Uint8Array(length));
