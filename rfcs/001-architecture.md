# RFC 001: Architecture, goals and threat model

| Field    | Value                                   |
|----------|-----------------------------------------|
| Status   | Draft                                   |
| Created  | 2026-12-07                              |
| Requires | —                                       |
| Replaces | —                                       |

## Abstract

This RFC describes the architecture of `atproto-vault` (placeholder name): an
interoperable protocol for storing end-to-end encrypted secrets in ATProto
Spaces, and a reference password-manager client built on that protocol. It
sets out the goals, the system model, the trust boundaries and the threat
model. RFCs 002–008 build on these. This RFC does not select cryptographic
primitives or wire formats.

## Conventions

Requirement IDs in parentheses, such as (SEC-01), refer to
[`requirements.yaml`](../requirements.yaml), which is the source of truth.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD",
"SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this
document are to be interpreted as described in BCP 14 [RFC 2119] [RFC 8174]
when, and only when, they appear in all capitals, as shown here.

## 1. Motivation

Password managers today are proprietary services. Users pay a separate
subscription, and the encrypted vault lives in the vendor's backend with the
vendor's formats. ATProto already gives users a portable identity (DID) and a
personal data server (PDS) they can move between hosts, and Spaces adds private,
access-controlled storage. Storing encrypted vaults there lets users own them
and migrate them with the rest of their ATProto data, with no password-manager
backend in between.

Goals (from `requirements.yaml`):

- Create an interoperable standard for storing secrets on Atproto.
- Create a fully featured password-manager client on top.

Non-goals:

- Deriving vault keys from ATProto authentication or signing keys.
- Inventing new cryptographic constructions.

## 2. Terminology

- **Owner DID**: the DID of the personal account or group that owns a vault.
- **Vault**: a set of secrets that share one access boundary and one random
  vault key. Conceptually, a vault is a Space owned by the owner DID.
- **Secret**: one logical item (login, note, TOTP seed, …) identified by a stable
  opaque resource ID.
- **Revision**: an immutable, complete, encrypted snapshot of a secret, with
  references to its parent revision(s).
- **Head**: a revision of a secret that no other revision names as a parent.
  Heads are computed by clients, not stored (RFC 005).
- **Key envelope**: a vault key encrypted and authenticated for one authorized
  member.
- **Unlock material**: what a user presents to unlock: a master password plus
  either a software secret key or a hardware-derived secret.
- **Conforming client**: a client that satisfies RFC 008.

## 3. System model

### 3.1 Components

```mermaid
flowchart TB
  subgraph device["Client device"]
    ui["UI<br/>(browser extension / CLI / native)"]
    core["Headless core"]
    crypto["Crypto adapter"]
    authn["Authenticator adapter"]
    replica[("Encrypted local replica<br/>(storage adapter)")]
    ui --> core
    core --> crypto
    core --> authn
    core --> replica
  end
  pds[("PDS / Space host<br/>stores records and blobs, enforces access")]
  core -- "ATProto (OAuth, Spaces API)<br/>ciphertext only" --> pds
```

- The **PDS / Space host** stores records, enforces ATProto access control, and
  performs compare-and-swap writes where available. It is trusted for
  availability only, and only partially. It is not trusted for confidentiality
  or integrity.
- The **headless core** holds all protocol logic: key hierarchy, encryption,
  revisions, sync and conflict handling. It MUST NOT depend on DOM or
  browser-extension APIs. Storage, networking, cryptography and hardware
  authenticators are injected as adapters. (ARC-02)
- **Clients** (browser extension first, then CLI and native) consume the core.

### 3.2 Architectural requirements

1. All sensitive data MUST be encrypted on the client before it leaves the
   device. This includes titles, URLs, usernames, categories, tags, notes, TOTP
   seeds, passwords and every other semantic field. (SEC-01)
2. Vault encryption MUST be independent of ATProto authentication and of trust
   in the PDS. Vault keys MUST NOT be derived from ATProto authentication or
   signing keys. (SEC-02)
