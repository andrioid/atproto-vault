import { ACCOUNT_SPACE_TYPE, KEY_STORE_COLLECTION } from "@atproto-vault/lexicons";

/**
 * The OAuth scope the clients request: the account Space and its key store
 * only, never public repository writes (RFC 008).
 */
export const OAUTH_SCOPE = `atproto space:${ACCOUNT_SPACE_TYPE}?collection=${KEY_STORE_COLLECTION}&manage=create`;
