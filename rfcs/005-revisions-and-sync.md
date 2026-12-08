# RFC 005: Revisions, synchronization and conflict resolution

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 001       |

## Scope

Revision-based storage, heads computed by clients, branching on concurrent edits, explicit merges with multiple parents, compare-and-swap, offline queues, tombstones, retention and pruning, and rollback/fork detection.

## Decisions

- Revisions are immutable and are never overwritten. Each edit writes a new
  revision record under a key derived from its content, and the record lists
  its parent revisions. There is no mutable head record. A secret's heads are
  the revisions that no other revision names as a parent, and more than one
  head means a conflict for the user to resolve (SYN-03). This needs no
  compare-and-swap from the server.

- **Milestone 1 defers conflict handling.** It assumes one device edits at a
  time. Revisions still record their parents, so conflicts stay detectable
  later. Until then, if a secret has more than one head, the client shows the
  newest one and keeps the others in its history; it never deletes them.
  SYN-03 is not met until conflict handling lands.

- History retention follows one fixed, bounded rule defined by this RFC. It is not configurable (UX-01).
- Deleting a secret also deletes its retained history (ITM-04). There is no separate purge action.

## Open questions

- Spaces atomicity guarantees. As of reference PDS 0.6.0, space writes have
  no compare-and-swap: `putRecord` overwrites silently and ignores
  `swapRecord`. Immutable revisions avoid the need for it.
- How a client finds new revisions efficiently without fetching every record.
- How deleting a secret and its history (ITM-04) and pruning old revisions
  work when revisions are immutable, and how a client tells a pruned or
  deleted revision apart from one a server is withholding (SYN-04).
- What exactly the fixed retention rule is: a revision count, a time window, or both.
- How pruning interacts with parent references, signatures and rollback detection.
- What trusted state a client persists to detect rollback.
