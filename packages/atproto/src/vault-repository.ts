/// <reference types="@atcute/atproto" />
import { Client } from "@atcute/client";
import {
  RecordExistsError,
  type SealedRevision,
  type StoredEnvelope,
  type StoredRevision,
  type VaultRepository,
} from "@atproto-vault/core";
import {
  KEY_ENVELOPE_COLLECTION,
  REVISION_COLLECTION,
  VAULT_SPACE_TYPE,
} from "@atproto-vault/lexicons";
import { type BytesJson, decodeBytes, encodeBytes } from "./bytes.ts";
import type { PdsSession } from "./session.ts";
import { type Did, PdsError, errorName, isDid } from "./xrpc.ts";

type VaultRef = `at:space/${Did}/${typeof VAULT_SPACE_TYPE}/${string}`;

const PAGE_SIZE = 100;

interface Account {
  readonly rpc: Client;
  readonly did: Did;
}

const vaultRef = (account: Account, uri: string): VaultRef => {
  const prefix = `at:space/${account.did}/${VAULT_SPACE_TYPE}/` as const;
  const skey = uri.slice(prefix.length);
  if (!uri.startsWith(prefix) || skey.length === 0) {
    throw new PdsError(`Not one of this account's vaults: ${uri}`);
  }
  return `${prefix}${skey}`;
};

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const field = (value: object, name: string): unknown => {
  const found: unknown = Reflect.get(value, name);
  return found;
};

const parseEnvelope = (value: unknown): StoredEnvelope => {
  if (typeof value !== "object" || value === null) {
    throw new PdsError("Key envelope record is malformed");
  }
  const suite = field(value, "suite");
  const recipient = field(value, "recipient");
  const envelope = decodeBytes(field(value, "envelope"));
  if (typeof suite !== "string" || typeof recipient !== "string" || envelope === undefined) {
    throw new PdsError("Key envelope record is malformed");
  }
  return { suite, recipient, envelope };
};

const parseRevision = (id: string, value: unknown): StoredRevision => {
  if (typeof value !== "object" || value === null) {
    throw new PdsError("Revision record is malformed");
  }
  const [suite, secret, parents, author] = ["suite", "secret", "parents", "author"].map((name) =>
    field(value, name),
  );
  const ciphertext = decodeBytes(field(value, "ciphertext"));
  const signature = decodeBytes(field(value, "signature"));
  if (
    typeof suite !== "string" ||
    typeof secret !== "string" ||
    !isStrings(parents) ||
    typeof author !== "string" ||
    ciphertext === undefined ||
    signature === undefined
  ) {
    throw new PdsError("Revision record is malformed");
  }
  const sealed: SealedRevision = { suite, id, ciphertext, signature };
  return { secret, parents, author, sealed };
};

interface SpaceView {
  readonly space: string;
  /** Changes whenever the account's records in the space change. */
  readonly repoRev: string | undefined;
}

const listVaultSpaces = async (account: Account, cursor?: string): Promise<SpaceView[]> => {
  const response = await account.rpc.get("com.atproto.space.listSpaces", {
    params: { spaceType: VAULT_SPACE_TYPE, spaceDid: account.did, limit: PAGE_SIZE, cursor },
  });
  if (!response.ok) {
    throw new PdsError(`listSpaces failed: ${response.status}`);
  }
  const views: SpaceView[] = [];
  for (const view of response.data.spaces) {
    views.push({ space: view.space, repoRev: view.repoRev });
  }
  const next = response.data.cursor;
  return next === undefined || views.length === 0
    ? views
    : [...views, ...(await listVaultSpaces(account, next))];
};

const createVault = async (account: Account, spaceKey: string): Promise<string> => {
  const response = await account.rpc.post("com.atproto.space.createSpace", {
    input: {
      spaceType: VAULT_SPACE_TYPE,
      skey: spaceKey,
      policy: { $type: "com.atproto.personalspace.policy" },
    },
  });
  if (!response.ok) {
    throw new PdsError(`createSpace failed: ${response.status}`);
  }
  return response.data.space;
};

