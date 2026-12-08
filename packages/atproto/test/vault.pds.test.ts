// Vaults on the local development PDS. Run with
// `mise run dev:up && mise run test:pds`; skipped when no PDS is configured.
import { describe, expect, test } from "vitest";
import {
  type AccountDeps,
  type Login,
  type VaultDeps,
  createAccount,
  listLogins,
  openPersonalVault,
  saveLogin,
  unlockAccount,
} from "@atproto-vault/core";
import { experimental0 } from "@atproto-vault/crypto";
import type { PdsSession } from "../src/index.ts";
import { spacesKeyStoreRepository, spacesVaultRepository } from "../src/index.ts";
import { createTestAccount, pdsService, pdsUrl, plcUrl, publicText } from "./pds.ts";

const randomBytes = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

const accountDeps = (session: PdsSession): AccountDeps => ({
  suites: [experimental0],
  keyStores: spacesKeyStoreRepository(session),
});

const vaultDeps = (session: PdsSession): VaultDeps => ({
  suites: [experimental0],
  vaults: spacesVaultRepository(session),
  randomBytes,
});

const login: Login = {
  title: "Example",
  username: "alice",
  password: "correct horse battery staple",
  urls: ["https://example.com"],
  notes: "",
};

describe.skipIf(pdsUrl === undefined)("vaults on the PDS", () => {
  test("VLT-01 and ITM-01: another device opens the vault and reads the edit", async () => {
    const session = await createTestAccount("alice");
    const created = await createAccount(accountDeps(session), session.did, "pw");
    const vault = await openPersonalVault(vaultDeps(session), session.did, created);
    const saved = await saveLogin(vaultDeps(session), vault, login);
    await saveLogin(vaultDeps(session), vault, { ...login, password: "changed" }, saved);

    const otherDevice = await unlockAccount(accountDeps(session), session.did, {
      password: "pw",
      secretKey: created.secretKey,
    });
    const reopened = await openPersonalVault(vaultDeps(session), session.did, otherDevice);
    expect(reopened.uri).toBe(vault.uri);
    const entries = await listLogins(vaultDeps(session), reopened);
    expect(entries.map((entry) => entry.login.password)).toEqual(["changed"]);
  });
});

describe.skipIf(pdsUrl === undefined)("vault privacy on the PDS", () => {
  test("SEC-01 and PRV-03: the owner's PDS view holds ciphertext; others see nothing", async () => {
    const alice = await createTestAccount("alice");
    const created = await createAccount(accountDeps(alice), alice.did, "pw");
    const vault = await openPersonalVault(vaultDeps(alice), alice.did, created);
    await saveLogin(vaultDeps(alice), vault, login);

    const query = new URLSearchParams({
      space: vault.uri,
      repo: alice.did,
      collection: "org.scrolls.vault.revision",
    }).toString();
    const asAlice = await alice.handle(`/xrpc/com.atproto.space.listRecords?${query}`, {
      method: "GET",
    });
    const raw = await asAlice.text();
    expect(raw).toContain("org.scrolls.vault.revision");
    expect(raw).not.toContain(login.password);
    expect(raw).not.toContain(login.title);

    const mallory = await createTestAccount("mallory");
    const asMallory = await mallory.handle(`/xrpc/com.atproto.space.listRecords?${query}`, {
      method: "GET",
    });
    expect(asMallory.ok).toBe(false);
    await expect(spacesVaultRepository(mallory).listRevisions(vault.uri)).rejects.toThrow(
      "Not one of this account's vaults",
    );

    const publicViews = [
      await publicText(
        `${pdsService}/xrpc/com.atproto.repo.describeRepo?repo=${encodeURIComponent(alice.did)}`,
      ),
      await publicText(
        `${pdsService}/xrpc/com.atproto.sync.getRepo?did=${encodeURIComponent(alice.did)}`,
      ),
      await publicText(`${plcUrl}/${alice.did}`),
    ];
    for (const view of publicViews) {
      expect(view).not.toContain("org.scrolls.vault");
    }
  });
});