3. Each vault MUST have its own independently generated random vault key. (VLT-02)
4. Personal and group-owned vaults MUST use the same data model. Group
   ownership (e.g. Atmospheric Groups) is an OPTIONAL extension and MUST NOT be
   a prerequisite for personal vaults. (VLT-01, VLT-03)
5. Each logical secret MUST be stored under a stable opaque resource ID. A
   monolithic encrypted database MUST NOT be used. (SYN-03)
6. Clients MUST keep an encrypted local replica and MUST support offline reads
   and edits with eventual synchronization. Concurrent edits to the same secret
   MUST be preserved and resolved explicitly; silent last-write-wins MUST NOT be
   used (RFC 005). (SYN-01, SYN-02, SYN-03)
7. Search and filtering MUST happen on the client. A persistent local index MUST
   be protected at least as strongly as the data it indexes. (BEX-04, CLI-04)
8. Ordinary operation MUST NOT require any service beyond the owner's PDS.
   Migration MUST NOT depend on the PDS hostname. (ARC-01, REC-04)
9. Wire formats and cryptographic suites MUST carry explicit version and
   algorithm identifiers and MUST be versioned independently of client
   releases. (CNF-03)
10. Cryptography MUST use established, reviewed protocols and maintained,
    audited libraries. Post-quantum confidentiality is a launch requirement
    (RFC 002). (SEC-04, SEC-06)

### 3.3 Key hierarchy (overview)

RFC 002 specifies the key hierarchy. At this level it separates:

- account unlock material (password + secret key, or password + hardware secret)
- account key-store keys, derived from or protected by the unlock material
- user identity key pairs (post-quantum encryption and signing), protected by
  the key store
- per-vault symmetric keys, distributed through key envelopes

```mermaid
flowchart TB
  pw["Master password"]
  second["Second secret<br/>(software secret key or hardware-derived secret)"]
  ks["Account key-store keys"]
  id["User identity key pairs<br/>(PQ encryption + signing)"]
  env["Key envelopes<br/>(one per authorized member)"]
  vk["Per-vault symmetric key<br/>(random, one per vault)"]
  data["Encrypted secret revisions"]
  pw --> ks
  second --> ks
  ks -- protects --> id
  id -- opens --> env
  env -- carries --> vk
  vk -- encrypts --> data
```

The arrows show which key protects or unlocks which. Exact derivations and
constructions are left to RFC 002. Vault keys are never derived from ATProto
keys.

Unlock modes and switching between them are covered in RFC 003. Recovery and
backup are covered in RFC 007.

## 4. Trust model

| Party | Trusted for | Not trusted for |
|---|---|---|
| User's unlocked client | everything it can decrypt | — |
| PDS / Space host | storage, access control, availability (partially) | confidentiality, integrity, freshness |
| ATProto account / OAuth session | authorizing writes to the PDS | unlocking vaults, authorizing cryptographic membership |
| DID document / published public keys | discovery | authenticity of identity keys, unless verified or pinned |
| Vault members | what their role permits | not copying secrets they can read |

## 5. Threat model

### 5.1 Target guarantees

These are targets, not demonstrated properties.

| Threat | Expected protection |
|---|---|
| Compromised PDS / stolen ciphertext | No plaintext disclosure. Conforming clients reject forged or modified revisions and unauthorized key envelopes. (SEC-01, SEC-03) |
| Compromised ATProto account | Does not by itself unlock vaults or authorize cryptographic membership changes. (SEC-02) |
| Public-key substitution | Verified/pinned identities. Key changes are explicit and surfaced to the user. (SHR-05, SHR-06) |
| Malicious team member | Cannot forge another member's signatures or grant membership that conforming clients accept. Can still copy secrets they already have access to. (SEC-03) |
| Untrusted sync | Detects tampering and conflicts. Detects rollback where trusted local state exists. (SYN-03, SYN-04) |
| PDS outage or deletion | Offline replica plus an independent encrypted backup. (SYN-01, REC-03) |
| Quantum-capable adversary harvesting ciphertext | Post-quantum key establishment protects vault confidentiality. (SEC-04) |

