/**
 * Vault keys and revisions for suite `experimental-0` (RFC 002, RFC 005,
 * RFC 006).
 *
 * EXPERIMENTAL and unreviewed, like the rest of the suite (SEC-08, SEC-09).
 *
 * Vault key envelopes use HPKE (RFC 9180) in base mode, through hpke-js,
 * with pure ML-KEM-1024 as the KEM (draft-ietf-hpke-pq), HKDF-SHA384 and
 * AES-256-GCM. The envelope is `enc || ciphertext`. `info` names the suite and
 * purpose; the associated data binds the vault and the recipient's DID.
 *
 * A revision's content is sealed under the vault key with AES-256-GCM, with
 * the encoded header as associated data. The author signs the header and
 * ciphertext with ML-DSA-87, using the suite and purpose as the FIPS 204
 * context string. The revision ID is the unpadded lowercase base32 encoding
 * of SHA-256 over the signed message and the signature.
 *
 * Every variable-length field is encoded as a 4-byte big-endian length and
 * the bytes, so no two different headers encode the same.
 */
import { Aes256Gcm, CipherSuite, HkdfSha384 } from "@hpke/core";
import { MlKem1024 } from "@hpke/ml-kem";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import {
  type EnvelopeContext,
  IntegrityError,
  type KeyPair,
  type RevisionHeader,
  type SealedRevision,
  UnlockError,
} from "@atproto-vault/core";
import { SUITE_ID, open, seal } from "./experimental-0-base.ts";

const VAULT_KEY_LENGTH = 32;
const KEM_ENC_LENGTH = 1568;

const hpke = new CipherSuite({
  kem: new MlKem1024(),
  kdf: new HkdfSha384(),
  aead: new Aes256Gcm(),
});

const field = (bytes: Uint8Array): Uint8Array => {
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, bytes.length);
  return concatBytes(length, bytes);
};

const text = (value: string): Uint8Array => field(utf8ToBytes(value));

const envelopeAad = (context: EnvelopeContext): Uint8Array =>
  concatBytes(text(SUITE_ID), text("vault-key"), text(context.vault), text(context.recipient));

const headerBytes = (header: RevisionHeader): Uint8Array =>
  concatBytes(
    text(SUITE_ID),
    text("revision"),
    text(header.vault),
    text(header.secret),
    field(concatBytes(...header.parents.map(text))),
    text(header.author),
  );

const signedMessage = (header: RevisionHeader, ciphertext: Uint8Array): Uint8Array =>
  concatBytes(headerBytes(header), field(ciphertext));

const SIGNATURE_CONTEXT = utf8ToBytes(`${SUITE_ID}/revision`);

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

const base32 = (bytes: Uint8Array): string => {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += BASE32.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  return bits > 0 ? out + BASE32.charAt((value << (5 - bits)) & 31) : out;
};

const revisionId = (message: Uint8Array, signature: Uint8Array): string =>
  base32(sha256(concatBytes(field(message), field(signature))));

export const generateVaultKey = (): Uint8Array => randomBytes(VAULT_KEY_LENGTH);

export const wrapVaultKey = async (
  recipientPublicKey: Uint8Array,
  context: EnvelopeContext,
  vaultKey: Uint8Array,
): Promise<Uint8Array> => {
  const publicKey = await hpke.kem.deserializePublicKey(recipientPublicKey);
  const sealed = await hpke.seal(
    { recipientPublicKey: publicKey, info: utf8ToBytes(`${SUITE_ID}/vault-key`) },
    vaultKey,
    envelopeAad(context),
  );
  return concatBytes(new Uint8Array(sealed.enc), new Uint8Array(sealed.ct));
};

export const unwrapVaultKey = async (
  recipient: KeyPair,
  context: EnvelopeContext,
  envelope: Uint8Array,
): Promise<Uint8Array> => {
  try {
    const recipientKey = await hpke.kem.deserializePrivateKey(recipient.secretKey);
    const opened = await hpke.open(
      {
        recipientKey,
        enc: envelope.slice(0, KEM_ENC_LENGTH),
        info: utf8ToBytes(`${SUITE_ID}/vault-key`),
      },
      envelope.slice(KEM_ENC_LENGTH),
      envelopeAad(context),
    );
    return new Uint8Array(opened);
  } catch {
    throw new IntegrityError("vault key envelope");
  }
};

export const sealRevision = (
  vaultKey: Uint8Array,
  author: KeyPair,
  header: RevisionHeader,
  plaintext: Uint8Array,
): SealedRevision => {
  const ciphertext = seal(vaultKey, plaintext, headerBytes(header));
  const message = signedMessage(header, ciphertext);
  const signature = ml_dsa87.sign(message, author.secretKey, { context: SIGNATURE_CONTEXT });
  return { suite: SUITE_ID, id: revisionId(message, signature), ciphertext, signature };
};

export const openRevision = (
  vaultKey: Uint8Array,
  authorPublicKey: Uint8Array,
  header: RevisionHeader,
  sealed: SealedRevision,
): Uint8Array => {
  const message = signedMessage(header, sealed.ciphertext);
  if (sealed.suite !== SUITE_ID || revisionId(message, sealed.signature) !== sealed.id) {
    throw new IntegrityError("revision ID");
  }
  if (
    !ml_dsa87.verify(sealed.signature, message, authorPublicKey, { context: SIGNATURE_CONTEXT })
  ) {
    throw new IntegrityError("revision signature");
  }
  try {
    return open(vaultKey, sealed.ciphertext, headerBytes(header));
  } catch (error) {
    if (error instanceof UnlockError) {
      throw new IntegrityError("revision content");
    }
    throw error;
  }
};
