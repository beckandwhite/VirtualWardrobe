// M8 / #115 · Typed error contract for the store (repository) layer.
//
// The repository was the app's only boundary that *threw* on failure — a SQLite
// error, a row that vanished after an insert, or a store-init crash (the gap
// behind #66: store-init / catalog-ingest failures went unhandled). Screens
// caught it inconsistently, so some failures slipped past as unhandled
// rejections. This module defines the typed `Result<T>` that every public
// `Repo` method now returns *instead of throwing*, plus the `AppError` it
// carries: a stable `code` to branch on and a human-readable `message` to
// surface. Callers can no longer crash on a failed store call; they read `.ok`.

/**
 * A structured error that crosses the store boundary.
 *
 * `code` is a stable, machine-readable identifier a caller can branch on
 * (e.g. `'INSERT_ITEM'`, or `'VALIDATION'` forwarded from a
 * `ValidationError`). `message` is the human-readable detail. It extends
 * `Error` so a failed `Result` can still be re-thrown (a helper that keeps a
 * throwing contract) or logged with a stack trace.
 */
export class AppError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

/**
 * The outcome of a repository call. Either a value (`ok: true`) or a typed
 * `AppError` (`ok: false`) — never a thrown exception.
 */
export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: AppError };

/** Build a success `Result`. */
export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

/** Build a failure `Result` from an `AppError`. */
export function fail<T>(error: AppError): Result<T> {
  return { ok: false, error };
}

/**
 * Coerce a caught `unknown` into an `AppError`.
 *
 * Preserves a `.code` the thrown value already carries — e.g. a
 * `ValidationError` (M9 · #122) carries `'VALIDATION'` — and otherwise falls
 * back to `fallbackCode`. A plain `Error` (or any non-object) becomes an
 * `AppError` with `fallbackCode` and its original message preserved.
 */
export function toAppError(e: unknown, fallbackCode: string): AppError {
  if (e instanceof AppError) return e;
  const code =
    e !== null &&
    typeof e === 'object' &&
    'code' in e &&
    typeof (e as { code: unknown }).code === 'string'
      ? (e as { code: string }).code
      : fallbackCode;
  const message = e instanceof Error ? e.message : String(e);
  return new AppError(code, message);
}
