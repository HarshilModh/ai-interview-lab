/** An error with an HTTP status; its message is safe to show to the user. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    /** Extra fields added to the JSON error body. */
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
