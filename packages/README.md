# packages

Shared libraries for the reference implementation, as npm workspaces. The
split follows RFC 001 §6 and ARC-02.

| Package | Role |
|---|---|
| `core/` | Headless core: all protocol logic, no DOM, extension or Node dependencies. |
| `lexicons/` | `org.scrolls.vault.*` Lexicon schemas (RFC 004) and generated types. |
| `adapter-web/` | Adapters on web platform APIs: IndexedDB, Web Crypto, WebAuthn. |

`adapter-node` arrives with the CLI.
