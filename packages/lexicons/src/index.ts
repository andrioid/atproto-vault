/**
 * Names from the `org.scrolls.vault.*` Lexicons (RFC 004). The schemas live in
 * `../lexicons/`. This package holds no ATProto library code; generated
 * types and network code live in `@atproto-vault/atproto`.
 *
 * EXPERIMENTAL: every name and shape here may change before a release.
 */

/** NSID prefix of every Lexicon this project defines. */
export const LEXICON_NAMESPACE = "org.scrolls.vault";

/** Space type of the account's own private Space (RFC 002). */
export const ACCOUNT_SPACE_TYPE = "org.scrolls.vault.account";

/** Space key of the account Space: one per account. */
export const ACCOUNT_SPACE_KEY = "self";

/** Record collection of the account key store. */
export const KEY_STORE_COLLECTION = "org.scrolls.vault.keyStore";

/** Record key of the account key store. */
export const KEY_STORE_RKEY = "self";
