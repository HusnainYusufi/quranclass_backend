export interface ValidationIssue {
  /** Dotted path of the invalid value, for example "languages.1". Empty for the whole body. */
  readonly path: string;
  readonly message: string;
}

/** Shape of a Standard Schema issue, as Zod reports it. */
interface StandardSchemaIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
  /** Zod only: `unrecognized_keys` issues name the extra keys here, not in `path`. */
  readonly code?: string;
  readonly keys?: readonly string[];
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
    issues.flatMap((issue) => {
      const path = (issue.path ?? []).map((segment) =>
        String(typeof segment === 'object' ? segment.key : segment),
      );
      // One entry per unknown key, so clients can point at the field itself.
      if (issue.code === 'unrecognized_keys' && issue.keys?.length) {
        return issue.keys.map((key) => ({
          path: [...path, key].join('.'),
          message: issue.message,
        }));
      }
      return [{ path: path.join('.'), message: issue.message }];
    }),
  );
}
