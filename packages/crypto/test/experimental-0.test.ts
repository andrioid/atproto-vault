// Unit tests for suite `experimental-0` (CONTRIBUTING: crypto gets unit tests
// with known-answer vectors, tampered input and nonce handling).
import { gcm } from "@noble/ciphers/aes.js";
import { argon2id } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { describe, expect, test } from "vitest";
import { UnlockError } from "@atproto-vault/core";
import {
  deriveUnlockKey,
  experimental0,
  normalizePassword,
  open,
  seal,
} from "../src/experimental-0.ts";

/** Returns a copy of `bytes` with one bit flipped at `index` (may be negative). */
const flipBit = (bytes: Uint8Array, index: number): Uint8Array => {
  const copy = bytes.slice();
  const position = index < 0 ? copy.length + index : index;
  copy[position] = (copy.at(position) ?? 0) ^ 1;
  return copy;
};

const fill = (length: number, byte: number): Uint8Array => new Uint8Array(length).fill(byte);

describe("known-answer vectors for the primitives", () => {
  test("HKDF-SHA256, RFC 5869 test case 1", () => {
    const okm = hkdf(
      sha256,
      fill(22, 0x0b),
      hexToBytes("000102030405060708090a0b0c"),
      hexToBytes("f0f1f2f3f4f5f6f7f8f9"),
      42,
    );
    expect(bytesToHex(okm)).toBe(
      "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865",
    );
  });

  test("Argon2id, RFC 9106 section 5.3", () => {
    const tag = argon2id(fill(32, 0x01), fill(16, 0x02), {
      t: 3,
      m: 32,
      p: 4,
      dkLen: 32,
      key: fill(8, 0x03),
      personalization: fill(12, 0x04),
    });
    expect(bytesToHex(tag)).toBe(
      "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659",
    );
  });

  test("AES-256-GCM, GCM specification test cases 13 and 14", () => {
    const key = new Uint8Array(32);
    const nonce = new Uint8Array(12);
    expect(bytesToHex(gcm(key, nonce).encrypt(new Uint8Array(0)))).toBe(
      "530f8afbc74536b9a963b4f1c4cb738b",
    );
    expect(bytesToHex(gcm(key, nonce).encrypt(new Uint8Array(16)))).toBe(
      "cea7403d4d606b6e074ec5d3baf39d18d0d1c8a799996bf0265b98b5d48ab919",
    );
  });
});

describe("seal and open", () => {
  const key = fill(32, 0x42);
  const aad = utf8ToBytes("context");
  const plaintext = utf8ToBytes("secret");

  test("round-trips", () => {
    expect(open(key, seal(key, plaintext, aad), aad)).toEqual(plaintext);
  });

  test("uses a fresh nonce for every seal", () => {
    const first = seal(key, plaintext, aad);
    const second = seal(key, plaintext, aad);
    expect(first.subarray(0, 12)).not.toEqual(second.subarray(0, 12));
  });

  test("rejects a tampered nonce, ciphertext or tag", () => {
    const sealed = seal(key, plaintext, aad);
    expect(() => open(key, flipBit(sealed, 0), aad)).toThrow(UnlockError);
    expect(() => open(key, flipBit(sealed, 12), aad)).toThrow(UnlockError);
    expect(() => open(key, flipBit(sealed, -1), aad)).toThrow(UnlockError);
  });

  test("rejects the wrong associated data or key", () => {
    const sealed = seal(key, plaintext, aad);
    expect(() => open(key, sealed, utf8ToBytes("other"))).toThrow(UnlockError);
    expect(() => open(fill(32, 0x43), sealed, aad)).toThrow(UnlockError);
  });

  test("rejects input shorter than a nonce", () => {
    expect(() => open(key, new Uint8Array(5), aad)).toThrow(UnlockError);
  });
});

