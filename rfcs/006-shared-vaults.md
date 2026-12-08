# RFC 006: Shared vaults, permissions and key rotation

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 001       |

## Scope

Reader/editor/administrator roles, signed membership authorizations, key envelopes, trust bootstrap, identity verification (fingerprints/QR), key-change alerts, revocation and rotation.

## Decisions

- Members exchange public keys at invite time, for example through the shared
  vault's Space or an invite link. Nothing in a public repository reveals that
  a vault exists, who its members are, or that an account uses vaults
  (PRV-03). Keys are verified out of band (SHR-05).

- There is no administrator-configurable retention or purge.
- New members can read only current revisions, never history from before they joined (SEC-10).

## Open questions

- Server-side write capabilities that separate readers from editors.
- Group ownership via Atmospheric Groups.
- Administrator authority and how its succession is bootstrapped.
