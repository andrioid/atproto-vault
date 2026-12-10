/**
 * The device's copy of a vault, for offline use (RFC 005, SYN-01).
 *
 * The cache holds the vault's key envelope and every revision the device has
 * seen, as stored on the PDS: encrypted and signed, not sealed again. Reads
 * come from the cache. Saves go to the cache first and are uploaded when the
 * PDS is reachable; `syncVault` exchanges what each side is missing and
 * removes the history of deleted secrets from both (ITM-04).
 */
import { RecordExistsError } from "./errors/record-exists-error.ts";
import { deletedHistory } from "./heads.ts";
import {
  type OpenVault,
  type StoredEnvelope,
  type StoredRevision,
  type VaultDeps,
  type VaultRepository,
  readRevisions,
} from "./vault.ts";

/** One cached vault. */
export interface CachedVault {
  readonly uri: string;
  readonly envelope: StoredEnvelope;
  readonly revisions: readonly StoredRevision[];
  /** IDs of revisions the PDS isn't known to hold yet. */
  readonly unsynced: readonly string[];
  /** The PDS's marker after the last sync, if it offers one. */
  readonly marker?: string | undefined;
}

/** Device storage for cached vaults; safe on disk (RFC 005). */
export interface VaultCacheStore {
  readonly list: () => Promise<readonly CachedVault[]>;
  readonly get: (uri: string) => Promise<CachedVault | undefined>;
  readonly set: (vault: CachedVault) => Promise<void>;
}

/** What one sync did. */
export interface SyncReport {
  /** Revisions new from the PDS. */
  readonly downloaded: number;
  /** Revisions uploaded to the PDS. */
  readonly uploaded: number;
  /**
   * Revisions the PDS had stored but no longer lists, or now serves with
   * different content. The device keeps its copy and uploads it again
   * (SYN-04).
   */
  readonly missing: number;
  readonly altered: number;
  /** Revisions removed because their secret was deleted (ITM-04). */
  readonly removed: number;
}

/** Uploads a revision; one the PDS already holds counts as uploaded. */
const upload = async (
  remote: VaultRepository,
  uri: string,
  revision: StoredRevision,
): Promise<void> => {
  try {
    await remote.putRevision(uri, revision);
  } catch (error) {
    if (!(error instanceof RecordExistsError)) {
      throw error;
    }
  }
};

const requireCached = async (store: VaultCacheStore, uri: string): Promise<CachedVault> => {
  const cached = await store.get(uri);
  if (cached === undefined) {
    throw new Error(`Vault not cached: ${uri}`);
  }
  return cached;
};

/** Saves a revision in the cache, then tries to upload it. */
const putCachedRevision = async (
  store: VaultCacheStore,
  remote: VaultRepository | undefined,
  uri: string,
  revision: StoredRevision,
): Promise<void> => {
  const cached = await requireCached(store, uri);
  const { id } = revision.sealed;
  await store.set({
    ...cached,
    revisions: [...cached.revisions, revision],
    unsynced: [...cached.unsynced, id],
  });
  if (remote === undefined) {
    return;
  }
  try {
    await upload(remote, uri, revision);
  } catch {
    // Offline or failing: the next sync uploads it.
    return;
  }
  const latest = await requireCached(store, uri);
  await store.set({ ...latest, unsynced: latest.unsynced.filter((item) => item !== id) });
};

/**
 * A `VaultRepository` that reads from the device's cache. `store` must hold
 * only the signed-in account's vaults. With `remote` (the
 * PDS), it fills the cache from there on first use and uploads each saved
 * revision right away; if that upload fails, the revision waits for the next
 * sync. Without `remote`, the device is offline.
 */
export const cachedVaultRepository = (
  store: VaultCacheStore,
  remote?: VaultRepository,
): VaultRepository => ({
  listVaults: async () => {
    const cached = (await store.list()).map((vault) => vault.uri);
    const listed = remote === undefined ? [] : await remote.listVaults().catch(() => []);
    return [...new Set([...cached, ...listed])];
  },
  createVault: (spaceKey) => {
    if (remote === undefined) {
      return Promise.reject(new Error("Creating a vault needs your PDS"));
    }
    return remote.createVault(spaceKey);
  },
  getEnvelope: async (uri, recipient) => {
    const cached = await store.get(uri);
    if (cached?.envelope.recipient === recipient || remote === undefined) {
      return cached?.envelope.recipient === recipient ? cached.envelope : undefined;
    }
    const envelope = await remote.getEnvelope(uri, recipient);
    if (envelope !== undefined) {
      await store.set({ uri, envelope, revisions: [], unsynced: [] });
    }
    return envelope;
  },
  putEnvelope: async (uri, envelope) => {
    if (remote === undefined) {
      throw new Error("Creating a vault needs your PDS");
    }
    await remote.putEnvelope(uri, envelope);
    await store.set({ uri, envelope, revisions: [], unsynced: [] });
  },
  listRevisions: async (uri) => (await requireCached(store, uri)).revisions,
  putRevision: (uri, revision) => putCachedRevision(store, remote, uri, revision),
  // Only from the device: the next sync removes it from the PDS, after
  // uploading the deletion, so the PDS never holds a deleted secret's
  // history without the deletion that explains its absence.
  deleteRevision: async (uri, id) => {
    const cached = await requireCached(store, uri);
    await store.set({
      ...cached,
      revisions: cached.revisions.filter((revision) => revision.sealed.id !== id),
      unsynced: cached.unsynced.filter((item) => item !== id),
    });
  },
});

