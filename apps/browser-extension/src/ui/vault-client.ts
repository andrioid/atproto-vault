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
}
