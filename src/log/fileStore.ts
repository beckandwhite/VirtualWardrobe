// #98 · Rotating JSONL file store, independent of expo-file-system so it can be
// unit-tested in node. `fileSink.ts` wires it to the real filesystem.
//
// Two files are kept: `current` (being appended) and `previous` (the last rotated
// generation). When `current` would exceed `maxBytes` it replaces `previous`, so
// total on-device footprint is bounded by ~2 × maxBytes.

import { formatEntry, type LogEntry } from './logger';

export interface LogFileBackend {
  /** Append UTF-8 text to the current file, creating it if needed. */
  append(text: string): Promise<void>;
  /** Byte size of the current file (0 when absent). */
  currentSize(): Promise<number>;
  /** Replace `previous` with `current`, leaving `current` empty/absent. */
  rotate(): Promise<void>;
  /** Contents of [previous, current]; missing files yield ''. */
  readAll(): Promise<[string, string]>;
  /** Delete both files. */
  clear(): Promise<void>;
}

export const DEFAULT_MAX_BYTES = 256 * 1024;
const FLUSH_DELAY_MS = 250;

const byteLength = (s: string): number => {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
};

export class LogFileStore {
  private buffer: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private size: number | null = null;

  constructor(
    private readonly backend: LogFileBackend,
    private readonly maxBytes: number = DEFAULT_MAX_BYTES,
  ) {}

  /** Queue an entry. Errors flush promptly; the rest are batched. */
  write(entry: LogEntry): void {
    this.buffer.push(formatEntry(entry) + '\n');
    if (entry.level === 'error') {
      void this.flush();
    } else if (!this.timer) {
      this.timer = setTimeout(() => void this.flush(), FLUSH_DELAY_MS);
    }
  }

  /** Persist everything queued so far. Resolves once written; never rejects. */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.chain = this.chain.then(() => this.drain()).catch((e) => {
      console.warn('[log] file write failed', e);
    });
    return this.chain;
  }

  private async drain(): Promise<void> {
    const lines = this.buffer;
    if (lines.length === 0) return;
    this.buffer = [];
    const text = lines.join('');
    const incoming = byteLength(text);
    if (this.size === null) this.size = await this.backend.currentSize();
    if (this.size > 0 && this.size + incoming > this.maxBytes) {
      await this.backend.rotate();
      this.size = 0;
    }
    await this.backend.append(text);
    this.size += incoming;
  }

  /** All persisted entries, oldest → newest. Malformed lines are skipped. */
  async read(): Promise<LogEntry[]> {
    await this.flush();
    const [previous, current] = await this.backend.readAll();
    const out: LogEntry[] = [];
    for (const line of (previous + current).split('\n')) {
      if (!line) continue;
      try {
        out.push(JSON.parse(line) as LogEntry);
      } catch {
        // partial / corrupt line (e.g. app killed mid-write) — ignore
      }
    }
    return out;
  }

  async clear(): Promise<void> {
    await this.flush();
    await this.backend.clear();
    this.size = 0;
  }
}
