/**
 * The unlocked personal vault in the key holder, with its device cache and
 * sync (RFC 005, SYN-01, SYN-02, SYN-04). Lives only while unlocked.
 */
import { randomBytes } from "@atproto-vault/adapter-web";
import {
  IntegrityError,
  type LoginEntry,
  type OpenVault,
  type UnlockedAccount,
  type VaultDeps,
  cachedVaultRepository,
  listLogins,
  openPersonalVault,
  syncVault,
} from "@atproto-vault/core";
import { experimental0 } from "@atproto-vault/crypto";
import { type PdsSession, spacesVaultRepository } from "@atproto-vault/atproto";
import { integrityWarning, syncWarning } from "./ui/sync-text.ts";
import type { SyncStatus } from "./ui/vault-client.ts";
import { vaultCacheFor } from "./vault-storage.ts";

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** The PDS session as the key holder has it. */
export interface PdsAccess {
  /** The session if there is one, without network calls. */
  readonly current: () => PdsSession | undefined;
  /** The session, restoring it if needed; undefined while offline. */
  readonly connect: () => Promise<PdsSession | undefined>;
}

export class VaultSession {
  readonly #did: string;
  readonly #account: UnlockedAccount;
  readonly #pds: PdsAccess;
  readonly #store;
  #opening: Promise<OpenVault> | undefined;
  #vaultUri: string | undefined;
  #syncing: Promise<void> | undefined;
  #online = false;
  #warning: string | undefined;

  public constructor(did: string, account: UnlockedAccount, pds: PdsAccess) {
    this.#did = did;
    this.#account = account;
    this.#pds = pds;
    this.#store = vaultCacheFor(did);
  }

  /** Deps that read from the cache and, when connected, write through to the PDS. */
  public readonly deps = (): VaultDeps => {
    const pds = this.#pds.current();
    return {
      suites: [experimental0],
      vaults: cachedVaultRepository(
        this.#store,
        pds === undefined ? undefined : spacesVaultRepository(pds),
      ),
      randomBytes,
    };
  };

  /** The personal vault, created with the account on first use (RFC 008). */
  public readonly vault = (): Promise<OpenVault> => {
    this.#opening ??= openPersonalVault(this.deps(), this.#did, this.#account)
      .then((vault) => {
        this.#vaultUri = vault.uri;
        return vault;
      })
      .catch((error: unknown) => {
        this.#opening = undefined;
        throw error;
      });
    return this.#opening;
  };

  /** The logins, from the cache. */
  public readonly logins = async (): Promise<LoginEntry[]> =>
    listLogins(this.deps(), await this.vault());

  /** Syncs now, joining a sync already running. Never rejects. */
  public readonly sync = (): Promise<void> => {
    this.#syncing ??= this.#runSync().finally(() => {
      this.#syncing = undefined;
    });
    return this.#syncing;
  };

  /** Syncs, waiting at most `ms` before carrying on with the cache. */
  public readonly syncWithin = (ms: number): Promise<void> =>
    Promise.race([this.sync(), sleep(ms)]);

  public readonly status = async (): Promise<SyncStatus> => {
    const cached = this.#vaultUri === undefined ? undefined : await this.#store.get(this.#vaultUri);
    return {
      online: this.#online,
      unsynced: cached?.unsynced.length ?? 0,
      warning: this.#warning,
    };
  };

  readonly #runSync = async (): Promise<void> => {
    try {
      const vault = await this.vault();
      const pds = await this.#pds.connect();
      if (pds === undefined) {
        this.#online = false;
        return;
      }
      const report = await syncVault(this.deps(), this.#store, spacesVaultRepository(pds), vault);
      this.#online = true;
      // A warning stays until the vault locks.
      this.#warning = syncWarning(report) ?? this.#warning;
    } catch (error) {
      if (error instanceof IntegrityError) {
        this.#online = true;
        this.#warning = integrityWarning(error);
      } else {
        this.#online = false;
      }
    }
  };
}