describe("two-secret key derivation", () => {
  const did = "did:plc:testaccount";
  const salt = fill(16, 0x07);
  const secretKey = fill(32, 0x09);

  test("cross-checked vector for the full derivation", () => {
    const key = deriveUnlockKey(did, salt, {
      password: "correct horse",
      secretKey,
    });
    expect(bytesToHex(key)).toBe(REGRESSION_UNLOCK_KEY);
  });

  test("depends on the password, the secret key and the DID", () => {
    const base = deriveUnlockKey(did, salt, { password: "pw", secretKey });
    expect(deriveUnlockKey(did, salt, { password: "pw2", secretKey })).not.toEqual(base);
    expect(
      deriveUnlockKey(did, salt, {
        password: "pw",
        secretKey: fill(32, 0x0a),
      }),
    ).not.toEqual(base);
    expect(deriveUnlockKey("did:plc:other", salt, { password: "pw", secretKey })).not.toEqual(base);
  });

  test("normalizes passwords: trims and applies NFKD", () => {
    expect(normalizePassword("  café ")).toBe("café");
    expect(deriveUnlockKey(did, salt, { password: " café", secretKey })).toEqual(
      deriveUnlockKey(did, salt, { password: "café", secretKey }),
    );
  });

  test("rejects a secret key of the wrong length", () => {
    expect(() => deriveUnlockKey(did, salt, { password: "pw", secretKey: fill(31, 1) })).toThrow(
      UnlockError,
    );
  });
});

describe("key store", () => {
  const did = "did:plc:testaccount";
  const unlock = { password: "pw", secretKey: fill(32, 0x09) };

  test("rejects a tampered salt, wrapped key or sealed keys", async () => {
    const { sealed } = await experimental0.createKeyStore(did, unlock);
    await expect(
      experimental0.openKeyStore(did, { ...sealed, salt: flipBit(sealed.salt, -1) }, unlock),
    ).rejects.toThrow(UnlockError);
    await expect(
      experimental0.openKeyStore(
        did,
        { ...sealed, wrappedKey: flipBit(sealed.wrappedKey, -1) },
        unlock,
      ),
    ).rejects.toThrow(UnlockError);
    await expect(
      experimental0.openKeyStore(
        did,
        { ...sealed, sealedKeys: flipBit(sealed.sealedKeys, -1) },
        unlock,
      ),
    ).rejects.toThrow(UnlockError);
  });

  test("is bound to the account's DID", async () => {
    const { sealed } = await experimental0.createKeyStore(did, unlock);
    await expect(experimental0.openKeyStore("did:plc:other", sealed, unlock)).rejects.toThrow(
      UnlockError,
    );
  });
});

describe("local sealing", () => {
  const did = "did:plc:testaccount";
  const unlock = { password: "pw", secretKey: fill(32, 0x09) };
  const plaintext = utf8ToBytes("oauth session");

  test("round-trips, survives reopening, and is bound to its purpose", async () => {
    const { sealed, unlocked } = await experimental0.createKeyStore(did, unlock);
    const reopened = await experimental0.openKeyStore(did, sealed, unlock);
    expect(reopened.localKey).toEqual(unlocked.localKey);

    const local = await experimental0.sealLocal(unlocked.localKey, did, "session", plaintext);
    expect(await experimental0.openLocal(reopened.localKey, did, "session", local)).toEqual(
      plaintext,
    );
    await expect(experimental0.openLocal(unlocked.localKey, did, "other", local)).rejects.toThrow(
      UnlockError,
    );
    await expect(
      experimental0.openLocal(unlocked.localKey, did, "session", flipBit(local, -1)),
    ).rejects.toThrow(UnlockError);
  });
});

// Computed independently with hash-wasm (Argon2 reference code compiled to
// WASM) and Node's built-in HKDF, which share no code with @noble.
const REGRESSION_UNLOCK_KEY = "a03f71088c792206823653a11bb254a2d241e1eac5197e7e6d49de2ff79cb373";
