// The personal vault and its logins through the core's public interface
// (VLT-01, ITM-01, ITM-04, SEC-03; RFC 005 milestone 1 heads).
import { describe, expect, test } from "vitest";
import { experimental0 } from "@atproto-vault/crypto";
import {
  type AccountDeps,
  IntegrityError,
  type Login,
  type MemoryVaultRepository,
  type StoredRevision,
  type UnlockedAccount,
  type VaultDeps,
  createAccount,
  deleteLogin,
  listLogins,
  memoryVaultRepository,
  openPersonalVault,
  saveLogin,
  unlockAccount,
} from "../src/index.ts";

const did = "did:plc:alice";

let counter = 0;
const randomBytes = (length: number): Uint8Array => {
  counter += 1;
  return new Uint8Array(length).fill(counter % 256);
};

const login: Login = {
  title: "Example",
  username: "alice",
  password: "correct horse",
  urls: ["https://example.com/login"],
  notes: "Ünïcode notes ✓",
};

const setup = async (): Promise<{
  deps: VaultDeps & { vaults: MemoryVaultRepository };
  account: UnlockedAccount;
  accountDeps: AccountDeps;
  secretKey: Uint8Array;
}> => {
  const stored = new Map();
  const accountDeps: AccountDeps = {
    suites: [experimental0],
    keyStores: {
      get: (key: string) => Promise.resolve(stored.get(key)),
      put: (key, sealed) => {
        stored.set(key, sealed);
        return Promise.resolve();
      },
    },
  };
  const created = await createAccount(accountDeps, did, "pw");
  const vaults = memoryVaultRepository((key) => `at:space/${did}/org.scrolls.vault.vault/${key}`);
  return {
    deps: { suites: [experimental0], vaults, randomBytes },
    account: created,
    accountDeps,
    secretKey: created.secretKey,
  };
};

/** Has the server change the first stored revision. */
const tamperFirst = async (
  repository: Pick<MemoryVaultRepository, "listRevisions" | "replaceRevision">,
  uri: string,
  change: (revision: StoredRevision) => StoredRevision,
): Promise<void> => {
  const [stored] = await repository.listRevisions(uri);
  if (stored === undefined) {
    throw new Error("nothing stored");
  }
  repository.replaceRevision(uri, stored.sealed.id, change(stored));
};

describe("personal vault", () => {
  test("VLT-01: the first open creates the vault; later opens find it", async () => {
    const { deps, account } = await setup();
    const first = await openPersonalVault(deps, did, account);
    const again = await openPersonalVault(deps, did, account);
    expect(deps.vaults.vaults.size).toBe(1);
    expect(again.uri).toBe(first.uri);
    expect(again.key).toEqual(first.key);
  });

  test("ITM-01: another device of the same account reads saved logins", async () => {
    const { deps, account, accountDeps, secretKey } = await setup();
    const vault = await openPersonalVault(deps, did, account);
    await saveLogin(deps, vault, login);

    const otherDevice = await unlockAccount(accountDeps, did, { password: "pw", secretKey });
    const reopened = await openPersonalVault(deps, did, otherDevice);
    const [entry] = await listLogins(deps, reopened);
    expect(entry?.login).toEqual(login);
  });

  test("ITM-01: editing shows the new content only, sorted by title", async () => {
    const { deps, account } = await setup();
    const vault = await openPersonalVault(deps, did, account);
    const saved = await saveLogin(deps, vault, login);
    await saveLogin(deps, vault, { ...login, title: "Another" });
    await saveLogin(deps, vault, { ...login, password: "new password" }, saved);

    const entries = await listLogins(deps, vault);
    expect(entries.map((entry) => entry.login.title)).toEqual(["Another", "Example"]);
    expect(entries[1]?.login.password).toBe("new password");
    expect(entries[1]?.secret).toBe(saved.secret);
  });

  test("RFC 005 milestone 1: with two heads, the newest is shown", async () => {
    const { deps, account } = await setup();
    const vault = await openPersonalVault(deps, did, account);
    const at = (time: string): VaultDeps => ({ ...deps, now: () => new Date(time) });
    const saved = await saveLogin(at("2026-01-01T00:00:00Z"), vault, login);
    await saveLogin(at("2026-01-03T00:00:00Z"), vault, { ...login, password: "newer" }, saved);
    await saveLogin(at("2026-01-02T00:00:00Z"), vault, { ...login, password: "older" }, saved);

    const entries = await listLogins(deps, vault);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.login.password).toBe("newer");
    expect(deps.vaults.vaults.values().next().value?.revisions.size).toBe(3);
  });
});

