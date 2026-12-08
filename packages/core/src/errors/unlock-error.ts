/**
 * Wrong unlock material, or a key store that fails authentication. The two
 * are deliberately indistinguishable.
 */
export class UnlockError extends Error {
  public constructor() {
    super("Unlock failed");
    this.name = "UnlockError";
  }
}
