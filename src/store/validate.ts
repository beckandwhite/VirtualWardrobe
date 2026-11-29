// Input-validation boundary for the store layer (M9 security · #122).
//
// Free-text fields — item name, color, tags, and catalog specs — arrive from the
// UI and were previously written straight into SQLite with no length or character
// guard. Excessively long strings or embedded control characters can corrupt rows,
// break rendering, and (if sync is ever added in M3-4) become a real risk. These
// validators sanitise and length-limit at the boundary, before any DB write.
//
// Forward-compat with M8-3 / #115: once src/store/result.ts lands and exports
// `AppError` + `Result<T>`, swap the `throw new ValidationError(...)` calls below
// for `throw new AppError('VALIDATION', ...)` so validation failures flow through
// the typed Result<T> contract. M8-3 is not merged yet, so per AC2's fallback the
// validators throw a clear, typed error today.

/**
 * Thrown when a free-text field fails validation (empty after sanitisation).
 * Carries a stable `code` so callers can branch on validation failures; when
 * M8-3 / #115 lands this is replaced by `AppError` from `result.ts`.
 */
export class ValidationError extends Error {
  readonly code = 'VALIDATION' as const;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

// Control characters to strip: U+0000–U+001F EXCEPT tab (U+0009) and newline
// (U+000A), which are legitimate inside user text. Carriage return (\r, U+000D)
// and every other C0 control are removed.
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F]/g;

// Per-field maximum lengths (AC1).
const NAME_MAX = 100;
const COLOR_MAX = 50;
const TAG_MAX = 50;
const SPECS_MAX = 500;

// Strip control chars first, then trim — so whitespace that hugged a removed
// control char (e.g. "\u0000 hi ") is not left behind as leading/trailing space.
function clean(v: string): string {
  return v.replace(CONTROL_CHARS, '').trim();
}

// Truncate to `max` (a no-op when already short). AC3 accepts "truncated/rejected";
// truncation is the least-destructive choice for a local-only field.
function cap(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) : s;
}

// Required free text: clean + trim, throw if empty after cleaning, then cap.
function requireText(v: string, max: number, field: string): string {
  const cleaned = clean(v);
  if (cleaned.length === 0) {
    throw new ValidationError(`"${field}" must not be empty after sanitisation`);
  }
  return cap(cleaned, max);
}

/** Item name — trim, strip control chars, max 100 chars, non-empty. */
export function validateItemName(v: string): string {
  return requireText(v, NAME_MAX, 'item name');
}

/** Item color — same rules as a name, max 50 chars, non-empty. */
export function validateColor(v: string): string {
  return requireText(v, COLOR_MAX, 'color');
}

/**
 * Single tag — same rules, max 50 chars. Commas are intentionally preserved:
 * the comma-delimited row serialisation (pre-M8-2) and the future JSON column
 * (M8-2 / #114) both require a tag to survive a comma intact.
 */
export function validateTag(v: string): string {
  return requireText(v, TAG_MAX, 'tag');
}

/** Validate every tag in a list, preserving order. */
export function validateTags(tags: string[]): string[] {
  return tags.map(validateTag);
}

/**
 * Optional free text (catalog specs). Cleans + trims and caps at 500 chars;
 * `null` / `undefined` / empty-after-clean all yield `null` — the field is
 * optional, so an empty value is a valid "no specs" rather than an error.
 */
export function validateSpecs(v: string | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  const cleaned = clean(v);
  if (cleaned.length === 0) return null;
  return cap(cleaned, SPECS_MAX);
}
