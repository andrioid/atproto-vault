# packages

Shared libraries for the reference implementation, as npm workspaces. The
split follows RFC 001 §6 and ARC-02.

| Package | Role |
|---|---|
| `core/` | Headless core: all protocol logic, no DOM, extension or Node dependencies. |
| `crypto/` | Crypto suites behind the core's `CryptoSuite` interface (RFC 002). Experimental. |
| `atproto/` | Everything that talks ATProto. The only package with an ATProto library dependency. |
| `lexicons/` | `org.scrolls.vault.*` Lexicon schemas (RFC 004) and the names they define. |
| `adapter-web/` | Adapters on web platform APIs: IndexedDB, Web Crypto, WebAuthn. |

`adapter-node` arrives with the CLI.
