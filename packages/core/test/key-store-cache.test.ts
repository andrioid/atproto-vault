import { describe, expect, test } from "vitest";
import { experimental0 } from "@atproto-vault/crypto";
import {
  type KeyStoreCache,
  type KeyStoreRepository,
  type SealedKeyStore,
  cachedKeyStoreRepository,
  createAccount,
  unlockAccount,
} from "../src/index.ts";

const did = "did:plc:alice";

const memoryStore = (): KeyStoreCache & KeyStoreRepository => {
  const stored = new Map<string, SealedKeyStore>();
  return {
    get: (key) => Promise.resolve(stored.get(key)),
    set: (key, sealed) => {
      stored.set(key, sealed);
      return Promise.resolve();
    },
    put: (key, sealed) => {
      stored.set(key, sealed);
      return Promise.resolve();
    },
  };
};

describe("SYN-01: unlocking works without the PDS once the key store is cached", () => {
  test("a device unlocks from its cache after the PDS session is gone", async () => {
    const cache = memoryStore();
    const online = {
      suites: [experimental0],
      keyStores: cachedKeyStoreRepository(cache, memoryStore()),
    };
    const created = await createAccount(online, did, "hunter2");

    const offline = {
      suites: [experimental0],
      keyStores: cachedKeyStoreRepository(cache),
    };
    const { unlocked } = await unlockAccount(offline, did, {
      password: "hunter2",
      secretKey: created.secretKey,
    });
    expect(unlocked).toEqual(created.unlocked);
  });

  test("a new device fills its cache from the PDS", async () => {
    const remote = memoryStore();
    const first = {
      suites: [experimental0],
      keyStores: cachedKeyStoreRepository(memoryStore(), remote),
    };
    const created = await createAccount(first, did, "hunter2");

    const cache = memoryStore();
    await cachedKeyStoreRepository(cache, remote).get(did);
    expect(await cache.get(did)).toBeDefined();
    const offline = {
      suites: [experimental0],
      keyStores: cachedKeyStoreRepository(cache),
    };
    await expect(
      unlockAccount(offline, did, { password: "hunter2", secretKey: created.secretKey }),
    ).resolves.toBeDefined();
  });

  test("creating an account without a PDS session is refused", async () => {
    const offline = {
      suites: [experimental0],
      keyStores: cachedKeyStoreRepository(memoryStore()),
    };
    await expect(createAccount(offline, did, "hunter2")).rejects.toThrow("PDS session");
  });
});
