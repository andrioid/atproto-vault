/** The user's PDS already holds an account key store. */
export class AccountExistsError extends Error {
  public constructor() {
    super("An account key store already exists");
    this.name = "AccountExistsError";
  }
}
