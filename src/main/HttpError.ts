export class HTTPError extends Error {
  status: number;
  retryAfter?: string;

  constructor(message: string, status: number, retryAfter?: string) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** CCD refused an event because the service's callback rejected it, giving these reasons. */
export class CallbackRejectedError extends HTTPError {
  readonly reasons: string[];
  /** For a DRAFT_CHANGED refusal of a claim draft save: the claim as it is stored now, when it was fetched. */
  storedClaim?: object;

  constructor(reasons: string[], status: number) {
    super(`CCD callback rejected request: ${reasons.join('; ')}`, status);
    this.reasons = reasons;
  }
}
