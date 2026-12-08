# RFC 004: Vault and secret Lexicons

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 001       |

## Scope

Lexicon schemas for vaults, secrets, revisions, key envelopes and membership. Also covers what the PDS can observe (metadata leakage).

## Decisions

- The Lexicon namespace is `org.scrolls.vault.*`, from the domain `vault.scrolls.org`.
- Experimental names, which may change before a release:
  - The account key store lives in a personal Space of type
    `org.scrolls.vault.account` with space key `self`, as one
    `org.scrolls.vault.keyStore` record with record key `self`. The schema is
    in `packages/lexicons/lexicons/`.
  - Vault Spaces will use the type `org.scrolls.vault.vault` with random
    space keys.
- The key store is written with `createRecord`, which the PDS refuses when the
  record already exists, so creating it is safe without compare-and-swap.

## Open questions

- Spaces addressing: AT URI, CID and strong references for revisions.
- Blob versus record storage for large secrets and attachments.
