/** A stored object names a crypto suite this client doesn't support. */
export class UnsupportedSuiteError extends Error {
  public constructor(suite: string) {
    super(`Unsupported crypto suite: ${suite}`);
    this.name = "UnsupportedSuiteError";
  }
}