### 5.2 Explicit limits

Encryption does not solve the following. Implementations MUST NOT claim
otherwise:

- A compromised *unlocked* client can read everything it has decrypted.
- Authorized recipients can copy plaintext. Autofill-only access is not a
  cryptographic restriction.
- Revocation cannot retroactively remove plaintext, old ciphertext or old keys
  that a former member already holds. The underlying credentials have to be
  rotated.
- A malicious PDS can withhold data, deny service, or present different forks to
  different clients. A fresh device without trusted state cannot detect every
  rollback.
- Ciphertext captured before a key upgrade or rotation stays protected only by
  the old keys.
- Losing all required unlock material *and* all usable trusted devices can mean
  permanent data loss. There is no escrow and no administrator override.
  (SEC-05)
- ATProto authentication and repository signatures may not be post-quantum
  safe. Vault confidentiality and integrity are separate from the security of
  the underlying account.

### 5.3 Metadata leakage

The PDS can still observe record counts, sizes, timing, access patterns,
structural metadata (e.g. how many revisions and key envelopes exist) and the
DIDs involved. RFC 004 MUST document the exact leakage (PRV-01). Padding is
deferred (PRV-02).

Vaults MUST NOT be publicly discoverable. Nothing published in a public
repository may reveal that a vault exists, who belongs to it, or that an
account uses vaults (PRV-03).

## 6. Reference implementation

The reference implementation is a monorepo (npm workspaces, Mise tasks):
`apps/` holds user-facing clients and `packages/` holds shared libraries.

Packages are split along the adapter boundary of §3.1 (ARC-02):

- `packages/core` (`@atproto-vault/core`): the headless core. Pure protocol logic with no DOM,
  browser-extension or Node dependencies.
- `packages/crypto` (`@atproto-vault/crypto`): the crypto suites behind the
  core's `CryptoSuite` interface (RFC 002). The core has no crypto
  dependencies of its own; apps inject the suites they support. Each suite is
  identified by its suite ID, and the package becomes less experimental as
  suites are reviewed.
- `packages/atproto` (`@atproto-vault/atproto`): everything that talks
  ATProto, such as Spaces repositories and OAuth sign-in. It is the only
  package that depends on an ATProto library (currently atcute), and its
  public API uses only web-standard and `@atproto-vault/*` types, so swapping
  the library changes nothing outside it.
- `packages/lexicons` (`@atproto-vault/lexicons`): the Lexicon schemas (RFC 004) and the names they
  define. No ATProto library code.
- One adapter package per platform: `@atproto-vault/adapter-web` (IndexedDB,
  Web Crypto, WebAuthn) and `@atproto-vault/adapter-node`. Each implements the core's
  storage, network, crypto and authenticator interfaces.
- Apps depend on the core and on the adapters for their platform, and wire them
  together. Apps contain no protocol logic.

```mermaid
flowchart LR
  ext["apps/browser-extension"] --> core["packages/core"]
  cli["apps/cli"] --> core
  ext --> web["packages/adapter-web"]
  cli --> node["packages/adapter-node"]
  ext --> crypto["packages/crypto"]
  cli --> crypto
  crypto -. implements .-> core
  web -. implements .-> core
  node -. implements .-> core
  core --> lex["packages/lexicons"]
```

The `@atproto-vault` scope follows the placeholder project name and will be
renamed with it. The shape of the adapter interfaces, and where test vectors
and the conformance suite live, are still open (see §10).

The protocol MUST NOT depend on the reference implementation.

## 7. Security considerations

