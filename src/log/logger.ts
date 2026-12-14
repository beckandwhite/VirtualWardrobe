// #98 · Shared structured logger.
//
// Every previously-swallowed failure (`console.warn` / `console.error` at a catch
// site) goes through `log.*` instead. An entry is echoed to `console` (dev
// ergonomics, unchanged behaviour) and fanned out to registered sinks — the native
// file sink persists them as JSON lines so a later feedback-loop agent can read
// them back. This module is deliberately platform-free (no react-native /
// expo-file-system import) so it loads in the node test project.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface SerializedError {
  name: string;
  message: string;
  code?: string;
  stack?: string;
}

export interface LogEntry {
  /** ISO-8601 timestamp. */
  ts: string;
  level: LogLevel;
  /** Short origin tag, e.g. `'discardImage'` or `'studio'`. */
  scope: string;
  message: string;
  error?: SerializedError;
  ctx?: Record<string, unknown>;
}

export type LogSink = (entry: LogEntry) => void;

const sinks = new Set<LogSink>();

/** Register a sink; returns an unsubscribe function. */
export function addLogSink(sink: LogSink): () => void {
  sinks.add(sink);
  return () => {
    sinks.delete(sink);
  };
}

/** Test helper: drop every registered sink. */
export function resetLogSinks(): void {
  sinks.clear();
}

/** Coerce any thrown value (Error, AppError, string, object…) to a JSON-safe shape. */
export function serializeError(e: unknown): SerializedError {
  if (e instanceof Error) {
    const out: SerializedError = { name: e.name, message: e.message };
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') out.code = code;
    if (e.stack) out.stack = e.stack;
    return out;
  }
  if (e !== null && typeof e === 'object') {
    const o = e as { name?: unknown; message?: unknown; code?: unknown };
    return {
      name: typeof o.name === 'string' ? o.name : 'Object',
      message: typeof o.message === 'string' ? o.message : safeString(e),
      ...(typeof o.code === 'string' ? { code: o.code } : {}),
    };
  }
  return { name: typeof e, message: String(e) };
}

function safeString(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

/** One entry → one line of JSON (never contains a raw newline). */
export function formatEntry(entry: LogEntry): string {
  try {
    return JSON.stringify(entry);
  } catch {
    // Unserialisable ctx (cycles, BigInt): keep the entry, drop the context.
    const { ctx: _ctx, ...rest } = entry;
    return JSON.stringify({ ...rest, ctx: { unserializable: true } });
  }
}

function emit(
  level: LogLevel,
  scope: string,
  message: string,
  error?: unknown,
  ctx?: Record<string, unknown>,
): void {
  const entry: LogEntry = { ts: new Date().toISOString(), level, scope, message };
  if (error !== undefined) entry.error = serializeError(error);
  if (ctx !== undefined) entry.ctx = ctx;

  const line = `[${scope}] ${message}`;
  const fn = level === 'debug' ? console.debug : console[level];
  if (error !== undefined) fn(line, error);
  else fn(line);

  for (const sink of sinks) {
    try {
      sink(entry);
    } catch (sinkError) {
      // A broken sink must never throw into the caller (or recurse into the logger).
      console.warn('[log] sink failed', sinkError);
    }
  }
}

export const log = {
  debug: (scope: string, message: string, ctx?: Record<string, unknown>) =>
    emit('debug', scope, message, undefined, ctx),
  info: (scope: string, message: string, ctx?: Record<string, unknown>) =>
    emit('info', scope, message, undefined, ctx),
  /** `error` is the caught value (optional); `ctx` is extra structured detail. */
  warn: (scope: string, message: string, error?: unknown, ctx?: Record<string, unknown>) =>
    emit('warn', scope, message, error, ctx),
  error: (scope: string, message: string, error?: unknown, ctx?: Record<string, unknown>) =>
    emit('error', scope, message, error, ctx),
};
