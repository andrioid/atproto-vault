import type { KeyStoreRepository } from "./account.ts";
import type { SealedKeyStore } from "./crypto.ts";

/**
 * A device-local copy of the account key store. It holds only ciphertext, so
 * it may live on disk (RFC 008).
 */
export interface KeyStoreCache {
  readonly get: (did: string) => Promise<SealedKeyStore | undefined>;
  readonly set: (did: string, sealed: SealedKeyStore) => Promise<void>;
}

/**
 * Reads the key store from the local cache first, so unlocking works without
 * the PDS, and falls back to `remote` (filling the cache). Writes go to
 * `remote` first, then to the cache.
 *
 * `remote` may be absent before the user has signed in, in which case only
 * the cache is consulted.
 */
export const cachedKeyStoreRepository = (
  cache: KeyStoreCache,
  remote?: KeyStoreRepository,
): KeyStoreRepository => ({
  get: async (did) => {
    const cached = await cache.get(did);
    if (cached !== undefined || remote === undefined) {
      return cached;
    }
    const fetched = await remote.get(did);
    if (fetched !== undefined) {
      await cache.set(did, fetched);
    }
    return fetched;
  },
  put: async (did, sealed) => {
    if (remote === undefined) {
      throw new Error("Creating a key store needs a PDS session");
    }
    await remote.put(did, sealed);
    await cache.set(did, sealed);
  },
});
