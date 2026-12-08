/**
 * An authenticated connection to the user's PDS. It deliberately uses only
 * web-standard types, so no ATProto library type leaks out of this package.
 */
export interface PdsSession {
  /** The account's DID. */
  readonly did: string;
  /**
   * Sends an authenticated request. `pathname` is relative to the PDS, for
   * example `/xrpc/com.atproto.space.getRecord?...`.
   */
  readonly handle: (pathname: string, init: RequestInit) => Promise<Response>;
}
