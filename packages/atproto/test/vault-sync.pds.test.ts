// Syncing a device cache with the local development PDS (RFC 005: SYN-01,
// SYN-02). Run with `mise run dev:up && mise run test:pds`.
import { describe, expect, test } from "vitest";
import {
  type CreatedAccount,
  RecordExistsError,
  type VaultDeps,
  cachedVaultRepository,
  createAccount,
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

describe.skipIf(pdsUrl === undefined)("sync with the PDS", () => {
  test("SYN-02: a second device downloads the first one's save, then skips unchanged syncs", async () => {
    const session = await createTestAccount("alice");
    const account = await createAccount(
      { suites: [experimental0], keyStores: spacesKeyStoreRepository(session) },
      session.did,
      "pw",
    );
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
    expect(await phone.sync()).toEqual({ downloaded: 0, uploaded: 0, missing: 0, altered: 0 });

    const revision = first(await laptop.remote.listRevisions(laptop.vault.uri));
    expect(revision.sealed.id).toBe(saved.revision);
    await expect(laptop.remote.putRevision(laptop.vault.uri, revision)).rejects.toThrow(
      RecordExistsError,
    );
  });
});
