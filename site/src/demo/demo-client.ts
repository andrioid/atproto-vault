/**
 * The extension's vault client for the site demo. It runs the real core and
 * the `experimental-0` suite in the visitor's browser, against an in-memory
 * stand-in for the PDS. Sign-in is simulated, and nothing leaves the page:
 * reloading resets everything.
 */
import {
  type AccountDeps,
  type KeyStoreRepository,
  type SealedKeyStore,
  AccountExistsError,
  createAccount,
  formatSecretKey,
  hasAccount,
  parseSecretKey,
  unlockAccount,
} from "@atproto-vault/core";
import { experimental0 } from "@atproto-vault/crypto";
import type { VaultClient, VaultStatus } from "@atproto-vault/browser-extension/ui";

/** What the stand-in PDS holds for one account: ciphertext only. */
export interface StoredKeyStore {
  readonly did: string;
  readonly sealed: SealedKeyStore;
}

export interface DemoVault {
  readonly client: VaultClient;
  /** The key stores on the stand-in PDS. */
  readonly stored: () => readonly StoredKeyStore[];
  /** Forgets this device's copy of the secret key and locks, as on a new device. */
  readonly newDevice: () => void;
}

/** A fake but well-formed `did:plc` identifier. */
const fakeDid = (): string => {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `did:plc:${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
};

const memoryPds = (keyStores: Map<string, SealedKeyStore>): KeyStoreRepository => ({
  get: (did) => Promise.resolve(keyStores.get(did)),
  put: (did, sealed) => {
    if (keyStores.has(did)) {
      return Promise.reject(new AccountExistsError());
    }
    keyStores.set(did, sealed);
    return Promise.resolve();
  },
});

const isHandle = (identifier: string): boolean =>
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/iu.test(identifier);

/** One visitor's demo: a device (secret keys, lock state) and the stand-in PDS. */
class Demo implements VaultClient {
  readonly #keyStores = new Map<string, SealedKeyStore>();
  readonly #deps: AccountDeps = { suites: [experimental0], keyStores: memoryPds(this.#keyStores) };
  readonly #secretKeys = new Map<string, Uint8Array>();
  readonly #dids = new Map<string, string>();
  #did: string | undefined;
  #unlocked = false;

  public readonly status = async (): Promise<VaultStatus> => ({
    did: this.#did,
    signedIn: this.#did !== undefined,
    hasAccount: this.#did !== undefined && (await hasAccount(this.#deps, this.#did)),
    hasSecretKey: this.#did !== undefined && this.#secretKeys.has(this.#did),
    unlocked: this.#unlocked,
  });

  public readonly signIn = (identifier: string): Promise<VaultStatus> => {
    if (!isHandle(identifier)) {
      return Promise.reject(new Error(`Not a handle: ${identifier}`));
    }
    const handle = identifier.toLowerCase();
    const did = this.#dids.get(handle) ?? fakeDid();
    this.#dids.set(handle, did);
    this.#did = did;
    this.#unlocked = false;
    return this.status();
  };

  public readonly createAccount = async (password: string): Promise<string> => {
    const did = this.#requireDid();
    const created = await createAccount(this.#deps, did, password);
    this.#secretKeys.set(did, created.secretKey);
    this.#unlocked = true;
    return formatSecretKey(created.secretKey);
  };

  public readonly unlock = async (
    password: string,
    typedSecretKey: string | undefined,
  ): Promise<VaultStatus> => {
    const did = this.#requireDid();
    const secretKey =
      typedSecretKey === undefined ? this.#secretKeys.get(did) : parseSecretKey(typedSecretKey);
    if (secretKey === undefined) {
      throw new Error("Enter your secret key");
    }
    await unlockAccount(this.#deps, did, { password, secretKey });
    this.#secretKeys.set(did, secretKey);
    this.#unlocked = true;
    return this.status();
  };

  public readonly lock = (): Promise<void> => {
    this.#unlocked = false;
    return Promise.resolve();
  };

  public readonly stored = (): readonly StoredKeyStore[] =>
    [...this.#keyStores.keys()].flatMap((did) => {
      const sealed = this.#keyStores.get(did);
      return sealed === undefined ? [] : [{ did, sealed }];
    });

  public readonly newDevice = (): void => {
    this.#secretKeys.clear();
    this.#unlocked = false;
  };

  readonly #requireDid = (): string => {
    if (this.#did === undefined) {
      throw new Error("Sign in first");
    }
    return this.#did;
  };
}

export const createDemoVault = (): DemoVault => {
  const demo = new Demo();
  return { client: demo, stored: demo.stored, newDevice: demo.newDevice };
};