const sameContent = (a: StoredRevision, b: StoredRevision): boolean =>
  a.sealed.suite === b.sealed.suite &&
  a.secret === b.secret &&
  a.author === b.author &&
  a.parents.join("\n") === b.parents.join("\n") &&
  a.sealed.ciphertext.length === b.sealed.ciphertext.length &&
  a.sealed.ciphertext.every((byte, index) => byte === b.sealed.ciphertext[index]) &&
  a.sealed.signature.length === b.sealed.signature.length &&
  a.sealed.signature.every((byte, index) => byte === b.sealed.signature[index]);

const NOTHING: SyncReport = { downloaded: 0, uploaded: 0, missing: 0, altered: 0, removed: 0 };

interface Comparison {
  readonly toUpload: readonly StoredRevision[];
  readonly missing: number;
  readonly altered: number;
}

/** Compares the cache with what the PDS serves, ignoring deleted history. */
const compare = (
  cached: CachedVault,
  onServer: ReadonlyMap<string, StoredRevision>,
  history: ReadonlySet<string>,
): Comparison => {
  const unsynced = new Set(cached.unsynced);
  let missing = 0;
  let altered = 0;
  const toUpload: StoredRevision[] = [];
  for (const revision of cached.revisions.filter((item) => !history.has(item.sealed.id))) {
    const served = onServer.get(revision.sealed.id);
    if (served === undefined) {
      missing += unsynced.has(revision.sealed.id) ? 0 : 1;
      toUpload.push(revision);
    } else if (!sameContent(served, revision)) {
      altered += 1;
    }
  }
  return { toUpload, missing, altered };
};

/**
 * Uploads revisions in the order they were written, then removes deleted
 * history: only after the deletions that explain its absence are uploaded.
 */
const push = async (
  remote: VaultRepository,
  uri: string,
  toUpload: readonly StoredRevision[],
  toRemove: readonly string[],
): Promise<void> => {
  for (const revision of toUpload) {
    // oxlint-disable-next-line no-await-in-loop
    await upload(remote, uri, revision);
  }
  await Promise.all(toRemove.map((id) => remote.deleteRevision(uri, id)));
};

/**
 * Exchanges revisions between the device's cache and the PDS (RFC 005).
 * New revisions from the PDS are verified before they enter the cache; if
 * any fails, the sync rejects with `IntegrityError` and the cache is left
 * as it was. Cached revisions the PDS lacks are uploaded. Revisions of
 * deleted secrets, other than the deletion, are removed from both sides
 * (ITM-04); the PDS lacking them doesn't count as missing.
 */
export const syncVault = async (
  deps: VaultDeps,
  store: VaultCacheStore,
  remote: VaultRepository,
  vault: OpenVault,
): Promise<SyncReport> => {
  const cached = await requireCached(store, vault.uri);
  const marker = await remote.marker?.(vault.uri);
  if (marker !== undefined && marker === cached.marker && cached.unsynced.length === 0) {
    return NOTHING;
  }
  const remoteRevisions = await remote.listRevisions(vault.uri);
  const onServer = new Map(remoteRevisions.map((revision) => [revision.sealed.id, revision]));
  const known = new Set(cached.revisions.map((revision) => revision.sealed.id));
  const incoming = remoteRevisions.filter((revision) => !known.has(revision.sealed.id));
  const all = [...cached.revisions, ...incoming];
  const history = deletedHistory(all, await readRevisions(deps, vault, all));

  const { toUpload, missing, altered } = compare(cached, onServer, history);
  await push(
    remote,
    vault.uri,
    toUpload,
    [...history].filter((id) => onServer.has(id)),
  );

  // Saves may have landed while syncing: merge into the latest cache state.
  const latest = await requireCached(store, vault.uri);
  const latestIds = new Set(latest.revisions.map((revision) => revision.sealed.id));
  const uploaded = new Set(toUpload.map((revision) => revision.sealed.id));
  const kept = (id: string): boolean => !history.has(id);
  await store.set({
    ...latest,
    revisions: [
      ...latest.revisions,
      ...incoming.filter((revision) => !latestIds.has(revision.sealed.id)),
    ].filter((revision) => kept(revision.sealed.id)),
    unsynced: latest.unsynced.filter((id) => kept(id) && !uploaded.has(id) && !onServer.has(id)),
    marker: await remote.marker?.(vault.uri),
  });
  return {
    downloaded: incoming.filter((revision) => kept(revision.sealed.id)).length,
    uploaded: toUpload.length,
    missing,
    altered,
    removed: history.size,
  };
};
