import type { StoredEnvelope, StoredRevision, VaultRepository } from "./vault.ts";

/** Raised when a create-only write targets a record that already exists. */
export class RecordExistsError extends Error {
  public constructor(what: string) {
    super(`${what} already exists`);
    this.name = "RecordExistsError";
  }
}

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
}

/**
 * A `VaultRepository` held in memory, for tests and the site's demo. It
 * behaves like the PDS: writes are create-only. `uriFor` turns a space key
 * into a vault reference.
 */
export const memoryVaultRepository = (
  uriFor: (spaceKey: string) => string,
  vaults = new Map<string, MemoryVault>(),
): MemoryVaultRepository => {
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
    createVault: (spaceKey) => {
      const uri = uriFor(spaceKey);
      if (vaults.has(uri)) {
        return Promise.reject(new RecordExistsError("Vault"));
      }
      vaults.set(uri, { envelopes: new Map(), revisions: new Map() });
      return Promise.resolve(uri);
    },
    getEnvelope: (uri, recipient) => Promise.resolve(vault(uri).envelopes.get(recipient)),
    putEnvelope: (uri, envelope) => {
      const { envelopes } = vault(uri);
      if (envelopes.has(envelope.recipient)) {
        return Promise.reject(new RecordExistsError("Envelope"));
      }
      envelopes.set(envelope.recipient, envelope);
      return Promise.resolve();
    },
    replaceRevision: (uri, id, revision) => {
      vault(uri).revisions.set(id, revision);
    },
    listRevisions: (uri) => Promise.resolve([...vault(uri).revisions.values()]),
    putRevision: (uri, revision) => {
      const { revisions } = vault(uri);
      if (revisions.has(revision.sealed.id)) {
        return Promise.reject(new RecordExistsError("Revision"));
      }
      revisions.set(revision.sealed.id, revision);
      return Promise.resolve();
    },
  };
};
