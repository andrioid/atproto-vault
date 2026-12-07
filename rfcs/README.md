# RFCs

These are the specifications for the atproto-vault protocol. They reflect
[`requirements.yaml`](../requirements.yaml), which is the source of truth. They
specify how the protocol meets the requirements, and normative sections cite the
requirement IDs they serve. If an RFC and the requirements disagree, the
requirements win. The reference implementation never defines the protocol.

## Statuses

- **Stub**: scope and open questions only.
- **Draft**: under discussion; may change incompatibly.
- **Proposed**: complete; awaiting review.
- **Accepted**: normative. Changes need a new RFC or an erratum.
- **Superseded**: replaced by a later RFC.

## Structure

Each RFC has: a status table, abstract, conventions (RFC 2119/8174), motivation,
normative requirements, security considerations, privacy considerations,
alternatives considered, open questions and references.

Diagrams use [Mermaid](https://mermaid.js.org) code blocks so they render
on GitHub and stay diffable.

Wire formats and crypto suites are versioned independently of client releases.
Normative behaviour SHOULD come with published test vectors and conformance
tests. Where they live in the repo is still open.

RFCs are numbered with three digits (`001`, `002`, …), in the order they are
proposed.

## Index

| RFC | Title | Status |
|---|---|---|
| [001](001-architecture.md) | Architecture, goals and threat model | Draft |
| [002](002-cryptographic-identity-and-keys.md) | Cryptographic identity and key hierarchy | Stub |
| [003](003-unlock-modes.md) | Unlock modes and hardware security keys | Stub |
| [004](004-lexicons.md) | Vault and secret Lexicons | Stub |
| [005](005-revisions-and-sync.md) | Revisions, synchronization and conflict resolution | Stub |
| [006](006-shared-vaults.md) | Shared vaults, permissions and key rotation | Stub |
| [007](007-backup-recovery-migration.md) | Backup, recovery and migration | Stub |
| [008](008-client-conformance.md) | Client conformance and security requirements | Stub |

## License

The RFC texts are licensed under CC-BY-4.0 (see [LICENSE](LICENSE)). Code in
this repository is Apache-2.0.
