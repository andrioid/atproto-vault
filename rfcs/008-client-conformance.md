# RFC 008: Client conformance and security requirements

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 001       |

## Scope

Normative client requirements, the conformance test-suite, test vectors, extension isolation (no decrypted keys in content scripts, origin-checked autofill), and the rule that test-only cryptography must be excluded from production.

## Decisions

Browser extension:

- Decrypted keys are held only in a long-lived, privileged extension context:
  an offscreen document on Chromium and the background event page on Firefox.
  They never reach content scripts or page contexts. The Chromium service
  worker does not hold keys, because the browser can stop it at any time.
  (SEC-07, BEX-03, PLT-01)
- A credential is offered for a page based on how its saved origin matches the
  page. Exact-origin matches are offered first. Matches on the same registrable
  domain (a subdomain, or the parent domain) are offered too, ranked below
  exact matches. (BEX-01)
- A credential is filled only when the user acts, by choosing a suggestion or
  using a shortcut. Nothing is filled when a page loads. (BEX-01, SEC-07)

## Open questions

- How registrable domains are determined (Public Suffix List version and
  updates), and whether domains that host user content are excluded.
- Whether a credential saved on `https` is ever offered on `http`, or on a
  different port.

- Conformance levels: core-only clients versus full clients.
- Format and publication of test vectors.
