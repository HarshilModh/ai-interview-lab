export class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

/** Invalid input. `fields` lists what is wrong with each field. */
export class ValidationError extends HttpError {
  constructor(public readonly fields: Record<string, string[]>) {
    super(400, 'the request is not valid');
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message: string) {
    super(401, message);
  }
}

export class ForbiddenError extends HttpError {
  constructor(message: string) {
    super(403, message);
  }
}

export class NotFoundError extends HttpError {
  constructor(message: string) {
    super(404, message);
  }
}

/** The request is well formed but the current state does not allow it. */
export class ConflictError extends HttpError {
  constructor(message: string) {
    super(409, message);
  }
}
