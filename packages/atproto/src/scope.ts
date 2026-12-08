import {
  ACCOUNT_SPACE_TYPE,
  KEY_ENVELOPE_COLLECTION,
  KEY_STORE_COLLECTION,
  REVISION_COLLECTION,
  VAULT_SPACE_TYPE,
} from "@atproto-vault/lexicons";

/**
 * The OAuth scope the clients request: the account Space with its key store,
 * and the user's own vault Spaces with their envelopes and revisions. Never
 * public repository writes (RFC 008).
 */
export const OAUTH_SCOPE = [
  "atproto",
  `space:${ACCOUNT_SPACE_TYPE}?collection=${KEY_STORE_COLLECTION}&manage=create`,
  `space:${VAULT_SPACE_TYPE}?collection=${KEY_ENVELOPE_COLLECTION}&collection=${REVISION_COLLECTION}&manage=create`,
].join(" ");
