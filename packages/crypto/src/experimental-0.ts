/**
 * Suite `experimental-0` (RFC 002, provisional suite).
 *
 * EXPERIMENTAL. No algorithm or construction here is settled, and nothing
 * here has been reviewed by cryptographers. Never protect real secrets with
 * it (SEC-08, SEC-09).
 *
 * Unlock follows the shape of 1Password's two-secret key derivation (2SKD),
 * with Argon2id in place of PBKDF2:
 *
 *   passwordSalt = HKDF-SHA256(ikm = salt, salt = did, info = SUITE/password-salt)
 *   passwordPart = Argon2id(NFKD(trim(password)), passwordSalt, m=64 MiB, t=3, p=4)
 *   secretPart   = HKDF-SHA256(ikm = secretKey, salt = did, info = SUITE/secret-key)
 *   unlockKey    = passwordPart XOR secretPart
 *
 * The unlock key wraps a random key-store key with AES-256-GCM, and the
 * key-store key seals the identity key pairs (ML-KEM-1024, ML-DSA-87). Every
 * AES-GCM call uses a fresh random 96-bit nonce, prefixed to the ciphertext,
 * and binds the suite, DID and purpose as associated data.
 *
 * The Argon2id parameters are fixed by the suite, not stored with the key
 * store, so a server cannot downgrade them.
 *
 * Data a device keeps locally is sealed with a local key derived from the
 * key-store key:
 *
 *   localKey = HKDF-SHA256(ikm = keyStoreKey, salt = did, info = SUITE/local)
 *
 * It does not depend on the password, so it survives a password change.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { argon2id } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem1024 } from "@noble/post-quantum/ml-kem.js";
import {
  type CryptoSuite,
  type IdentityKeys,
  type SealedKeyStore,
  type UnlockMaterial,
  type UnlockedKeyStore,
  UnlockError,
} from "@atproto-vault/core";

export const SUITE_ID = "experimental-0";

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const NONCE_LENGTH = 12;
const SECRET_KEY_LENGTH = 32;
const ARGON2ID = { t: 3, m: 64 * 1024, p: 4, dkLen: KEY_LENGTH } as const;

const label = (purpose: string): Uint8Array => utf8ToBytes(`${SUITE_ID}/${purpose}`);

const associatedData = (did: string, purpose: string): Uint8Array =>
  utf8ToBytes(`${SUITE_ID}\u0000${did}\u0000${purpose}`);

const xor = (a: Uint8Array, b: Uint8Array): Uint8Array =>
  a.map((byte, index) => byte ^ (b[index] ?? 0));

/** Normalizes a password as 2SKD does: trimmed, then NFKD. */
export const normalizePassword = (password: string): string => password.trim().normalize("NFKD");

/** Derives the unlock key from both secrets (2SKD shape, see file header). */
export const deriveUnlockKey = (
  did: string,
  salt: Uint8Array,
  unlock: UnlockMaterial,
): Uint8Array => {
  if (unlock.secretKey.length !== SECRET_KEY_LENGTH) {
    throw new UnlockError();
  }
  const didBytes = utf8ToBytes(did);
  const passwordSalt = hkdf(sha256, salt, didBytes, label("password-salt"), KEY_LENGTH);
  const passwordPart = argon2id(
    utf8ToBytes(normalizePassword(unlock.password)),
    passwordSalt,
    ARGON2ID,
  );
  const secretPart = hkdf(sha256, unlock.secretKey, didBytes, label("secret-key"), KEY_LENGTH);
  return xor(passwordPart, secretPart);
};

/** Derives the local-storage key from the key-store key. */
const deriveLocalKey = (did: string, keyStoreKey: Uint8Array): Uint8Array =>
  hkdf(sha256, keyStoreKey, utf8ToBytes(did), label("local"), KEY_LENGTH);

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

const KEM_SECRET_LENGTH = 3168;
const KEM_PUBLIC_LENGTH = 1568;
const DSA_SECRET_LENGTH = 4896;
const DSA_PUBLIC_LENGTH = 2592;

const encodeKeys = (keys: IdentityKeys): Uint8Array =>
  concatBytes(
    keys.encryption.secretKey,
    keys.encryption.publicKey,
    keys.signing.secretKey,
    keys.signing.publicKey,
  );

const decodeKeys = (bytes: Uint8Array): IdentityKeys => {
  const expected = KEM_SECRET_LENGTH + KEM_PUBLIC_LENGTH + DSA_SECRET_LENGTH + DSA_PUBLIC_LENGTH;
  if (bytes.length !== expected) {
    throw new UnlockError();
  }
  let offset = 0;
  const take = (length: number): Uint8Array => {
    const part = bytes.slice(offset, offset + length);
    offset += length;
    return part;
  };
  return {
    encryption: { secretKey: take(KEM_SECRET_LENGTH), publicKey: take(KEM_PUBLIC_LENGTH) },
    signing: { secretKey: take(DSA_SECRET_LENGTH), publicKey: take(DSA_PUBLIC_LENGTH) },
  };
};

/** Runs `work` so that a thrown error becomes a rejected promise. */
const asPromise = <T>(work: () => T): Promise<T> =>
  new Promise((resolve) => {
    resolve(work());
  });

export const experimental0: CryptoSuite = {
  id: SUITE_ID,

  generateSecretKey: () => randomBytes(SECRET_KEY_LENGTH),

  createKeyStore: (did, unlock) =>
    asPromise(() => {
      const salt = randomBytes(SALT_LENGTH);
      const unlockKey = deriveUnlockKey(did, salt, unlock);
      const keyStoreKey = randomBytes(KEY_LENGTH);
      const kem = ml_kem1024.keygen();
      const dsa = ml_dsa87.keygen();
      const keys: IdentityKeys = {
        encryption: { publicKey: kem.publicKey, secretKey: kem.secretKey },
        signing: { publicKey: dsa.publicKey, secretKey: dsa.secretKey },
      };
      const sealed: SealedKeyStore = {
        suite: SUITE_ID,
        salt,
        wrappedKey: seal(unlockKey, keyStoreKey, associatedData(did, "key-store-key")),
        sealedKeys: seal(keyStoreKey, encodeKeys(keys), associatedData(did, "identity-keys")),
      };
      const unlocked: UnlockedKeyStore = { keys, localKey: deriveLocalKey(did, keyStoreKey) };
      return { sealed, unlocked };
    }),

  openKeyStore: (did, sealed, unlock) =>
    asPromise(() => {
      if (sealed.suite !== SUITE_ID || sealed.salt.length !== SALT_LENGTH) {
        throw new UnlockError();
      }
      const unlockKey = deriveUnlockKey(did, sealed.salt, unlock);
      const keyStoreKey = open(unlockKey, sealed.wrappedKey, associatedData(did, "key-store-key"));
      const keys = open(keyStoreKey, sealed.sealedKeys, associatedData(did, "identity-keys"));
      return { keys: decodeKeys(keys), localKey: deriveLocalKey(did, keyStoreKey) };
    }),

  sealLocal: (localKey, did, purpose, plaintext) =>
    asPromise(() => seal(localKey, plaintext, associatedData(did, `local/${purpose}`))),

  openLocal: (localKey, did, purpose, sealed) =>
    asPromise(() => open(localKey, sealed, associatedData(did, `local/${purpose}`))),
};
