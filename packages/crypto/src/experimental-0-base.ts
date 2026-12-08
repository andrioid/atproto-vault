/**
 * Shared parts of suite `experimental-0` (see `experimental-0.ts`): the suite
 * ID and AES-256-GCM with a fresh random 96-bit nonce prefixed to the
 * ciphertext.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { concatBytes, randomBytes } from "@noble/hashes/utils.js";
import { UnlockError } from "@atproto-vault/core";

export const SUITE_ID = "experimental-0";

const NONCE_LENGTH = 12;

/** AES-256-GCM with a fresh random nonce, returned as nonce || ciphertext. */
export const seal = (key: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Uint8Array => {
  const nonce = randomBytes(NONCE_LENGTH);
  return concatBytes(nonce, gcm(key, nonce, aad).encrypt(plaintext));
};

/** Reverses `seal`. Throws `UnlockError` if authentication fails. */
export const open = (key: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Uint8Array => {
  if (sealed.length < NONCE_LENGTH) {
    throw new UnlockError();
  }
  try {
    return gcm(key, sealed.subarray(0, NONCE_LENGTH), aad).decrypt(sealed.subarray(NONCE_LENGTH));
  } catch {
    throw new UnlockError();
  }
};