/** `deps` with the clock set to `time`. */
const at = (deps: VaultDeps, time: string): VaultDeps => ({ ...deps, now: () => new Date(time) });

describe("ITM-04: deleting", () => {
  test("removes the login and its history; only the signed deletion stays", async () => {
    const { deps, account } = await setup();
    const vault = await openPersonalVault(deps, did, account);
    const first = await saveLogin(deps, vault, login);
    const edited = await saveLogin(deps, vault, { ...login, password: "two" }, first);
    await saveLogin(deps, vault, { ...login, title: "Kept" });

    await deleteLogin(deps, vault, edited);
    expect((await listLogins(deps, vault)).map((entry) => entry.login.title)).toEqual(["Kept"]);
    const left = await deps.vaults.listRevisions(vault.uri);
    expect(left.filter((revision) => revision.secret === edited.secret)).toHaveLength(1);
    expect(left).toHaveLength(2);
  });

  test("an older concurrent edit is removed with the history", async () => {
    const { deps, account } = await setup();
    const vault = await openPersonalVault(deps, did, account);
    const saved = await saveLogin(at(deps, "2026-01-01T00:00:00Z"), vault, login);
    await saveLogin(at(deps, "2026-01-02T00:00:00Z"), vault, { ...login, password: "x" }, saved);
    await deleteLogin(at(deps, "2026-01-03T00:00:00Z"), vault, saved);

    expect(await listLogins(deps, vault)).toEqual([]);
    expect(await deps.vaults.listRevisions(vault.uri)).toHaveLength(1);
  });

  test("RFC 005 milestone 1: a newer concurrent edit brings the login back", async () => {
    const { deps, account } = await setup();
    const vault = await openPersonalVault(deps, did, account);
    const saved = await saveLogin(at(deps, "2026-01-01T00:00:00Z"), vault, login);
    await deleteLogin(at(deps, "2026-01-02T00:00:00Z"), vault, saved);
    await saveLogin(at(deps, "2026-01-03T00:00:00Z"), vault, { ...login, password: "x" }, saved);

    const entries = await listLogins(deps, vault);
    expect(entries.map((entry) => entry.login.password)).toEqual(["x"]);
  });
});

describe("tampering", () => {
  const changes: readonly [string, (revision: StoredRevision) => StoredRevision][] = [
    ["secret ID", (revision) => ({ ...revision, secret: "other" })],
    ["parents", (revision) => ({ ...revision, parents: ["x"] })],
    ["author", (revision) => ({ ...revision, author: "did:plc:mallory" })],
    [
      "ciphertext",
      (revision) => ({
        ...revision,
        sealed: { ...revision.sealed, ciphertext: revision.sealed.ciphertext.map((b) => b ^ 1) },
      }),
    ],
  ];

  test.each(changes)("SEC-03: a changed %s is rejected", async (_name, change) => {
    const { deps, account } = await setup();
    const vault = await openPersonalVault(deps, did, account);
    await saveLogin(deps, vault, login);
    await tamperFirst(deps.vaults, vault.uri, change);
    await expect(listLogins(deps, vault)).rejects.toThrow(IntegrityError);
  });

  test("SEC-03: a revision signed by another identity is rejected", async () => {
    const { deps, account } = await setup();
    const vault = await openPersonalVault(deps, did, account);
    const { unlocked } = await experimental0.createKeyStore(did, {
      password: "x",
      secretKey: experimental0.generateSecretKey(),
    });
    await saveLogin(deps, { ...vault, keys: unlocked.keys }, login);
    await expect(listLogins(deps, vault)).rejects.toThrow(IntegrityError);
  });
});
