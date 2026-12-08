import { AccountExistsError } from "./errors/account-exists-error.ts";
import { UnsupportedSuiteError } from "./errors/unsupported-suite-error.ts";
import type { CryptoSuite, SealedKeyStore, UnlockMaterial, UnlockedKeyStore } from "./crypto.ts";

/**
 * Where the account key store lives: its own private Space on the user's PDS
 * (RFC 002). Injected so the core stays free of network code (ARC-02).
 */
export interface KeyStoreRepository {
  /** Resolves to undefined if the account has no key store yet. */
  readonly get: (did: string) => Promise<SealedKeyStore | undefined>;
  /**
   * Create-only: rejects with `AccountExistsError` if a key store already
   * exists, so two devices can't replace each other's key store.
   */
  readonly put: (did: string, sealed: SealedKeyStore) => Promise<void>;
}

export interface AccountDeps {
  readonly suites: readonly CryptoSuite[];
  readonly keyStores: KeyStoreRepository;
}

/** Result of creating an account: the caller must show the secret key once. */
export interface CreatedAccount {
  readonly secretKey: Uint8Array;
  readonly unlocked: UnlockedKeyStore;
  /** The suite that created the account, for local sealing. */
  readonly suite: CryptoSuite;
}

/** An unlocked account: its keys and the suite that opened them. */
export interface UnlockedAccount {
  readonly unlocked: UnlockedKeyStore;
  readonly suite: CryptoSuite;
}

/** Whether the user's PDS already holds a key store (RFC 008, first run). */
export const hasAccount = async (deps: AccountDeps, did: string): Promise<boolean> =>
  (await deps.keyStores.get(did)) !== undefined;

/**
 * Creates the account key store with a new secret key, using the first
 * suite in `deps.suites` (UNL-01).
 */
export const createAccount = async (
  deps: AccountDeps,
  did: string,
  password: string,
): Promise<CreatedAccount> => {
  const [suite] = deps.suites;
  if (suite === undefined) {
    throw new UnsupportedSuiteError("(none configured)");
  }
  if (await hasAccount(deps, did)) {
    throw new AccountExistsError();
  }
  const secretKey = suite.generateSecretKey();
  const { sealed, unlocked } = await suite.createKeyStore(did, {
    password,
    secretKey,
  });
  await deps.keyStores.put(did, sealed);
  return { secretKey, unlocked, suite };
};

/**
 * Opens the account key store with the master password and secret key
 * (UNL-01). Rejects with `UnlockError` on wrong material or tampering.
 */
export const unlockAccount = async (
  deps: AccountDeps,
  did: string,
  unlock: UnlockMaterial,
): Promise<UnlockedAccount> => {
  const sealed = await deps.keyStores.get(did);
  if (sealed === undefined) {
    throw new Error("No account key store");
  }
  const suite = deps.suites.find((candidate) => candidate.id === sealed.suite);
  if (suite === undefined) {
    throw new UnsupportedSuiteError(sealed.suite);
  }
  return { unlocked: await suite.openKeyStore(did, sealed, unlock), suite };
};
