// Integration tests against the local development PDS. Run with
// `mise run dev:up && mise run test:pds`; skipped when no PDS is configured.
import { describe, expect, test } from "vitest";
import {
  AccountExistsError,
  type AccountDeps,
  createAccount,
  hasAccount,
  unlockAccount,
} from "@atproto-vault/core";
import { experimental0 } from "@atproto-vault/crypto";
import { spacesKeyStoreRepository } from "../src/index.ts";
import { createTestAccount, pdsService, pdsUrl, plcUrl, publicText } from "./pds.ts";

const deps = (session: Parameters<typeof spacesKeyStoreRepository>[0]): AccountDeps => ({
  suites: [experimental0],
  keyStores: spacesKeyStoreRepository(session),
});

describe.skipIf(pdsUrl === undefined)("key store on the PDS", () => {
  test("UNL-01: another device unlocks with the password and secret key", async () => {
    const session = await createTestAccount("alice");
    const created = await createAccount(deps(session), session.did, "hunter2");

    const otherDevice = deps(session);
    expect(await hasAccount(otherDevice, session.did)).toBe(true);
    const { unlocked } = await unlockAccount(otherDevice, session.did, {
      password: "hunter2",
      secretKey: created.secretKey,
    });
    expect(unlocked).toEqual(created.unlocked);
  });

  test("a second key store is refused by the PDS, not only by the client", async () => {
    const session = await createTestAccount("bob");
    await createAccount(deps(session), session.did, "hunter2");
    const { sealed } = await experimental0.createKeyStore(session.did, {
      password: "other",
      secretKey: experimental0.generateSecretKey(),
    });
    await expect(spacesKeyStoreRepository(session).put(session.did, sealed)).rejects.toThrow(
      AccountExistsError,
    );
  });
});

describe.skipIf(pdsUrl === undefined)("key store privacy on the PDS", () => {
  test("SEC-01 and PRV-03: other accounts and the public see nothing", async () => {
    const alice = await createTestAccount("alice");
    await createAccount(deps(alice), alice.did, "hunter2");
    const mallory = await createTestAccount("mallory");

    await expect(spacesKeyStoreRepository(mallory).get(alice.did)).rejects.toThrow(
      "different account",
    );
    const asMallory = await mallory.handle(
      `/xrpc/com.atproto.space.getRecord?${new URLSearchParams({
        space: `at:space/${alice.did}/org.scrolls.vault.account/self`,
        repo: alice.did,
        collection: "org.scrolls.vault.keyStore",
        rkey: "self",
      }).toString()}`,
      { method: "GET" },
    );
    expect(asMallory.ok).toBe(false);

    const service = pdsService;
    const publicViews = [
      await publicText(
        `${service}/xrpc/com.atproto.repo.describeRepo?repo=${encodeURIComponent(alice.did)}`,
      ),
      await publicText(
        `${service}/xrpc/com.atproto.sync.getRepo?did=${encodeURIComponent(alice.did)}`,
      ),
      await publicText(`${plcUrl}/${alice.did}`),
    ];
    for (const view of publicViews) {
      expect(view).not.toContain("org.scrolls.vault");
    }
  });
});
