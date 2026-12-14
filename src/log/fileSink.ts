// #98 · Native (iOS/Android) file sink: persists log entries as JSON lines in the
// app's document directory. See `fileSink.web.ts` for the web stub.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { addLogSink } from './logger';
import { LogFileStore, type LogFileBackend } from './fileStore';
import type { LogEntry } from './logger';

const DIR = 'logs';
const CURRENT = 'app.log.jsonl';
const PREVIOUS = 'app.prev.log.jsonl';

function files(): { dir: Directory; current: File; previous: File } {
  const dir = new Directory(Paths.document, DIR);
  return {
    dir,
    current: new File(dir, CURRENT),
    previous: new File(dir, PREVIOUS),
  };
}

const backend: LogFileBackend = {
  async append(text) {
    const { dir, current } = files();
    if (!dir.exists) dir.create({ idempotent: true });
    if (!current.exists) current.create();
    const handle = current.open(FileMode.ReadWrite);
    try {
      handle.offset = handle.size ?? 0;
      await handle.writeBytes(new TextEncoder().encode(text));
    } finally {
      handle.close();
    }
  },
  async currentSize() {
    const { current } = files();
    return current.exists ? (current.size ?? 0) : 0;
  },
  async rotate() {
    const { current, previous } = files();
    if (previous.exists) previous.delete();
    if (current.exists) await current.move(previous);
  },
  async readAll() {
    const { current, previous } = files();
    const prev = previous.exists ? await previous.text() : '';
    const cur = current.exists ? await current.text() : '';
    return [prev, cur];
  },
  async clear() {
    const { current, previous } = files();
    if (previous.exists) previous.delete();
    if (current.exists) current.delete();
  },
};

const store = new LogFileStore(backend);

let installed: (() => void) | null = null;

/** Start persisting log entries to disk. Idempotent. */
export function initFileLogging(): void {
  if (installed) return;
  installed = addLogSink((entry: LogEntry) => store.write(entry));
}

/** Persisted entries, oldest → newest. */
export function readLogs(): Promise<LogEntry[]> {
  return store.read();
}

/** Delete all persisted log files. */
export function clearLogs(): Promise<void> {
  return store.clear();
}
