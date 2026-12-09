import { OAUTH_SCOPE } from "./scope.ts";

export interface ClientMetadataOptions {
  /** Where the document is served; also the OAuth client ID. */
  readonly clientId: string;
  readonly clientName: string;
  readonly clientUri: string;
  readonly redirectUris: readonly string[];
}

/**
 * The OAuth client metadata document for a public client such as the browser
 * extension (RFC 008). Development and production both generate it here, so
 * the scope stays in one place.
 */
export const clientMetadata = (options: ClientMetadataOptions): Record<string, unknown> => ({
  client_id: options.clientId,
  client_name: options.clientName,
  client_uri: options.clientUri,
  redirect_uris: options.redirectUris,
  scope: OAUTH_SCOPE,
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
  application_type: "web",
  dpop_bound_access_tokens: true,
});
