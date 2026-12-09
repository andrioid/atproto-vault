/** Raised when a create-only write targets a record that already exists. */
export class RecordExistsError extends Error {
  public constructor(what: string) {
    super(`${what} already exists`);
    this.name = "RecordExistsError";
  }
}
