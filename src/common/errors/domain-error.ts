export type DomainErrorKind =
  | 'invalid_input'
  | 'not_found'
  | 'conflict'
  | 'forbidden'
  | 'invalid_state'
  | 'gone'
  | 'too_many_requests'
  | 'unavailable';

/**
 * A business rule failure. Domain and application code throw these and know
 * nothing about HTTP; the exception filter maps `kind` to a status code.
 */
export class DomainError extends Error {
  constructor(
    readonly kind: DomainErrorKind,
    /** Stable, machine-readable, kebab-case, for example "teacher-not-found". */
    readonly code: string,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** The request is well-formed but breaks a business rule, for example a wrong OTP. */
export class InvalidInputError extends DomainError {
  constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>) {
    super('invalid_input', code, message, details);
  }
}

export class NotFoundError extends DomainError {
  constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>) {
    super('not_found', code, message, details);
  }
}

export class ConflictError extends DomainError {
  constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>) {
    super('conflict', code, message, details);
  }
}

export class ForbiddenError extends DomainError {
  constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>) {
    super('forbidden', code, message, details);
  }
}

/** The entity exists but is in a state that does not allow the action. */
export class InvalidStateError extends DomainError {
  constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>) {
    super('invalid_state', code, message, details);
  }
}

/** The thing existed but is no longer usable, for example an expired code. */
export class GoneError extends DomainError {
  constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>) {
    super('gone', code, message, details);
  }
}

/** The caller must wait before trying again. */
export class TooManyRequestsError extends DomainError {
  constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>) {
    super('too_many_requests', code, message, details);
  }
}

/** A service we depend on (Keycloak, LiveKit, storage) failed or timed out. */
export class UnavailableError extends DomainError {
  constructor(code: string, message: string, details?: Readonly<Record<string, unknown>>) {
    super('unavailable', code, message, details);
  }
}
