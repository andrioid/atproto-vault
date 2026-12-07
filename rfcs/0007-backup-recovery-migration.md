# RFC 0007: Backup, recovery and migration

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 0001       |

## Scope

Offline secret-key backup, trusted-device enrollment, independent encrypted backups, PDS migration, and avoiding a circular dependency with ATProto account recovery.

## Open questions

- Is reauthentication required for trusted-device enrollment?
- Backup format and the key metadata it includes.
- Social recovery via threshold shares of the existing secret key (deferred).
