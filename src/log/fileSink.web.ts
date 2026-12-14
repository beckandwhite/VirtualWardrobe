// #98 · Web stub: no on-device file store in the browser build — entries are
// echoed to the devtools console only. Same API as `fileSink.ts`.
import type { LogEntry } from './logger';

export function initFileLogging(): void {}

export async function readLogs(): Promise<LogEntry[]> {
  return [];
}

export async function clearLogs(): Promise<void> {}
