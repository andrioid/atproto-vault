/**
 * The personal vault and its logins (RFC 004, RFC 005, RFC 006).
 *
 * A vault is a private Space holding one key envelope per member and
 * immutable revisions. Each revision belongs to one secret, names its parent
 * revisions and is signed by its author. A secret's current content is its
 * head: a revision no other revision names as a parent. Milestone 1 assumes one
 * device edits at a time; if a secret has several heads, the newest is shown
 * and the others are kept (RFC 005). Deleting a secret writes a deletion
 * revision and removes the rest of its history (ITM-04).
 */
import type { UnlockedAccount } from "./account.ts";
import type { CryptoSuite, IdentityKeys, SealedRevision } from "./crypto.ts";
import { randomId } from "./encoding.ts";
import { IntegrityError } from "./errors/integrity-error.ts";
import { UnsupportedSuiteError } from "./errors/unsupported-suite-error.ts";
import { currentHeads, deletedHistory } from "./heads.ts";
import { type Login, decodeContent, encodeDeletion, encodeLogin } from "./login.ts";

/** A vault key encrypted to one member (RFC 006). */
export interface StoredEnvelope {
  readonly suite: string;
  readonly recipient: string;
  readonly envelope: Uint8Array;
}

/** A revision as stored: visible header fields and sealed content. */
export interface StoredRevision {
  readonly secret: string;
  readonly parents: readonly string[];
  readonly author: string;
  readonly sealed: SealedRevision;
}

/**
 * Where the user's vaults live: private Spaces on their PDS. Injected so the
 * core stays free of network code (ARC-02). Bound to one signed-in account.
 */
export interface VaultRepository {
  /** References of the account's own vault Spaces. */
  readonly listVaults: () => Promise<readonly string[]>;
  /** Creates a vault Space with `spaceKey`; resolves to its reference. */
  readonly createVault: (spaceKey: string) => Promise<string>;
  readonly getEnvelope: (vault: string, recipient: string) => Promise<StoredEnvelope | undefined>;
  /** Create-only. */
  readonly putEnvelope: (vault: string, envelope: StoredEnvelope) => Promise<void>;
  readonly listRevisions: (vault: string) => Promise<readonly StoredRevision[]>;
  /**
   * Create-only, under the revision's ID. Rejects with `RecordExistsError`
   * if the repository already holds it.
   */
  readonly putRevision: (vault: string, revision: StoredRevision) => Promise<void>;
  /** Removes a revision that a deletion made history (ITM-04). Idempotent. */
  readonly deleteRevision: (vault: string, id: string) => Promise<void>;
  /**
   * A marker that changes whenever the vault's records change, if the
   * repository offers one. Lets sync skip unchanged vaults.
   */
  readonly marker?: (vault: string) => Promise<string | undefined>;
}

export interface VaultDeps {
  readonly suites: readonly CryptoSuite[];
  readonly vaults: VaultRepository;
  readonly randomBytes: (length: number) => Uint8Array;
  /** The clock for `updatedAt`; defaults to the system clock. */
  readonly now?: () => Date;
}

/** A vault the user can read and write. */
export interface OpenVault {
  readonly uri: string;
  readonly key: Uint8Array;
  readonly suite: CryptoSuite;
  readonly did: string;
  readonly keys: IdentityKeys;
}

/** A login's current content. `revision` is the head it was read from. */
export interface LoginEntry {
  readonly secret: string;
  readonly revision: string;
  readonly updatedAt: string;
  readonly login: Login;
}

/**
 * One verified revision: a login, or a deletion when `login` is undefined
 * (ITM-04).
 */
export interface RevisionEntry {
  readonly secret: string;
  readonly revision: string;
  readonly updatedAt: string;
  readonly login: Login | undefined;
}

/** The entry a save replaces: its secret and the head it was edited from. */
export interface LoginParent {
  readonly secret: string;
  readonly revision: string;
}

const suiteFor = (deps: VaultDeps, id: string): CryptoSuite => {
  const suite = deps.suites.find((candidate) => candidate.id === id);
  if (suite === undefined) {
    throw new UnsupportedSuiteError(id);
  }
  return suite;
};

const openExisting = async (
  deps: VaultDeps,
  did: string,
  account: UnlockedAccount,
): Promise<OpenVault | undefined> => {
  const uris = (await deps.vaults.listVaults()).toSorted();
  for (const uri of uris) {
    // Sequential on purpose: the first vault with an envelope wins.
    // oxlint-disable-next-line no-await-in-loop
    const stored = await deps.vaults.getEnvelope(uri, did);
    if (stored !== undefined) {
      const suite = suiteFor(deps, stored.suite);
      const context = { vault: uri, recipient: did };
      // oxlint-disable-next-line no-await-in-loop
      const key = await suite.unwrapVaultKey(
        account.unlocked.keys.encryption,
        context,
        stored.envelope,
      );
      return { uri, key, suite, did, keys: account.unlocked.keys };
    }
  }
  return undefined;
};

