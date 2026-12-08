# RFC 003: Unlock modes and hardware security keys

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 001       |

## Scope

Standard mode (master password + 256-bit software secret key), hardware mode (master password + hardware-derived secret), switching between modes with key rotation, atomic transition and crash recovery, and auto-lock.

## Decisions

- Auto-lock follows one fixed rule with no settings (BEX-03, UX-01). An
  unlocked client locks after 15 minutes idle, immediately when the
  operating system's screen locks, and when the browser closes.
- "Idle" means no user input on the computer, as reported by the operating
  system (for example `chrome.idle`). Nothing a web page does can reset the
  idle period, and neither can extension activity such as fills.
- Where a platform doesn't report screen lock, auto-lock relies on the idle
  period and browser close alone. The idle period is the same everywhere.

- In standard mode, the secret key is stored in the client's local storage
  on each enrolled device. It is useless without the master password. A new
  device gets it from the offline backup (REC-01) or from an enrolled device
  (REC-02). (UNL-01)

## Open questions

- The equivalent auto-lock rule for the CLI (CLI-03), which has no screen-lock
  or browser-close signal of its own.

- WebAuthn PRF: relying-party binding, cross-client portability, extension support.
- Enrolling and using multiple backup hardware keys without a software fallback.
- Legacy YubiKey HMAC challenge-response, to evaluate only.
- Stale-device behaviour and rollback resistance during a mode switch.
