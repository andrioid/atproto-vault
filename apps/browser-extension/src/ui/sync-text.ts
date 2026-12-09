/** What the UI says about sync with the PDS (RFC 005, SYN-04). */
import type { IntegrityError, SyncReport } from "@atproto-vault/core";
import type { VaultStatus } from "./vault-client.ts";

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;

/** One line on sync with the PDS (RFC 005). */
export const syncText = (status: VaultStatus): string => {
  const unsynced = status.sync?.unsynced ?? 0;
  if (status.sync?.online === true) {
    return unsynced === 0
      ? "Synced with your PDS."
      : `Uploading ${plural(unsynced, "change")} to your PDS.`;
  }
  return unsynced === 0
    ? "Offline: showing this device's copy."
    : `Offline: ${plural(unsynced, "change")} waiting to upload.`;
};

/** What to tell the user about a server that dropped or changed data. */
export const syncWarning = (report: SyncReport): string | undefined => {
  const parts = [
    report.missing > 0
      ? `Your PDS was missing ${plural(report.missing, "saved change")}; this device uploaded ${report.missing === 1 ? "it" : "them"} again.`
      : undefined,
    report.altered > 0
      ? `Your PDS returned ${plural(report.altered, "changed revision")}; this device kept its own ${report.altered === 1 ? "copy" : "copies"}.`
      : undefined,
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(" ");
};

/** What to tell the user when the server's data fails verification (SEC-03). */
export const integrityWarning = (error: Readonly<IntegrityError>): string =>
  `Sync stopped: ${error.message}. This device kept its own copies.`;
