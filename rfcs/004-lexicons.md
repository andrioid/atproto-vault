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
  - A vault is a personal Space of type `org.scrolls.vault.vault` with a
    random space key (128 bits, base32). A client finds its own vaults with
    `listSpaces` filtered by that type, so no pointer record is needed.
  - Each member's copy of the vault key is an `org.scrolls.vault.keyEnvelope`
    record keyed by the member's DID: suite ID, recipient DID and the
    envelope (RFC 006).
  - Each edit is an `org.scrolls.vault.revision` record (RFC 005). Visible
    fields: suite ID, the opaque secret ID, parent revision IDs and the
    author's DID. The content (title, username, password, URLs, notes and the
    author's timestamp) is only in the ciphertext. The record key is the
    revision ID, which the suite derives from the content, so a server can't
    move a revision to another name.
  - The OAuth scope covers exactly these: the account Space with its key
    store, and vault Spaces with envelopes and revisions, each with
    `manage=create`.
- What the PDS observes about a vault: that it exists, how many secrets and
  revisions it holds, their sizes and timing, which revisions replace which,
  and who wrote them. It doesn't see names, URLs or any secret content. Only
  members and the hosting PDS see any of this (PRV-03).
- The key store, envelopes and revisions are written with `createRecord`,
  which the PDS refuses when the record already exists, so writes are safe
  without compare-and-swap.

## Open questions

- Spaces addressing: AT URI, CID and strong references for revisions.
- Blob versus record storage for large secrets and attachments.
