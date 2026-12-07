# RFC 0002: Cryptographic identity and key hierarchy

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 0001       |

## Scope

The key hierarchy (unlock material, key-store keys, user identity key pairs, per-vault keys), the post-quantum crypto suite, KDF, key wrapping, nonces, domain separation, canonical encoding, algorithm identifiers and downgrade resistance.

## Open questions

- Which reviewed hybrid PQ encryption/message format? (ML-KEM alone is not authenticated encryption.)
- Candidate baseline: AES-256-GCM, Argon2id, ML-KEM-1024, ML-DSA-87, platform CSPRNG. None of these are approved yet.
- Library audit scope and browser compatibility (Web Crypto, WASM Argon2id, e.g. `@noble/post-quantum`, which is not an endorsement).
- How are user public keys published and pinned?
