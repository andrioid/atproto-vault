// Integration tests through the headless client's public interface
// (CONTRIBUTING: these cite requirement IDs).
import { describe, expect, test } from "vitest";
import { experimental0 } from "@atproto-vault/crypto";
import {
  type AccountDeps,
  AccountExistsError,
  type SealedKeyStore,
  UnlockError,
  UnsupportedSuiteError,
  createAccount,
  hasAccount,
  unlockAccount,
} from "../src/index.ts";

const did = "did:plc:alice";

/** Returns the stored key store, or throws if there is none. */
const storedKeyStore = (stored: ReadonlyMap<string, SealedKeyStore>): SealedKeyStore => {
  const sealed = stored.get(did);
  if (sealed === undefined) {
    throw new Error("key store not stored");
  }
  return sealed;
};

/** Returns a copy of `bytes` with one bit flipped at `index`. */
const flipBit = (bytes: Uint8Array, index: number): Uint8Array => {
  const copy = bytes.slice();
  copy[index] = (copy.at(index) ?? 0) ^ 1;
  return copy;
};

const setup = (): AccountDeps & { stored: Map<string, SealedKeyStore> } => {
  const stored = new Map<string, SealedKeyStore>();
  return {
    stored,
    suites: [experimental0],
    keyStores: {
      get: (key) => Promise.resolve(stored.get(key)),
      put: (key, sealed) => {
        stored.set(key, sealed);
        return Promise.resolve();
      },
    },
  };
};

describe("UNL-01: unlock with master password plus secret key", () => {
  test("a new account unlocks with its password and secret key", async () => {
    const deps = setup();
    expect(await hasAccount(deps, did)).toBe(false);
    const created = await createAccount(deps, did, "hunter2");
    expect(await hasAccount(deps, did)).toBe(true);
    const { unlocked } = await unlockAccount(deps, did, {
      password: "hunter2",
      secretKey: created.secretKey,
    });
    expect(unlocked).toEqual(created.unlocked);
  });

  test("the password alone does not unlock", async () => {
    const deps = setup();
    await createAccount(deps, did, "hunter2");
    await expect(
      unlockAccount(deps, did, {
        password: "hunter2",
        secretKey: experimental0.generateSecretKey(),
      }),
    ).rejects.toThrow(UnlockError);
  });

  test("the secret key alone does not unlock", async () => {
    const deps = setup();
    const created = await createAccount(deps, did, "hunter2");
    await expect(
      unlockAccount(deps, did, {
        password: "hunter3",
        secretKey: created.secretKey,
      }),
    ).rejects.toThrow(UnlockError);
  });

  test("creating a second account for the same DID is refused", async () => {
    const deps = setup();
    await createAccount(deps, did, "hunter2");
    await expect(createAccount(deps, did, "other")).rejects.toThrow(AccountExistsError);
  });
});

describe("SEC-03 and CNF-03: stored key stores are checked", () => {
  test("a modified key store is rejected", async () => {
    const deps = setup();
    const created = await createAccount(deps, did, "hunter2");
    const sealed = storedKeyStore(deps.stored);
    deps.stored.set(did, {
      ...sealed,
      sealedKeys: flipBit(sealed.sealedKeys, 100),
    });
    await expect(
      unlockAccount(deps, did, {
        password: "hunter2",
        secretKey: created.secretKey,
      }),
    ).rejects.toThrow(UnlockError);
  });

  test("a key store from an unknown suite is refused by ID", async () => {
    const deps = setup();
    const created = await createAccount(deps, did, "hunter2");
    const sealed = storedKeyStore(deps.stored);
    deps.stored.set(did, { ...sealed, suite: "unknown-suite" });
    await expect(
      unlockAccount(deps, did, {
        password: "hunter2",
        secretKey: created.secretKey,
      }),
    ).rejects.toThrow(UnsupportedSuiteError);
  });
});
