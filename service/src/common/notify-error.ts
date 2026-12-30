// An expected refusal from a service, with a code the caller can act on.
// Services never throw HTTP errors (SVC-05); the error filter turns these
// into answers. Codes are written with dashes, like Wishora's.

// wrong-value: a field holds what is never allowed, whatever is saved.
// not-yet: the same request will work a little later.
export type NotifyErrorKind = 'wrong-value' | 'invalid' | 'forbidden' | 'not-found' | 'not-yet';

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
