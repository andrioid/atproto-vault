/**
 * The demo's stand-in PDS and identity, and what a misbehaving server can do
 * to stored revisions (SYN-04, SEC-03).
 */
import {
  AccountExistsError,
  type KeyStoreRepository,
  type MemoryVaultRepository,
  type SealedKeyStore,
} from "@atproto-vault/core";

/** A fake but well-formed `did:plc` identifier. */
export const fakeDid = (): string => {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `did:plc:${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;
};

export const memoryPds = (keyStores: Map<string, SealedKeyStore>): KeyStoreRepository => ({
  get: (did) => Promise.resolve(keyStores.get(did)),
  put: (did, sealed) => {
    if (keyStores.has(did)) {
      return Promise.reject(new AccountExistsError());
    }
    keyStores.set(did, sealed);
    return Promise.resolve();
  },
});

export const isHandle = (identifier: string): boolean =>
  /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/iu.test(identifier);

const firstRevision = async (repository: MemoryVaultRepository) => {
  const [uri] = await repository.listVaults();
  const [revision] = uri === undefined ? [] : await repository.listRevisions(uri);
  return uri === undefined || revision === undefined ? undefined : { uri, revision };
};

/** Flips one bit of a stored revision's ciphertext. False if there is none. */
export const tamperFirstRevision = async (repository: MemoryVaultRepository): Promise<boolean> => {
  const found = await firstRevision(repository);
  if (found === undefined) {
    return false;
  }
  const { uri, revision } = found;
  const ciphertext = revision.sealed.ciphertext.slice();
  ciphertext[ciphertext.length - 1] = (ciphertext.at(-1) ?? 0) ^ 1;
  repository.replaceRevision(uri, revision.sealed.id, {
    ...revision,
    sealed: { ...revision.sealed, ciphertext },
  });
  return true;
};

/** Drops a stored revision. False if there is none. */
export const dropFirstRevision = async (repository: MemoryVaultRepository): Promise<boolean> => {
  const found = await firstRevision(repository);
  if (found === undefined) {
    return false;
  }
  repository.dropRevision(found.uri, found.revision.sealed.id);
  return true;
};
