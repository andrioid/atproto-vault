/**
 * The crypto adapter boundary (RFC 002). The core never calls cryptographic
 * primitives itself: it asks a suite, identified by `id`, to perform
 * protocol-level operations. Suites are pluggable and none is settled
 * (RFC 002, Decisions).
 */

/** What a user presents to unlock in standard mode (UNL-01). */
export interface UnlockMaterial {
  readonly password: string;
  readonly secretKey: Uint8Array;
}

/** A user's identity key pairs, once the key store is open (RFC 001 §3.3). */
export interface IdentityKeys {
  readonly encryption: KeyPair;
  readonly signing: KeyPair;
}

/** What an open key store yields. */
export interface UnlockedKeyStore {
  readonly keys: IdentityKeys;
  /**
   * Symmetric key for data this device stores locally, such as the encrypted
   * OAuth session (RFC 008). It survives a password change.
   */
  readonly localKey: Uint8Array;
}

export interface KeyPair {
  readonly publicKey: Uint8Array;
  readonly secretKey: Uint8Array;
}

/**
 * The encrypted account key store as stored on the PDS. Only `suite` is
 * read by the core; the rest is the suite's own format.
 */
export interface SealedKeyStore {
  readonly suite: string;
  readonly salt: Uint8Array;
  readonly wrappedKey: Uint8Array;
  readonly sealedKeys: Uint8Array;
}

export interface CryptoSuite {
  /** Explicit suite identifier carried by every object it produces (CNF-03). */
  readonly id: string;
  /** Generates a new software secret key (UNL-01). */
  readonly generateSecretKey: () => Uint8Array;
  /** Creates identity keys and seals them under the unlock material. */
  readonly createKeyStore: (
    did: string,
    unlock: UnlockMaterial,
  ) => Promise<{ sealed: SealedKeyStore; unlocked: UnlockedKeyStore }>;
  /**
   * Opens a key store. Rejects with `UnlockError` if the unlock material is
   * wrong or the key store was modified (SEC-03).
   */
  readonly openKeyStore: (
    did: string,
    sealed: SealedKeyStore,
    unlock: UnlockMaterial,
  ) => Promise<UnlockedKeyStore>;
  /** Encrypts data this device keeps locally, bound to `did` and `purpose`. */
  readonly sealLocal: (
    localKey: Uint8Array,
    did: string,
    purpose: string,
    plaintext: Uint8Array,
  ) => Promise<Uint8Array>;
  /** Reverses `sealLocal`. Rejects with `UnlockError` on tampering. */
  readonly openLocal: (
    localKey: Uint8Array,
    did: string,
    purpose: string,
    sealed: Uint8Array,
  ) => Promise<Uint8Array>;
}
