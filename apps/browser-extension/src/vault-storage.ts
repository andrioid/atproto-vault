/**
 * Device-local storage adapters for the key holder.
 */
import type {
  CachedVault,
  CryptoSuite,
  KeyStoreCache,
  SealedKeyStore,
  StoredEnvelope,
  StoredRevision,
  VaultCacheStore,
} from "@atproto-vault/core";
import type { SessionStorage } from "@atproto-vault/atproto";
import { dbDelete, dbGet, dbGetAll, dbSet } from "./local-db.ts";

const isSealedKeyStore = (value: unknown): value is SealedKeyStore =>
  typeof value === "object" &&
  value !== null &&
  "suite" in value &&
  typeof value.suite === "string" &&
  "salt" in value &&
  value.salt instanceof Uint8Array &&
  "wrappedKey" in value &&
  value.wrappedKey instanceof Uint8Array &&
  "sealedKeys" in value &&
  value.sealedKeys instanceof Uint8Array;

/** The cached key store: ciphertext, safe on disk (RFC 008). */
export const keyStoreCache: KeyStoreCache = {
  get: async (did) => {
    const value = await dbGet("keyStores", did);
    return isSealedKeyStore(value) ? value : undefined;
  },
  set: (did, sealed) => dbSet("keyStores", did, sealed),
};

/** The secret key stored on this enrolled device (RFC 003). */
export const secretKeys = {
  get: async (did: string): Promise<Uint8Array | undefined> => {
    const value = await dbGet("secretKeys", did);
    return value instanceof Uint8Array ? value : undefined;
  },
  set: (did: string, secretKey: Uint8Array): Promise<void> => dbSet("secretKeys", did, secretKey),
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isEnvelope = (value: unknown): value is StoredEnvelope =>
  isObject(value) &&
  typeof value["suite"] === "string" &&
  typeof value["recipient"] === "string" &&
  value["envelope"] instanceof Uint8Array;

const isRevision = (value: unknown): value is StoredRevision =>
  isObject(value) &&
  typeof value["secret"] === "string" &&
  isStrings(value["parents"]) &&
  typeof value["author"] === "string" &&
  isObject(value["sealed"]) &&
  typeof value["sealed"]["suite"] === "string" &&
  typeof value["sealed"]["id"] === "string" &&
  value["sealed"]["ciphertext"] instanceof Uint8Array &&
  value["sealed"]["signature"] instanceof Uint8Array;

const isCachedVault = (value: unknown): value is CachedVault =>
  isObject(value) &&
  typeof value["uri"] === "string" &&
  isEnvelope(value["envelope"]) &&
  Array.isArray(value["revisions"]) &&
  value["revisions"].every((item) => isRevision(item)) &&
  isStrings(value["unsynced"]) &&
  (value["marker"] === undefined || typeof value["marker"] === "string");

/**
 * Cached vaults of `did`'s own account (RFC 005, SYN-01): revisions as stored
 * on the PDS, encrypted and signed, so safe on disk. Signatures are checked
 * again on every read.
 */
export const vaultCacheFor = (did: string): VaultCacheStore => {
  const own = `at:space/${did}/`;
  return {
    list: async () =>
      (await dbGetAll("vaults")).filter(
        (value): value is CachedVault => isCachedVault(value) && value.uri.startsWith(own),
      ),
    get: async (uri) => {
      const value = await dbGet("vaults", uri);
      return isCachedVault(value) ? value : undefined;
    },
    set: (vault) => dbSet("vaults", vault.uri, vault),
  };
};

export const lastDid = {
  get: async (): Promise<string | undefined> => {
    const value = await dbGet("meta", "lastDid");
    return typeof value === "string" ? value : undefined;
  },
  set: (did: string): Promise<void> => dbSet("meta", "lastDid", did),
};

interface Sealer {
  readonly suite: CryptoSuite;
  readonly localKey: Uint8Array;
  readonly did: string;
}

const PURPOSE = "oauth-session";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * OAuth session storage that is encrypted under the vault (RFC 008). While
 * the vault is locked, sessions live only in memory; once `attach` provides
 * the local key, they are sealed and written to IndexedDB.
 */
export class SealedSessionStorage implements SessionStorage {
  readonly #memory = new Map<string, string>();
  #sealer: Sealer | undefined;

  public readonly get = async (key: string): Promise<string | undefined> => {
    const inMemory = this.#memory.get(key);
    if (inMemory !== undefined || this.#sealer === undefined) {
      return inMemory;
    }
    const stored = await dbGet("sessions", key);
    if (!(stored instanceof Uint8Array)) {
      return undefined;
    }
    const { suite, localKey, did } = this.#sealer;
    const text = decoder.decode(await suite.openLocal(localKey, did, PURPOSE, stored));
    this.#memory.set(key, text);
    return text;
  };

  public readonly set = async (key: string, value: string): Promise<void> => {
    this.#memory.set(key, value);
    await this.#persist(key, value);
  };

  public readonly delete = async (key: string): Promise<void> => {
    this.#memory.delete(key);
    await dbDelete("sessions", key);
  };

  /** Starts sealing to disk, and seals anything held in memory so far. */
  public readonly attach = async (sealer: Sealer): Promise<void> => {
    this.#sealer = sealer;
    await Promise.all(
      [...this.#memory].map(([key, value]: readonly [string, string]) => this.#persist(key, value)),
    );
  };

  readonly #persist = async (key: string, value: string): Promise<void> => {
    if (this.#sealer === undefined) {
      return;
    }
    const { suite, localKey, did } = this.#sealer;
    await dbSet(
      "sessions",
      key,
      await suite.sealLocal(localKey, did, PURPOSE, encoder.encode(value)),
    );
  };
}