const createPersonalVault = async (
  deps: VaultDeps,
  did: string,
  account: UnlockedAccount,
): Promise<OpenVault> => {
  const { suite } = account;
  const uri = await deps.vaults.createVault(randomId(deps.randomBytes));
  const key = suite.generateVaultKey();
  const envelope = await suite.wrapVaultKey(
    account.unlocked.keys.encryption.publicKey,
    { vault: uri, recipient: did },
    key,
  );
  await deps.vaults.putEnvelope(uri, { suite: suite.id, recipient: did, envelope });
  return { uri, key, suite, did, keys: account.unlocked.keys };
};

/**
 * Opens the user's personal vault, creating it if there is none (RFC 008:
 * the first vault comes with the account). With several, the first by
 * reference that holds an envelope for the user wins.
 */
export const openPersonalVault = async (
  deps: VaultDeps,
  did: string,
  account: UnlockedAccount,
): Promise<OpenVault> =>
  (await openExisting(deps, did, account)) ?? createPersonalVault(deps, did, account);

/**
 * Verifies and decrypts one revision. Only the vault's owner may write it.
 * Rejects with `IntegrityError` if any check fails (SEC-03).
 */
export const readRevision = async (
  deps: VaultDeps,
  vault: OpenVault,
  stored: StoredRevision,
): Promise<RevisionEntry> => {
  if (stored.author !== vault.did) {
    throw new IntegrityError("revision author");
  }
  const suite = suiteFor(deps, stored.sealed.suite);
  const plaintext = await suite.openRevision(
    vault.key,
    vault.keys.signing.publicKey,
    { vault: vault.uri, secret: stored.secret, parents: stored.parents, author: stored.author },
    stored.sealed,
  );
  const content = decodeContent(plaintext);
  return {
    secret: stored.secret,
    revision: stored.sealed.id,
    updatedAt: content.updatedAt,
    login: "login" in content ? content.login : undefined,
  };
};

/** Verifies and decrypts every revision. Rejects with `IntegrityError`. */
export const readRevisions = (
  deps: VaultDeps,
  vault: OpenVault,
  revisions: readonly StoredRevision[],
): Promise<RevisionEntry[]> =>
  Promise.all(revisions.map((revision) => readRevision(deps, vault, revision)));

const isLoginEntry = (entry: RevisionEntry): entry is LoginEntry => entry.login !== undefined;

/**
 * Lists the vault's logins, sorted by title. Rejects with `IntegrityError` if
 * any revision fails verification (SEC-03).
 */
export const listLogins = async (deps: VaultDeps, vault: OpenVault): Promise<LoginEntry[]> => {
  const revisions = await deps.vaults.listRevisions(vault.uri);
  const entries = await readRevisions(deps, vault, revisions);
  return currentHeads(revisions, entries)
    .filter((entry) => isLoginEntry(entry))
    .toSorted((a, b) => a.login.title.localeCompare(b.login.title));
};

/** Seals, signs and stores one revision of `secret`. */
const writeRevision = async (
  deps: VaultDeps,
  vault: OpenVault,
  secret: string,
  parents: readonly string[],
  content: Uint8Array,
): Promise<string> => {
  const header = { vault: vault.uri, secret, parents, author: vault.did };
  const sealed = await vault.suite.sealRevision(vault.key, vault.keys.signing, header, content);
  await deps.vaults.putRevision(vault.uri, { secret, parents, author: vault.did, sealed });
  return sealed.id;
};

const timestamp = (deps: VaultDeps): string => (deps.now?.() ?? new Date()).toISOString();

/**
 * Saves a login as a new revision. Pass `parent` to edit an existing login;
 * omit it to add one.
 */
export const saveLogin = async (
  deps: VaultDeps,
  vault: OpenVault,
  login: Login,
  parent?: LoginParent,
): Promise<LoginEntry> => {
  const secret = parent?.secret ?? randomId(deps.randomBytes);
  const updatedAt = timestamp(deps);
  const revision = await writeRevision(
    deps,
    vault,
    secret,
    parent === undefined ? [] : [parent.revision],
    encodeLogin({ login, updatedAt }),
  );
  return { secret, revision, updatedAt, login };
};

/**
 * Removes the vault's revisions that deletions made history (ITM-04).
 * Resolves to how many it removed.
 */
export const removeDeletedHistory = async (deps: VaultDeps, vault: OpenVault): Promise<number> => {
  const revisions = await deps.vaults.listRevisions(vault.uri);
  const history = deletedHistory(revisions, await readRevisions(deps, vault, revisions));
  // Sequential: a cache-backed repository rewrites its whole vault per call.
  for (const id of history) {
    // oxlint-disable-next-line no-await-in-loop
    await deps.vaults.deleteRevision(vault.uri, id);
  }
  return history.size;
};

/**
 * Deletes a login and its history (ITM-04): writes a signed deletion that
 * replaces the head it was read from, then removes the older revisions.
 */
export const deleteLogin = async (
  deps: VaultDeps,
  vault: OpenVault,
  parent: LoginParent,
): Promise<void> => {
  await writeRevision(
    deps,
    vault,
    parent.secret,
    [parent.revision],
    encodeDeletion(timestamp(deps)),
  );
  await removeDeletedHistory(deps, vault);
};
