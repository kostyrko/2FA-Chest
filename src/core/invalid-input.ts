/** The value cannot be used as it is. It is never replaced by a guess. */
export class InvalidInputError extends Error {
  override name = "InvalidInputError";
}
