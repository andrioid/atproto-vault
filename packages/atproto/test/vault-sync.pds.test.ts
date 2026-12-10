// Syncing a device cache with the local development PDS (RFC 005: SYN-01,
// SYN-02, ITM-04). Run with `mise run dev:up && mise run test:pds`.
import { describe, expect, test } from "vitest";
import {
  type CreatedAccount,
  RecordExistsError,
  type VaultDeps,
  cachedVaultRepository,
  createAccount,
  deleteLogin,
  listLogins,
  memoryVaultCacheStore,
  openPersonalVault,
  saveLogin,
  syncVault,
} from "@atproto-vault/core";
import { experimental0 } from "@atproto-vault/crypto";
import type { PdsSession } from "../src/index.ts";
import { spacesKeyStoreRepository, spacesVaultRepository } from "../src/index.ts";
import { createTestAccount, pdsUrl } from "./pds.ts";

const randomBytes = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

const first = <T>(items: readonly T[]): T => {
  const [item] = items;
  if (item === undefined) {
    throw new Error("empty");
  }
  return item;
};

const device = async (session: PdsSession, account: CreatedAccount) => {
  const store = memoryVaultCacheStore();
  const remote = spacesVaultRepository(session);
  const deps: VaultDeps = {
    suites: [experimental0],
    vaults: cachedVaultRepository(store, remote),
    randomBytes,
  };
  const vault = await openPersonalVault(deps, session.did, account);
  return { deps, vault, remote, sync: () => syncVault(deps, store, remote, vault) };
};

const newAccount = async (
  name: string,
): Promise<{ session: PdsSession; account: CreatedAccount }> => {
  const session = await createTestAccount(name);
  const account = await createAccount(
    { suites: [experimental0], keyStores: spacesKeyStoreRepository(session) },
    session.did,
    "pw",
  );
  return { session, account };
};

describe.skipIf(pdsUrl === undefined)("sync with the PDS", () => {
  test("SYN-02: a second device downloads the first one's save, then skips unchanged syncs", async () => {
    const { session, account } = await newAccount("alice");
    const laptop = await device(session, account);
    const saved = await saveLogin(laptop.deps, laptop.vault, {
      title: "Example",
      username: "alice",
      password: "one",
      urls: [],
      notes: "",
    });

    const phone = await device(session, account);
    expect(await phone.sync()).toMatchObject({ downloaded: 1, uploaded: 0, missing: 0 });
    expect((await listLogins(phone.deps, phone.vault)).map((e) => e.login.password)).toEqual([
      "one",
    ]);
    expect(await phone.sync()).toEqual({
      downloaded: 0,
      uploaded: 0,
      missing: 0,
      altered: 0,
      removed: 0,
    });

    const revision = first(await laptop.remote.listRevisions(laptop.vault.uri));
    expect(revision.sealed.id).toBe(saved.revision);
    await expect(laptop.remote.putRevision(laptop.vault.uri, revision)).rejects.toThrow(
      RecordExistsError,
    );
  });

  test("ITM-04: a deletion removes the login's history from the PDS", async () => {
    const { session, account } = await newAccount("bob");
    const laptop = await device(session, account);
    const login = { title: "Example", username: "bob", password: "one", urls: [], notes: "" };
    const saved = await saveLogin(laptop.deps, laptop.vault, login);
    const edited = await saveLogin(laptop.deps, laptop.vault, { ...login, password: "two" }, saved);

    await deleteLogin(laptop.deps, laptop.vault, edited);
    expect(await laptop.sync()).toMatchObject({ removed: 2, missing: 0 });
    const left = await laptop.remote.listRevisions(laptop.vault.uri);
    expect(left).toHaveLength(1);
    expect(first(left).parents).toEqual([edited.revision]);

    const phone = await device(session, account);
    await phone.sync();
    expect(await listLogins(phone.deps, phone.vault)).toEqual([]);
  });
});
