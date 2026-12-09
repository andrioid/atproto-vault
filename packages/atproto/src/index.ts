/**
 * Everything that talks ATProto (RFC 001 §6). This is the only package that
 * depends on an ATProto library (currently atcute), and its public API uses
 * only web-standard and `@atproto-vault/*` types, so swapping the library
 * changes nothing outside this package.
 */
export type { PdsSession } from "./session.ts";
export { PdsError, spacesKeyStoreRepository } from "./key-store.ts";
export { clientMetadata } from "./client-metadata.ts";
export type { ClientMetadataOptions } from "./client-metadata.ts";
export { createOAuth } from "./oauth.ts";
export { spacesVaultRepository } from "./vault-repository.ts";
export { OAUTH_SCOPE } from "./scope.ts";
export type { HandleResolution, OAuth, OAuthConfig, SessionStorage } from "./oauth.ts";
