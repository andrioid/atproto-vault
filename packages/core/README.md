# @atproto-vault/core

The headless client core (RFC 001 §6, ARC-02). It holds all protocol logic and
reaches the platform only through injected adapters.

It must not depend on DOM, browser-extension or Node APIs. Its `tsconfig.json`
includes only the `ES2023` library and no ambient types, so the type check
fails if any of them are used.
