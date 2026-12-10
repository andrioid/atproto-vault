// Offline use and sync through the device cache (RFC 005: SYN-01, SYN-02,
// SYN-04, SEC-03, ITM-04).
import { describe, expect, test } from "vitest";
import { experimental0 } from "@atproto-vault/crypto";
import {
  type CreatedAccount,
  IntegrityError,
  type Login,
  type MemoryVaultRepository,
  type OpenVault,
  type StoredRevision,
  type VaultCacheStore,
  type VaultDeps,
  type VaultRepository,
  cachedVaultRepository,
  createAccount,
  deleteLogin,
  listLogins,
  memoryVaultCacheStore,
  memoryVaultRepository,
  openPersonalVault,
  saveLogin,
  syncVault,
} from "../src/index.ts";

const did = "did:plc:alice";
// Random IDs need at most 16 bytes; the suite supplies 32 random bytes.
const randomBytes = (length: number): Uint8Array =>
  experimental0.generateSecretKey().slice(0, length);
const login: Login = { title: "Example", username: "alice", password: "one", urls: [], notes: "" };

/** The PDS, behind a network that can go down. */
const network = (pds: VaultRepository): VaultRepository & { online: boolean } => {
  const net = { online: true };
  const call =
    <A extends unknown[], R>(method: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> =>
      net.online ? method(...args) : Promise.reject(new TypeError("Failed to fetch"));
  return Object.assign(net, {
    listVaults: call(pds.listVaults),
    createVault: call(pds.createVault),
    getEnvelope: call(pds.getEnvelope),
    putEnvelope: call(pds.putEnvelope),
    listRevisions: call(pds.listRevisions),
    putRevision: call(pds.putRevision),
    deleteRevision: call(pds.deleteRevision),
    marker: call(async (uri: string) => {
      const marker = await pds.marker?.(uri);
      return marker;
    }),
  });
};

interface Device {
  readonly store: VaultCacheStore;
  readonly deps: VaultDeps;
  readonly vault: OpenVault;
  readonly sync: () => ReturnType<typeof syncVault>;
}

const device = async (account: CreatedAccount, remote: VaultRepository): Promise<Device> => {
  const store = memoryVaultCacheStore();
  const deps: VaultDeps = {
    suites: [experimental0],
    vaults: cachedVaultRepository(store, remote),
    randomBytes,
  };
  const vault = await openPersonalVault(deps, did, account);
  return { store, deps, vault, sync: () => syncVault(deps, store, remote, vault) };
};

const setup = async (): Promise<{
  pds: MemoryVaultRepository;
  remote: ReturnType<typeof network>;
  account: CreatedAccount;
}> => {
  const stored = new Map();
  const account = await createAccount(
    {
      suites: [experimental0],
      keyStores: {
        get: (key) => Promise.resolve(stored.get(key)),
        put: (key, sealed) => Promise.resolve(void stored.set(key, sealed)),
      },
    },
    did,
    "pw",
  );
  const pds = memoryVaultRepository((key) => `at:space/${did}/org.scrolls.vault.vault/${key}`);
  return { pds, remote: network(pds), account };
};

/** The first revision the PDS holds for `uri`. */
const firstStored = async (pds: MemoryVaultRepository, uri: string): Promise<StoredRevision> => {
  const [stored] = await pds.listRevisions(uri);
  if (stored === undefined) {
    throw new Error("nothing stored");
  }
  return stored;
};

const passwords = async (on: Device): Promise<string[]> =>
  (await listLogins(on.deps, on.vault)).map((entry) => entry.login.password);

describe("SYN-01: offline", () => {
  test("logins stay readable and editable offline, and the edits sync later", async () => {
    const { pds, remote, account } = await setup();
    const laptop = await device(account, remote);
    const saved = await saveLogin(laptop.deps, laptop.vault, login);

    remote.online = false;
    expect(await passwords(laptop)).toEqual(["one"]);
    await saveLogin(laptop.deps, laptop.vault, { ...login, password: "two" }, saved);
    expect(await passwords(laptop)).toEqual(["two"]);
    await expect(laptop.sync()).rejects.toThrow("Failed to fetch");
    expect(await pds.listRevisions(laptop.vault.uri)).toHaveLength(1);

    remote.online = true;
    expect(await laptop.sync()).toMatchObject({ uploaded: 1, missing: 0 });
    const phone = await device(account, remote);
    await phone.sync();
    expect(await passwords(phone)).toEqual(["two"]);
  });
});

describe("SYN-02: another device's edits", () => {
  test("arrive with the next sync; an unchanged vault isn't fetched again", async () => {
    const { remote, account } = await setup();
    const laptop = await device(account, remote);
    const phone = await device(account, remote);
    await saveLogin(phone.deps, phone.vault, login);

    expect(await laptop.sync()).toMatchObject({ downloaded: 1 });
    expect(await passwords(laptop)).toEqual(["one"]);
    remote.online = false;
    await expect(laptop.sync()).rejects.toThrow("Failed to fetch");
    remote.online = true;
    expect(await laptop.sync()).toEqual({
      downloaded: 0,
      uploaded: 0,
      missing: 0,
      altered: 0,
      removed: 0,
    });
  });
});

describe("SYN-04: a server that drops or changes data", () => {
  test("a dropped revision is kept, reported and uploaded again", async () => {
    const { pds, remote, account } = await setup();
    const laptop = await device(account, remote);
    const saved = await saveLogin(laptop.deps, laptop.vault, login);
    pds.dropRevision(laptop.vault.uri, saved.revision);

    expect(await laptop.sync()).toMatchObject({ missing: 1, uploaded: 1 });
    expect(await passwords(laptop)).toEqual(["one"]);
    expect(await pds.listRevisions(laptop.vault.uri)).toHaveLength(1);
  });

  test("a changed copy on the server is reported; the device keeps its own", async () => {
    const { pds, remote, account } = await setup();
    const laptop = await device(account, remote);
    const saved = await saveLogin(laptop.deps, laptop.vault, login);
    const stored = await firstStored(pds, laptop.vault.uri);
    pds.replaceRevision(laptop.vault.uri, saved.revision, { ...stored, secret: "other" });

    expect(await laptop.sync()).toMatchObject({ altered: 1 });
    expect(await passwords(laptop)).toEqual(["one"]);
  });

  test("SEC-03: a forged new revision fails the sync and stays out of the cache", async () => {
    const { pds, remote, account } = await setup();
    const laptop = await device(account, remote);
    const phone = await device(account, remote);
    const saved = await saveLogin(phone.deps, phone.vault, login);
    const stored = await firstStored(pds, phone.vault.uri);
    pds.replaceRevision(phone.vault.uri, saved.revision, { ...stored, secret: "other" });

    await expect(laptop.sync()).rejects.toThrow(IntegrityError);
    expect(await passwords(laptop)).toEqual([]);
  });
});

describe("ITM-04: deleting through the cache", () => {
  test("an offline delete hides the login at once; sync removes its history everywhere", async () => {
    const { pds, remote, account } = await setup();
    const laptop = await device(account, remote);
    const phone = await device(account, remote);
    const first = await saveLogin(laptop.deps, laptop.vault, login);
    const saved = await saveLogin(laptop.deps, laptop.vault, { ...login, password: "two" }, first);
    await phone.sync();

    remote.online = false;
    await deleteLogin(laptop.deps, laptop.vault, saved);
    expect(await passwords(laptop)).toEqual([]);
    expect(await laptop.deps.vaults.listRevisions(laptop.vault.uri)).toHaveLength(1);

    remote.online = true;
    expect(await laptop.sync()).toMatchObject({ uploaded: 1, removed: 2, missing: 0 });
    expect(await pds.listRevisions(laptop.vault.uri)).toHaveLength(1);
    expect(await phone.sync()).toMatchObject({ downloaded: 1, removed: 2, missing: 0 });
    expect(await passwords(phone)).toEqual([]);
    expect(await phone.deps.vaults.listRevisions(phone.vault.uri)).toHaveLength(1);
  });

  test("SYN-04: a server that drops the deletion gets it back; the login stays deleted", async () => {
    const { pds, remote, account } = await setup();
    const laptop = await device(account, remote);
    const saved = await saveLogin(laptop.deps, laptop.vault, login);
    await deleteLogin(laptop.deps, laptop.vault, saved);
    await laptop.sync();
    const deletion = await firstStored(pds, laptop.vault.uri);
    pds.dropRevision(laptop.vault.uri, deletion.sealed.id);

    expect(await laptop.sync()).toMatchObject({ missing: 1, uploaded: 1 });
    expect(await pds.listRevisions(laptop.vault.uri)).toHaveLength(1);
    expect(await passwords(laptop)).toEqual([]);
  });

  test("SYN-04: a device that never saw the deletion re-uploads a login the server dropped", async () => {
    const { pds, remote, account } = await setup();
    const laptop = await device(account, remote);
    const saved = await saveLogin(laptop.deps, laptop.vault, login);
    pds.dropRevision(laptop.vault.uri, saved.revision);

    expect(await laptop.sync()).toMatchObject({ missing: 1, removed: 0 });
    expect(await passwords(laptop)).toEqual(["one"]);
  });
});
