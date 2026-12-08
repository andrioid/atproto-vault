/**
 * The extension's vault client for the site demo. It runs the real core and
 * the `experimental-0` suite in the visitor's browser, against an in-memory
 * stand-in for the PDS. Sign-in is simulated, and nothing leaves the page:
 * reloading resets everything. The personal vault comes with the account, as
 * in the extension (RFC 008).
 */
import {
  type AccountDeps,
  AccountExistsError,
  type KeyStoreRepository,
  type Login,
  type LoginEntry,
  type LoginParent,
  type MemoryVaultRepository,
  type OpenVault,
  type SealedKeyStore,
  type StoredRevision,
  type UnlockedAccount,
  type VaultDeps,
  createAccount,
  formatSecretKey,
  hasAccount,
  listLogins,
  memoryVaultRepository,
  openPersonalVault,
  parseSecretKey,
  saveLogin,
  unlockAccount,
} from "@atproto-vault/core";
import { experimental0 } from "@atproto-vault/crypto";
import type { VaultClient, VaultStatus } from "@atproto-vault/browser-extension/ui";

/** What the stand-in PDS holds for one account: ciphertext only. */
export interface StoredAccount {
  readonly did: string;
  readonly keyStore: SealedKeyStore;
  readonly vaults: readonly {
    readonly uri: string;
    readonly revisions: readonly StoredRevision[];
  }[];
}

export interface DemoVault {
  readonly client: VaultClient;
  /** What the stand-in PDS holds. */
  readonly stored: () => readonly StoredAccount[];
  /** Forgets this device's copy of the secret key and locks, as on a new device. */
  readonly newDevice: () => void;
  /**
   * Has the stand-in PDS flip one bit in a stored revision, as a malicious
   * server could. Resolves to false if there is nothing to tamper with.
   */
  readonly tamper: () => Promise<boolean>;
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
  readonly #vaultRepositories = new Map<string, MemoryVaultRepository>();
  #did: string | undefined;
  #account: UnlockedAccount | undefined;
  #vault: OpenVault | undefined;

  public readonly status = async (): Promise<VaultStatus> => ({
    did: this.#did,
    signedIn: this.#did !== undefined,
    hasAccount: this.#did !== undefined && (await hasAccount(this.#deps, this.#did)),
    hasSecretKey: this.#did !== undefined && this.#secretKeys.has(this.#did),
    unlocked: this.#account !== undefined,
  });

  public readonly signIn = (identifier: string): Promise<VaultStatus> => {
    if (!isHandle(identifier)) {
      return Promise.reject(new Error(`Not a handle: ${identifier}`));
    }
    const handle = identifier.toLowerCase();
    const did = this.#dids.get(handle) ?? fakeDid();
    this.#dids.set(handle, did);
    this.#did = did;
    this.#lockNow();
    return this.status();
  };

  public readonly createAccount = async (password: string): Promise<string> => {
    const did = this.#requireDid();
    const created = await createAccount(this.#deps, did, password);
    this.#secretKeys.set(did, created.secretKey);
    this.#account = created;
    await this.#openVault();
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
    this.#account = await unlockAccount(this.#deps, did, { password, secretKey });
    this.#secretKeys.set(did, secretKey);
    return this.status();
  };

  public readonly lock = (): Promise<void> => {
    this.#lockNow();
    return Promise.resolve();
  };

  public readonly listLogins = async (): Promise<readonly LoginEntry[]> => {
    const { deps, vault } = await this.#openVault();
    return listLogins(deps, vault);
  };

  public readonly saveLogin = async (
    login: Login,
    parent: LoginParent | undefined,
  ): Promise<LoginEntry> => {
    const { deps, vault } = await this.#openVault();
    return saveLogin(deps, vault, login, parent);
  };

  public readonly stored = (): readonly StoredAccount[] =>
    [...this.#keyStores.keys()].flatMap((did) => {
      const keyStore = this.#keyStores.get(did);
      const vaults = [...(this.#vaultRepositories.get(did)?.vaults ?? new Map()).entries()].map(
        ([uri, vault]: readonly [string, { readonly revisions: Map<string, StoredRevision> }]) => ({
          uri,
          revisions: [...vault.revisions.values()],
        }),
      );
      return keyStore === undefined ? [] : [{ did, keyStore, vaults }];
    });

  public readonly newDevice = (): void => {
    this.#secretKeys.clear();
    this.#lockNow();
  };

  public readonly tamper = async (): Promise<boolean> => {
    const did = this.#requireDid();
    const repository = this.#vaultRepository(did);
    const [uri] = await repository.listVaults();
    const [revision] = uri === undefined ? [] : await repository.listRevisions(uri);
    if (uri === undefined || revision === undefined) {
      return false;
    }
    const ciphertext = revision.sealed.ciphertext.slice();
    ciphertext[ciphertext.length - 1] = (ciphertext.at(-1) ?? 0) ^ 1;
    repository.replaceRevision(uri, revision.sealed.id, {
      ...revision,
      sealed: { ...revision.sealed, ciphertext },
    });
    return true;
  };

  readonly #lockNow = (): void => {
    this.#account = undefined;
    this.#vault = undefined;
  };

  readonly #vaultRepository = (did: string): MemoryVaultRepository => {
    const existing = this.#vaultRepositories.get(did);
    if (existing !== undefined) {
      return existing;
    }
    const created = memoryVaultRepository(
      (spaceKey) => `at:space/${did}/org.scrolls.vault.vault/${spaceKey}`,
    );
    this.#vaultRepositories.set(did, created);
    return created;
  };

  /** Opens the personal vault, creating it on first use (RFC 008). */
  readonly #openVault = async (): Promise<{ deps: VaultDeps; vault: OpenVault }> => {
    const did = this.#requireDid();
    if (this.#account === undefined) {
      throw new Error("Unlock first");
    }
    const deps: VaultDeps = {
      suites: [experimental0],
      vaults: this.#vaultRepository(did),
      randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    };
    this.#vault ??= await openPersonalVault(deps, did, this.#account);
    return { deps, vault: this.#vault };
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
  return { client: demo, stored: demo.stored, newDevice: demo.newDevice, tamper: demo.tamper };
};
