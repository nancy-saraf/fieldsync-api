/**
 * Represents an expected application error with an HTTP status and safe details.
 */
export class AppError extends Error {
  /** HTTP status code used by the error middleware. */
  readonly statusCode: number;

  /** Optional non-sensitive details safe to include in the response. */
  readonly details?: unknown;

  /**
   * Creates a domain error that can be translated into a standard API response.
   *
   * @param message - Safe message to return to the client.
   * @param statusCode - HTTP status code associated with the error.
   * @param details - Optional safe details for the client.
   */
  constructor(message: string, statusCode = 500, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.details = details;
  }
}
