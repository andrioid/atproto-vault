/**
 * Vault data that fails verification: a bad signature, ciphertext that fails
 * authentication, or a record whose name doesn't match its content. The
 * server, or someone with access to it, changed or forged it (SEC-03).
 */
export class IntegrityError extends Error {
  public constructor(what: string) {
    super(`Vault data failed verification: ${what}`);
    this.name = "IntegrityError";
  }
}
