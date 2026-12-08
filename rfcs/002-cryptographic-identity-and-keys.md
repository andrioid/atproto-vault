# RFC 002: Cryptographic identity and key hierarchy

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 001       |

## Scope

The key hierarchy (unlock material, key-store keys, user identity key pairs, per-vault keys), the post-quantum crypto suite, KDF, key wrapping, nonces, domain separation, canonical encoding, algorithm identifiers and downgrade resistance.

## Decisions

- The account key store (the user's identity keys, protected by the unlock
  material) lives in its own private Space, separate from every vault's Space.
- User public keys are never published in a public record. They are exchanged
  when a user is invited to a shared vault, and verified out of band (SHR-05,
  PRV-03). See RFC 006.

- **No cryptographic algorithm or construction is settled.** Everything in
  this RFC, including the provisional suite, is for experimenting only.
  Choosing the final suite needs review by cryptographers, not only by the
  project's contributors, before anything here becomes normative (SEC-06,
  SEC-09).

- The crypto suite is pluggable. Every encrypted or signed object names its
  suite with an explicit identifier (CNF-03). The core reaches primitives only
  through the crypto adapter, so a suite can be added or replaced without
  changing the protocol logic.
- The suite is not decided yet. Until it is, the reference implementation uses
  one provisional suite built on the candidate baseline. Its key envelopes use
  pure ML-KEM-1024 in HPKE, as defined in draft-ietf-hpke-pq, with no
  classical hybrid. Its identifier marks it as provisional. Data it protects is
  not guaranteed to stay readable once the final suite is chosen, and it must
  not protect real secrets (SEC-08, SEC-09).
- The provisional suite's ID is `experimental-0`, implemented in
  `@atproto-vault/crypto`. Unlock follows the shape of 1Password's two-secret
  key derivation (2SKD), a published design, with Argon2id in place of
  PBKDF2 (UNL-01):
  - `passwordPart = Argon2id(NFKD(trim(password)), HKDF(salt, did))`, with
    64 MiB, 3 passes and 4 lanes (RFC 9106's second recommended option).
  - `secretPart = HKDF-SHA256(secretKey, did)`, from a 256-bit secret key.
  - The unlock key is `passwordPart XOR secretPart`.
  - The unlock key wraps a random key-store key, which seals the identity key
    pairs (ML-KEM-1024 and ML-DSA-87). Both use AES-256-GCM with a fresh
    random nonce and the suite ID, DID and purpose as associated data.
  - The Argon2id parameters are fixed by the suite ID and not stored with the
    key store, so a server cannot downgrade them.
  - Data a device keeps locally (such as the encrypted OAuth session) is
    sealed with a local key, `HKDF-SHA256(keyStoreKey, did)`. It doesn't
    depend on the password, so it survives a password change.
  - The ML-KEM-1024 key pair is stored as its 64-byte seed (d‖z), the
    private-key form that HPKE uses.
  - A vault key (256 bits, random) is encrypted to each member with HPKE
    (RFC 9180) in base mode through hpke-js: ML-KEM-1024 as the KEM,
    HKDF-SHA384 and AES-256-GCM. `info` names the suite and purpose; the
    associated data binds the vault and the recipient's DID.
  - A revision's content is sealed under the vault key with AES-256-GCM,
    with the revision's visible fields as associated data. The author signs
    the visible fields and ciphertext with ML-DSA-87, with the suite and
    purpose as the FIPS 204 context string. The revision ID is SHA-256 over
    the signed message and signature. Fields are length-prefixed so that no
    two headers encode the same.

  These are experimental choices for cryptographers to review, not settled
  ones.

## Open questions

- hpke-js's ML-KEM comes from the `mlkem` package, while the identity keys
  are generated with `@noble/post-quantum`. A test checks that both derive
  the same public key from a seed. Should one ML-KEM implementation be used
  everywhere?
- hpke-js falls back to `import("node:crypto")` where Web Crypto is missing,
  so the extension bundle contains that import. Browsers never reach it.

- `experimental-0` uses pure-JS `@noble` libraries everywhere, including
  AES-GCM. Should the final suite use Web Crypto, with non-extractable keys,
  where the platform offers it?
- Argon2id takes about 0.5 s in Node at these parameters with pure JS. Is that
  acceptable on low-end devices, or is WASM needed?

- Which reviewed hybrid PQ encryption/message format? (ML-KEM alone is not authenticated encryption.)
- Candidate baseline: AES-256-GCM, Argon2id, ML-KEM-1024, ML-DSA-87, platform CSPRNG. None of these are approved yet.
- Library audit scope and browser compatibility (Web Crypto, WASM Argon2id, e.g. `@noble/post-quantum`, which is not an endorsement).
- How are user public keys pinned once exchanged?

## Research notes: age and SOPS

Checked on 2026-12-07. These notes inform the open questions above. They are
not decisions.

- **age** ([C2SP spec](https://c2sp.org/age), format `age-encryption.org/v1`)
  has had a native hybrid post-quantum recipient since v1.3.0 (2025-12). It
  is MLKEM768-X25519 (X-Wing) through HPKE, using the KEM from
  draft-ietf-hpke-pq. Since v1.4.0 (2026-12), `age-keygen` makes PQ keys by
  default. A random file key is wrapped once per recipient. That is the same
  shape as our per-vault key in per-member key envelopes.
- **typage** (`age-encryption` on npm) is the TypeScript implementation. It
  supports the PQ recipient and runs in browsers and Node. It is built on
  `@noble/*` and also supports WebAuthn PRF.
- **SOPS** has no PQ work of its own. It gained age's hybrid PQ identities in
  3.12.0.
- **Mismatches with the candidate baseline:**
  - age uses ML-KEM-768, not ML-KEM-1024. draft-ietf-hpke-pq also defines
    MLKEM1024-P384, but age doesn't implement it.
  - age's payload cipher is ChaCha20-Poly1305, not AES-256-GCM.
  - age's passphrase recipient uses scrypt, not Argon2id, and has to be the
    only recipient of a file. Unlock with a password and a secret key (UNL-01)
    would need its own KDF step outside age.
  - age does not authenticate senders, by design. Revisions and membership
    still need a separate signature layer (SEC-03), and binding signatures to
    ciphertext needs care.
- **Audits:**
  - `@noble/post-quantum` has no independent audit, and ML-DSA signing is not
    constant-time.
  - `@noble/hashes` and `@noble/ciphers` were audited at v1.0.0. The hashes
    audit excluded Argon2, and typage depends on their 2.x releases.
  - We found no independent audit of age or typage.

### Open questions raised

- Should the final suite use age's X-Wing recipients (ML-KEM-768) in place of
  ML-KEM-1024? Undecided. The pluggable suite keeps both options open. (SEC-04,
  SEC-06)
- Should the final suite be hybrid (for example MLKEM1024-P384 or X-Wing), so
  that it stays secure if ML-KEM or its implementation fails? The provisional
  suite uses pure ML-KEM-1024.

