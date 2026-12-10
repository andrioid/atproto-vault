/**
 * What the vault UI needs from a vault, wherever it runs: the extension
 * (messages to the key holder) or the site's demo (in-page, simulated PDS).
 */

import type { Login, LoginEntry, LoginParent } from "@atproto-vault/core";

export type { Login, LoginEntry, LoginParent } from "@atproto-vault/core";

/** What the UI shows. */
export interface VaultStatus {
  readonly did: string | undefined;
  readonly signedIn: boolean;
  /** Whether this device has the account's key store (cached locally). */
  readonly hasAccount: boolean;
  /** Whether the secret key is stored on this device (RFC 003). */
  readonly hasSecretKey: boolean;
  readonly unlocked: boolean;
  /** Sync with the PDS; present while unlocked (RFC 005). */
  readonly sync?: SyncStatus | undefined;
}

export interface SyncStatus {
  /** Whether the last attempt to reach the PDS succeeded. */
  readonly online: boolean;
  /** Saved changes not yet uploaded. */
  readonly unsynced: number;
  /** A problem with the server's data, to show the user (SYN-04). */
  readonly warning?: string | undefined;
}

/** How a saved login matches the current page (RFC 008, BEX-01). */
export type MatchKind = "exact" | "site";

/** A login offered for the current page. Carries no password. */
export interface Suggestion {
  readonly secret: string;
  readonly title: string;
  readonly username: string;
  readonly match: MatchKind;
}

export interface VaultClient {
  readonly status: () => Promise<VaultStatus>;
  readonly signIn: (identifier: string) => Promise<VaultStatus>;
  /** Creates the account; resolves to the secret key, formatted for display. */
  readonly createAccount: (password: string) => Promise<string>;
  /** `secretKey` is undefined when the device already stores it. */
  readonly unlock: (password: string, secretKey: string | undefined) => Promise<VaultStatus>;
  readonly lock: () => Promise<void>;
  /** The personal vault's logins. Needs the PDS (offline use comes later). */
  readonly listLogins: () => Promise<readonly LoginEntry[]>;
  /** Adds a login, or edits one when `parent` names it (ITM-01). */
  readonly saveLogin: (login: Login, parent: LoginParent | undefined) => Promise<LoginEntry>;
  /** Deletes a login and its history (ITM-04). */
  readonly deleteLogin: (parent: LoginParent) => Promise<void>;
  /**
   * Logins for the page in the current tab, exact matches first. Absent where
   * there is no page to fill, such as the site's demo.
   */
  readonly suggestions?: () => Promise<readonly Suggestion[]>;
  /** Fills a suggested login into the current page (BEX-01). */
  readonly fill?: (secret: string) => Promise<void>;
}
