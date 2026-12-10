/**
 * Which revision of each secret is current, and which revisions a deletion
 * has made history to remove (RFC 005, ITM-04).
 *
 * A secret's heads are its revisions that no other revision names as a
 * parent. Milestone 1 defers conflicts: the newest head wins, whether it is
 * an edit or a deletion. When the winner is a deletion, every other revision
 * of that secret is history to remove; the deletion itself stays, so other
 * devices learn of it and a server that drops the history can be told apart
 * from one that withholds data (SYN-04).
 */
import type { RevisionEntry, StoredRevision } from "./vault.ts";

const isNewer = (a: RevisionEntry, b: RevisionEntry): boolean =>
  a.updatedAt === b.updatedAt ? a.revision > b.revision : a.updatedAt > b.updatedAt;

/** Each secret's newest head, which may be a deletion. */
export const currentHeads = (
  revisions: readonly StoredRevision[],
  entries: readonly RevisionEntry[],
): RevisionEntry[] => {
  const replaced = new Set(revisions.flatMap((revision) => revision.parents));
  const current = new Map<string, RevisionEntry>();
  for (const entry of entries) {
    const shown = current.get(entry.secret);
    if (!replaced.has(entry.revision) && (shown === undefined || isNewer(entry, shown))) {
      current.set(entry.secret, entry);
    }
  }
  return [...current.values()];
};

/**
 * IDs of revisions that belong to deleted secrets, other than the deletion
 * that is now current. These are removed from the PDS and every device.
 */
export const deletedHistory = (
  revisions: readonly StoredRevision[],
  entries: readonly RevisionEntry[],
): Set<string> => {
  const deletions = new Map(
    currentHeads(revisions, entries)
      .filter((head) => head.login === undefined)
      .map((head) => [head.secret, head.revision]),
  );
  return new Set(
    entries
      .filter((entry) => {
        const deletion = deletions.get(entry.secret);
        return deletion !== undefined && deletion !== entry.revision;
      })
      .map((entry) => entry.revision),
  );
};
