# RFC 0006: Shared vaults, permissions and key rotation

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 0001       |

## Scope

Reader/editor/administrator roles, signed membership authorizations, key envelopes, trust bootstrap, identity verification (fingerprints/QR), key-change alerts, revocation and rotation.

## Decisions

- There is no administrator-configurable retention or purge.
- New members can read only current revisions, never history from before they joined (SEC-10).

## Open questions

- Server-side write capabilities that separate readers from editors.
- Group ownership via Atmospheric Groups.
- Administrator authority and how its succession is bootstrapped.
