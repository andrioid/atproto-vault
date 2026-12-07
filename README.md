# atproto-vault

> Placeholder name. Draft. **Do not store real secrets.** The project has had
> no security review.

atproto-vault is an open, interoperable protocol for end-to-end encrypted
secrets stored in [ATProto Spaces](https://atproto.com/specs/space), and a
reference password manager built on it. Users own their encrypted vaults and
move them with the rest of their ATProto data. No password-manager backend is
involved.

## Goals

- Create an interoperable standard for storing secrets on Atproto
- Create a fully featured password-manager client on top

## Key properties (targets)

- All sensitive data is encrypted on the client. The PDS stores ciphertext only.
- Vault keys are independent of ATProto keys. Post-quantum confidentiality is
  required from launch.
- Personal and group-owned vaults share one data model.
- Local-first: offline reads and edits, explicit conflict resolution.
- No recovery backdoors: no escrow and no administrator override.

## Repository layout

| Path | Contents |
|---|---|
| `requirements.yaml` | requirements: the source of truth (requirements-yaml format) |
| `rfcs/` | protocol specifications ([index](rfcs/README.md)) |
| `apps/` | user-facing clients (none yet) |
| `packages/` | shared libraries (none yet) |
| `site/` | static site (Astro Starlight) that serves the RFCs and requirements |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). It covers the source-of-truth chain,
the testing strategy and the tooling.

## License

Code: [Apache-2.0](LICENSE). RFC texts: [CC-BY-4.0](rfcs/LICENSE).
