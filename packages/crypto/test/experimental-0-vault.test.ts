// Vault keys and revisions in suite experimental-0 (RFC 002, RFC 005, RFC 006):
// round trips, and rejection of every tampered or misbound field (SEC-03).
import { MlKem1024 } from "@hpke/ml-kem";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { describe, expect, test } from "vitest";
import {
  type EnvelopeContext,
  IntegrityError,
  type IdentityKeys,
  type RevisionHeader,
} from "@atproto-vault/core";
import { experimental0 } from "../src/experimental-0.ts";

const did = "did:plc:alice";
const vault = `at:space/${did}/org.scrolls.vault.vault/abc`;

/** Returns a copy of `bytes` with one bit flipped at `index` (may be negative). */
const flipBit = (bytes: Uint8Array, index: number): Uint8Array => {
  const copy = bytes.slice();
  const at = index < 0 ? copy.length + index : index;
  copy[at] = (copy[at] ?? 0) ^ 1;
  return copy;
};

const identity = async (owner: string): Promise<IdentityKeys> =>
  (
    await experimental0.createKeyStore(owner, {
      password: "pw",
      secretKey: experimental0.generateSecretKey(),
    })
  ).unlocked.keys;

const alice = await identity(did);
const bob = await identity("did:plc:bob");

describe("ML-KEM-1024 keys", () => {
  test("hpke-js derives the same public key from the stored seed as noble", async () => {
    const kem = new MlKem1024();
    const pair = await kem.deriveKeyPair(alice.encryption.secretKey);
    const publicKey = new Uint8Array(await kem.serializePublicKey(pair.publicKey));
    expect(alice.encryption.secretKey).toHaveLength(64);
    expect(publicKey).toEqual(alice.encryption.publicKey);
  });
});

const context: EnvelopeContext = { vault, recipient: did };
const vaultKey = experimental0.generateVaultKey();
const envelope = await experimental0.wrapVaultKey(alice.encryption.publicKey, context, vaultKey);

describe("vault key envelopes", () => {
  test("the recipient opens the envelope", async () => {
    expect(await experimental0.unwrapVaultKey(alice.encryption, context, envelope)).toEqual(
      vaultKey,
    );
  });

  test.each([
    ["another recipient's key", bob.encryption, context, envelope],
    ["another vault", alice.encryption, { ...context, vault: `${vault}x` }, envelope],
    ["another recipient DID", alice.encryption, { ...context, recipient: "did:x:y" }, envelope],
    ["a changed KEM ciphertext", alice.encryption, context, flipBit(envelope, 0)],
    ["a changed AEAD ciphertext", alice.encryption, context, flipBit(envelope, -1)],
  ] as const)("SEC-03: %s is rejected", async (_name, keys, bound, changed) => {
    await expect(experimental0.unwrapVaultKey(keys, bound, changed)).rejects.toThrow(
      IntegrityError,
    );
  });
});

const header: RevisionHeader = { vault, secret: "s1", parents: ["p1", "p2"], author: did };
const plaintext = utf8ToBytes('{"title":"Example"}');
const sealed = await experimental0.sealRevision(vaultKey, alice.signing, header, plaintext);

describe("revisions", () => {
  test("a signed revision opens with the author's public key", async () => {
    expect(sealed.id).toMatch(/^[a-z2-7]{52}$/u);
    expect(
      await experimental0.openRevision(vaultKey, alice.signing.publicKey, header, sealed),
    ).toEqual(plaintext);
  });

  test.each([
    ["vault", { vault: `${vault}x` }, {}],
    ["secret", { secret: "s2" }, {}],
    ["parent removed", { parents: ["p1"] }, {}],
    ["parents reordered", { parents: ["p2", "p1"] }, {}],
    ["parents joined", { parents: ["p1p2"] }, {}],
    ["author", { author: "did:plc:bob" }, {}],
    ["ciphertext", {}, { ciphertext: flipBit(sealed.ciphertext, -1) }],
    ["signature", {}, { signature: flipBit(sealed.signature, 10) }],
    ["ID", {}, { id: "x".repeat(52) }],
  ] as const)("SEC-03: a changed %s is rejected", async (_name, headerChanges, sealedChanges) => {
    await expect(
      experimental0.openRevision(
        vaultKey,
        alice.signing.publicKey,
        { ...header, ...headerChanges },
        { ...sealed, ...sealedChanges },
      ),
    ).rejects.toThrow(IntegrityError);
  });

  test("SEC-03: another author's public key is rejected", async () => {
    await expect(
      experimental0.openRevision(vaultKey, bob.signing.publicKey, header, sealed),
    ).rejects.toThrow(IntegrityError);
  });

  test("SEC-03: a revision signed by someone else under the same vault key is rejected", async () => {
    const forged = await experimental0.sealRevision(vaultKey, bob.signing, header, plaintext);
    await expect(
      experimental0.openRevision(vaultKey, alice.signing.publicKey, header, forged),
    ).rejects.toThrow(IntegrityError);
  });
});
