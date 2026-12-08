/** Raised when the PDS returns something this client can't use. */
export class PdsError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "PdsError";
  }
}

export type Did = `did:${string}:${string}`;

export const isDid = (did: string): did is Did => /^did:[a-z]+:[\w.%:-]+$/u.test(did);

/** The XRPC error name in a failed response body, if any. */
export const errorName = (data: unknown): string | undefined =>
  typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
    ? data.error
    : undefined;