const getEnvelope = async (
  account: Account,
  uri: string,
  recipient: string,
): Promise<StoredEnvelope | undefined> => {
  const response = await account.rpc.get("com.atproto.space.getRecord", {
    params: {
      space: vaultRef(account, uri),
      repo: account.did,
      collection: KEY_ENVELOPE_COLLECTION,
      rkey: recipient,
    },
  });
  if (!response.ok && errorName(response.data) !== "RecordNotFound") {
    throw new PdsError(`getRecord failed: ${response.status}`);
  }
  return response.ok ? parseEnvelope(response.data.value) : undefined;
};

/** Writes a record that must not exist yet. */
const createRecord = async (
  account: Account,
  uri: string,
  collection: typeof KEY_ENVELOPE_COLLECTION | typeof REVISION_COLLECTION,
  rkey: string,
  record: Readonly<Record<string, BytesJson | string | readonly string[]>>,
): Promise<void> => {
  const response = await account.rpc.post("com.atproto.space.createRecord", {
    input: {
      space: vaultRef(account, uri),
      repo: account.did,
      collection,
      rkey,
      record: { $type: collection, ...record },
    },
  });
  if (!response.ok) {
    if (errorName(response.data) === "RecordAlreadyExists") {
      throw new RecordExistsError(collection);
    }
    throw new PdsError(`createRecord failed: ${errorName(response.data) ?? response.status}`);
  }
};

/** Deletes a revision; one already gone counts as deleted. */
const deleteRevision = async (account: Account, uri: string, rkey: string): Promise<void> => {
  const response = await account.rpc.post("com.atproto.space.deleteRecord", {
    input: {
      space: vaultRef(account, uri),
      repo: account.did,
      collection: REVISION_COLLECTION,
      rkey,
    },
  });
  if (!response.ok) {
    throw new PdsError(`deleteRecord failed: ${errorName(response.data) ?? response.status}`);
  }
};

const listRevisions = async (
  account: Account,
  uri: string,
  cursor?: string,
): Promise<StoredRevision[]> => {
  const response = await account.rpc.get("com.atproto.space.listRecords", {
    params: {
      space: vaultRef(account, uri),
      repo: account.did,
      collection: REVISION_COLLECTION,
      limit: PAGE_SIZE,
      cursor,
    },
  });
  if (!response.ok) {
    throw new PdsError(`listRecords failed: ${response.status}`);
  }
  const revisions: StoredRevision[] = [];
  for (const record of response.data.records) {
    revisions.push(parseRevision(record.rkey, record.value));
  }
  const next = response.data.cursor;
  return next === undefined || revisions.length === 0
    ? revisions
    : [...revisions, ...(await listRevisions(account, uri, next))];
};

/**
 * Stores the user's vaults as private Spaces on their PDS (RFC 004, PRV-03).
 * Every write is create-only: revisions are immutable (RFC 005). The only
 * other change is deleting a deleted secret's history (ITM-04).
 */
export const spacesVaultRepository = (session: PdsSession): VaultRepository => {
  const { did } = session;
  if (!isDid(did)) {
    throw new PdsError(`Not a DID: ${did}`);
  }
  const account: Account = { rpc: new Client({ handler: session.handle }), did };
  return {
    listVaults: async () => (await listVaultSpaces(account)).map((view) => view.space),
    marker: async (uri) =>
      (await listVaultSpaces(account)).find((view) => view.space === uri)?.repoRev,
    createVault: (spaceKey) => createVault(account, spaceKey),
    getEnvelope: (uri, recipient) => getEnvelope(account, uri, recipient),
    putEnvelope: (uri, stored) =>
      createRecord(account, uri, KEY_ENVELOPE_COLLECTION, stored.recipient, {
        suite: stored.suite,
        recipient: stored.recipient,
        envelope: encodeBytes(stored.envelope),
      }),
    listRevisions: (uri) => listRevisions(account, uri),
    putRevision: (uri, revision) =>
      createRecord(account, uri, REVISION_COLLECTION, revision.sealed.id, {
        suite: revision.sealed.suite,
        secret: revision.secret,
        parents: revision.parents,
        author: revision.author,
        ciphertext: encodeBytes(revision.sealed.ciphertext),
        signature: encodeBytes(revision.sealed.signature),
      }),
    deleteRevision: (uri, id) => deleteRevision(account, uri, id),
  };
};