This entire RFC is security-relevant. Before any recommendation for real-world
use, an independent cryptographic and application security review is REQUIRED.
Prototypes MUST NOT handle real secrets. Test-only cryptography MUST be clearly
marked and MUST be impossible to enable in production builds. (SEC-08, SEC-09)

## 8. Privacy considerations

See §5.3. Vault membership is visible to the PDS(s) hosting the Space and
possibly to other members. Owner DIDs are public identifiers.

## 9. Alternatives considered

- **Monolithic encrypted database blob** (as in KeePass-style files). Rejected:
  coarse sync, whole-vault conflicts, poor partial sharing.
- **Event log / global event stream replay.** Rejected in favour of per-secret
  revisions: simpler pruning, independent secrets, no global ordering.
- **Deriving vault keys from ATProto keys.** Rejected: couples vault security to
  account and PDS security, and to signing keys that may not be post-quantum.
- **Proprietary sync backend.** Rejected: it defeats user ownership and
  portability.

## 10. Open questions

1. **Spaces semantics.** Partly answered by a local test against the reference
   PDS (0.6.0, 2026-12):
   - Spaces ship in the reference PDS from 0.6.0 as `com.atproto.space.*`,
     with space refs of the form `at:space/{did}/{spaceType}/{skey}`.
   - Records are private. Unauthenticated reads get 401, other accounts can't
     see them, and the public repo API doesn't return them.
   - Space writes have no compare-and-swap; `putRecord` overwrites silently
     (see RFC 005).
   - Records are capped at 1 MiB.
   - Only OAuth or full password sessions can use Spaces; app passwords can't.
     OAuth scopes can be limited to one space type and its collections.
   - `createRecord` in a Space refuses to overwrite an existing record
     (`RecordAlreadyExists`), so create-only writes are safe.
   - After an account's Space and key store are created, the public
     `describeRepo`, `sync.getRepo` and the DID document reveal neither
     (PRV-03; checked by the integration tests). The PDS adds its own
     `#atproto_kem` key to the DID document for Spaces, which is not ours.

   Still open: blobs, atomicity, quotas, retention, member-space access for
   shared vaults, and whether space import and export cover migration
   (REC-04).
2. **Group ownership.** Do Atmospheric Groups provide group-owned repositories
   and delegated, scoped writes that are sufficient for team vaults?
3. **Write authorization.** Which server capabilities can distinguish readers
   from editors, given that a shared symmetric key cannot?
4. **Cryptographic construction.** Which reviewed hybrid encryption format,
   KDF and key-wrapping construction to use, and which audited libraries
   (scope, browser compatibility)? See RFC 002.
5. **Hardware unlock portability.** WebAuthn PRF relying-party binding, support
   across browsers and extensions, and enrolment of backup keys. See RFC 003.
6. **Lexicon namespace.** Decided: `org.scrolls.vault.*`, from the domain
   `vault.scrolls.org`, which the project controls.
7. **Project name and branding.** `atproto-vault` is a placeholder.
8. **Implementation structure.** Partly decided: core, Lexicon and
   per-platform adapter packages under `@atproto-vault/*` (§6). Still open:
   the adapter interfaces, and where test vectors and the conformance suite live.

## 11. References

- ATProto Spaces: <https://atproto.com/specs/space>
- ATProto specifications: <https://atproto.com/specs/atp>
- Atmospheric Groups proposal: <https://tangled.org/opensocial.group/proposal>
- 1Password security design: <https://agilebits.github.io/security-design/deepKeys.html>
- FIPS 203 (ML-KEM): <https://csrc.nist.gov/pubs/fips/203/final>
- FIPS 204 (ML-DSA): <https://csrc.nist.gov/pubs/fips/204/final>
- RFC 9106 (Argon2): <https://www.rfc-editor.org/rfc/rfc9106.html>
- WebAuthn Level 3: <https://www.w3.org/TR/webauthn-3/>
- RFC 2119, RFC 8174 (requirement keywords)

These references have not yet been re-verified. See open question 1.
