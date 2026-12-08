/// <reference types="@atcute/atproto" />
import { Client } from "@atcute/client";
import {
  AccountExistsError,
  type KeyStoreRepository,
  type SealedKeyStore,
} from "@atproto-vault/core";
import {
  ACCOUNT_SPACE_KEY,
  ACCOUNT_SPACE_TYPE,
  KEY_STORE_COLLECTION,
  KEY_STORE_RKEY,
} from "@atproto-vault/lexicons";
import { decodeBytes, encodeBytes } from "./bytes.ts";
import type { PdsSession } from "./session.ts";

/** Raised when the PDS returns something this client can't use. */
export class PdsError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "PdsError";
  }
}

type Did = `did:${string}:${string}`;
type SpaceRef = `at:space/${Did}/${typeof ACCOUNT_SPACE_TYPE}/${typeof ACCOUNT_SPACE_KEY}`;

const isDid = (did: string): did is Did => /^did:[a-z]+:[\w.%:-]+$/u.test(did);

const errorName = (data: unknown): string | undefined =>
  typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
    ? data.error
    : undefined;

const parseKeyStore = (value: unknown): SealedKeyStore => {
  if (
    typeof value !== "object" ||
    value === null ||
    !("suite" in value) ||
    !("salt" in value) ||
    !("wrappedKey" in value) ||
    !("sealedKeys" in value)
  ) {
    throw new PdsError("Key store record is malformed");
  }
  const salt = decodeBytes(value.salt);
  const wrappedKey = decodeBytes(value.wrappedKey);
  const sealedKeys = decodeBytes(value.sealedKeys);
  if (
    typeof value.suite !== "string" ||
    salt === undefined ||
    wrappedKey === undefined ||
    sealedKeys === undefined
  ) {
    throw new PdsError("Key store record is malformed");
  }
  return { suite: value.suite, salt, wrappedKey, sealedKeys };
};

/** The account's own Space on its PDS, and a client authenticated to it. */
interface AccountSpace {
  readonly rpc: Client;
  readonly did: Did;
  readonly space: SpaceRef;
}

const getKeyStore = async (account: AccountSpace): Promise<SealedKeyStore | undefined> => {
  const response = await account.rpc.get("com.atproto.space.getRecord", {
    params: {
      space: account.space,
      repo: account.did,
      collection: KEY_STORE_COLLECTION,
      rkey: KEY_STORE_RKEY,
    },
  });
  if (!response.ok && errorName(response.data) !== "RecordNotFound") {
    throw new PdsError(`getRecord failed: ${response.status}`);
  }
  return response.ok ? parseKeyStore(response.data.value) : undefined;
};

const ensureAccountSpace = async (account: AccountSpace): Promise<void> => {
  const response = await account.rpc.post("com.atproto.space.createSpace", {
    input: {
      spaceType: ACCOUNT_SPACE_TYPE,
      skey: ACCOUNT_SPACE_KEY,
      policy: { $type: "com.atproto.personalspace.policy" },
    },
  });
  if (!response.ok && errorName(response.data) !== "SpaceAlreadyExists") {
    throw new PdsError(`createSpace failed: ${response.status}`);
  }
};

const createKeyStore = async (account: AccountSpace, sealed: SealedKeyStore): Promise<void> => {
  await ensureAccountSpace(account);
  const response = await account.rpc.post("com.atproto.space.createRecord", {
    input: {
      space: account.space,
      repo: account.did,
      collection: KEY_STORE_COLLECTION,
      rkey: KEY_STORE_RKEY,
      record: {
        $type: KEY_STORE_COLLECTION,
        suite: sealed.suite,
        salt: encodeBytes(sealed.salt),
        wrappedKey: encodeBytes(sealed.wrappedKey),
        sealedKeys: encodeBytes(sealed.sealedKeys),
      },
    },
  });
  if (response.ok) {
    return;
  }
  if (errorName(response.data) === "RecordAlreadyExists") {
    throw new AccountExistsError();
  }
  throw new PdsError(`createRecord failed: ${response.status}`);
};

/**
 * Stores the account key store in the account's own private Space
 * (RFC 002, PRV-03). `put` is create-only: the PDS refuses to overwrite an
 * existing key store, so two devices creating an account at once cannot
 * replace each other's key store.
 */
export const spacesKeyStoreRepository = (session: PdsSession): KeyStoreRepository => {
  const { did } = session;
  if (!isDid(did)) {
    throw new PdsError(`Not a DID: ${did}`);
  }
  const account: AccountSpace = {
    rpc: new Client({ handler: session.handle }),
    did,
    space: `at:space/${did}/${ACCOUNT_SPACE_TYPE}/${ACCOUNT_SPACE_KEY}`,
  };
  /** Resolves if `requested` is this session's account; rejects otherwise. */
  const checkDid = (requested: string): Promise<void> =>
    requested === did
      ? Promise.resolve()
      : Promise.reject(new PdsError("The session belongs to a different account"));
  return {
    get: (requested) => checkDid(requested).then(() => getKeyStore(account)),
    put: (requested, sealed) => checkDid(requested).then(() => createKeyStore(account, sealed)),
  };
};
