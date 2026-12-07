# RFC 005: Revisions, synchronization and conflict resolution

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 001       |

## Scope

Revision-based storage, mutable heads, branching on concurrent edits, explicit merges with multiple parents, compare-and-swap, offline queues, tombstones, retention and pruning, and rollback/fork detection.

## Decisions

- History retention follows one fixed, bounded rule defined by this RFC. It is not configurable (UX-01).
- Deleting a secret also deletes its retained history (ITM-04). There is no separate purge action.

## Open questions

- Spaces CAS and atomicity guarantees. As of reference PDS 0.6.0, space
  writes have no compare-and-swap: `putRecord` overwrites silently and ignores
  `swapRecord`. Sync can't rely on server-side CAS. One option is immutable
  revision records under content-derived keys, with clients detecting head
  conflicts themselves.
- What exactly the fixed retention rule is: a revision count, a time window, or both.
- How pruning interacts with parent references, signatures and rollback detection.
- What trusted state a client persists to detect rollback.
