// An expected refusal from a service, with a code the caller can act on.
// Services never throw HTTP errors (SVC-05); the error filter turns these
// into answers. Codes are written with dashes, like Wishora's.

export type NotifyErrorKind = 'invalid' | 'forbidden' | 'not-found';

export interface ErrorDetail {
  path: string;
  message: string;
}

export class NotifyError extends Error {
  constructor(
    readonly kind: NotifyErrorKind,
    readonly code: string,
    message: string,
    readonly errors: readonly ErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'NotifyError';
  }
}
