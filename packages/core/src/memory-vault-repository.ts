import { RecordExistsError } from "./errors/record-exists-error.ts";
import type { StoredEnvelope, StoredRevision, VaultRepository } from "./vault.ts";
import type { CachedVault, VaultCacheStore } from "./vault-cache.ts";

/** One vault's records, as an in-memory PDS would hold them. */
export interface MemoryVault {
  readonly envelopes: Map<string, StoredEnvelope>;
  readonly revisions: Map<string, StoredRevision>;
}

export interface MemoryVaultRepository extends VaultRepository {
  readonly vaults: Map<string, MemoryVault>;
  /**
   * Overwrites a stored revision, as a malicious server could. Clients must
   * detect it (SEC-03).
   */
  readonly replaceRevision: (vault: string, id: string, revision: StoredRevision) => void;
  /** Drops a stored revision, as a malicious or faulty server could (SYN-04). */
  readonly dropRevision: (vault: string, id: string) => void;
}

/** Adds `value` under `key` unless present, as a create-only PDS write does. */
const createOnly = <V>(map: Map<string, V>, key: string, value: V, what: string): Promise<void> => {
  if (map.has(key)) {
    return Promise.reject(new RecordExistsError(what));
  }
  map.set(key, value);
  return Promise.resolve();
};

/**
 * A `VaultRepository` held in memory, for tests and the site's demo. It
 * behaves like the PDS: writes are create-only. `uriFor` turns a space key
 * into a vault reference.
 */
export const memoryVaultRepository = (
  uriFor: (spaceKey: string) => string,
  vaults = new Map<string, MemoryVault>(),
): MemoryVaultRepository => {
  let writes = 0;
  const changed = (): void => {
    writes += 1;
  };
  const vault = (uri: string): MemoryVault => {
    const found = vaults.get(uri);
    if (found === undefined) {
      throw new Error(`No such vault: ${uri}`);
    }
    return found;
  };
  return {
    vaults,
    listVaults: () => Promise.resolve([...vaults.keys()]),
    createVault: async (spaceKey) => {
      const uri = uriFor(spaceKey);
      await createOnly(vaults, uri, { envelopes: new Map(), revisions: new Map() }, "Vault");
      return uri;
    },
    getEnvelope: (uri, recipient) => Promise.resolve(vault(uri).envelopes.get(recipient)),
    putEnvelope: (uri, envelope) =>
      createOnly(vault(uri).envelopes, envelope.recipient, envelope, "Envelope"),
    replaceRevision: (uri, id, revision) => {
      vault(uri).revisions.set(id, revision);
      changed();
    },
    dropRevision: (uri, id) => {
      vault(uri).revisions.delete(id);
      changed();
    },
    marker: () => Promise.resolve(String(writes)),
    listRevisions: (uri) => Promise.resolve([...vault(uri).revisions.values()]),
    deleteRevision: (uri, id) => {
      if (vault(uri).revisions.delete(id)) {
        changed();
      }
      return Promise.resolve();
    },
    putRevision: async (uri, revision) => {
      await createOnly(vault(uri).revisions, revision.sealed.id, revision, "Revision");
      changed();
    },
  };
};

/** A `VaultCacheStore` held in memory, for tests and the site's demo. */
export const memoryVaultCacheStore = (): VaultCacheStore => {
  const vaults = new Map<string, CachedVault>();
  return {
    list: () => Promise.resolve([...vaults.values()]),
    get: (uri) => Promise.resolve(vaults.get(uri)),
    set: (cached) => {
      vaults.set(cached.uri, cached);
      return Promise.resolve();
    },
  };
};
