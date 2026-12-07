# RFC 0003: Unlock modes and hardware security keys

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 0001       |

## Scope

Standard mode (master password + 256-bit software secret key), hardware mode (master password + hardware-derived secret), switching between modes with key rotation, atomic transition and crash recovery, and auto-lock.

## Open questions

- WebAuthn PRF: relying-party binding, cross-client portability, extension support.
- Enrolling and using multiple backup hardware keys without a software fallback.
- Legacy YubiKey HMAC challenge-response, to evaluate only.
- Stale-device behaviour and rollback resistance during a mode switch.
