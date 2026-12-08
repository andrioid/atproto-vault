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

/** What a vault key envelope is bound to (RFC 006). */
export interface EnvelopeContext {
  /** The vault's Space reference. */
  readonly vault: string;
  /** DID of the member who can open the envelope. */
  readonly recipient: string;
}

/**
 * The visible fields of a revision (RFC 005). Its encryption and signature
 * bind all of them.
 */
export interface RevisionHeader {
  /** The vault's Space reference. */
  readonly vault: string;
  /** Opaque, random ID of the secret this revision belongs to. */
  readonly secret: string;
  /** IDs of the revisions this one replaces; empty for a new secret. */
  readonly parents: readonly string[];
  /** DID of the member who wrote it. */
  readonly author: string;
}

/** A revision's encrypted and signed content. */
export interface SealedRevision {
  readonly suite: string;
  /**
   * Content address, computed by the suite from everything else in the
   * revision. It names the record, so a server can't relabel one.
   */
  readonly id: string;
  readonly ciphertext: Uint8Array;
  readonly signature: Uint8Array;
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
  /** Generates a random vault key. */
  readonly generateVaultKey: () => Uint8Array;
  /** Encrypts a vault key to a member's encryption public key (RFC 006). */
  readonly wrapVaultKey: (
    recipientPublicKey: Uint8Array,
    context: EnvelopeContext,
    vaultKey: Uint8Array,
  ) => Promise<Uint8Array>;
  /**
   * Opens an envelope with the recipient's encryption key pair. Rejects with
   * `IntegrityError` if it fails authentication or names another context.
   */
  readonly unwrapVaultKey: (
    recipient: KeyPair,
    context: EnvelopeContext,
    envelope: Uint8Array,
  ) => Promise<Uint8Array>;
  /** Encrypts a revision's content under the vault key and signs it. */
  readonly sealRevision: (
    vaultKey: Uint8Array,
    author: KeyPair,
    header: RevisionHeader,
    plaintext: Uint8Array,
  ) => Promise<SealedRevision>;
  /**
   * Checks a revision's ID and its author's signature, then decrypts it.
   * Rejects with `IntegrityError` if any check fails.
   */
  readonly openRevision: (
    vaultKey: Uint8Array,
    authorPublicKey: Uint8Array,
    header: RevisionHeader,
    sealed: SealedRevision,
  ) => Promise<Uint8Array>;
}
