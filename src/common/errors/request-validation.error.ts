export interface ValidationIssue {
  /** Dotted path of the invalid value, for example "languages.1". Empty for the whole body. */
  readonly path: string;
  readonly message: string;
}

/** Shape of a Standard Schema issue, as Zod reports it. */
interface StandardSchemaIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
}

export class RequestValidationError extends Error {
  constructor(readonly issues: readonly ValidationIssue[]) {
    super('The request is not valid.');
    this.name = 'RequestValidationError';
  }
}

/** Exception factory for StandardSchemaValidationPipe. */
export function toRequestValidationError(
  issues: readonly StandardSchemaIssue[],
): RequestValidationError {
  return new RequestValidationError(
    issues.map((issue) => ({
      path: (issue.path ?? [])
        .map((segment) => String(typeof segment === 'object' ? segment.key : segment))
        .join('.'),
      message: issue.message,
    })),
  );
}
