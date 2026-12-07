# RFC 0004: Vault and secret Lexicons

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 0001       |

## Scope

Lexicon schemas for vaults, secrets, heads, revisions, key envelopes and membership. Also covers what the PDS can observe (metadata leakage).

## Decisions

- The Lexicon namespace is `org.scrolls.vault.*`, from the domain `vault.scrolls.org`.

## Open questions

- Spaces addressing: AT URI, CID and strong references for revisions.
- Blob versus record storage for large secrets and attachments.
