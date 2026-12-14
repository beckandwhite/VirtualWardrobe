import { LogFileStore, type LogFileBackend } from '../../src/log/fileStore';
import type { LogEntry } from '../../src/log/logger';

class MemBackend implements LogFileBackend {
  current = '';
  previous = '';
  rotations = 0;
  failAppend = false;
  async append(text: string) {
    if (this.failAppend) throw new Error('disk full');
    this.current += text;
  }
  async currentSize() {
    return Buffer.byteLength(this.current);
  }
  async rotate() {
    this.rotations++;
    this.previous = this.current;
    this.current = '';
  }
  async readAll(): Promise<[string, string]> {
    return [this.previous, this.current];
  }
  async clear() {
    this.current = '';
    this.previous = '';
  }
}

const entry = (message: string, level: LogEntry['level'] = 'warn'): LogEntry => ({
  ts: '2026-01-01T00:00:00.000Z',
  level,
  scope: 't',
  message,
});

describe('LogFileStore', () => {
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('persists entries as JSON lines, oldest first', async () => {
    const b = new MemBackend();
    const s = new LogFileStore(b);
    s.write(entry('one'));
    s.write(entry('two'));
    await s.flush();
    const lines = b.current.trim().split('\n');
    expect(lines).toHaveLength(2);
    expect((await s.read()).map((e) => e.message)).toEqual(['one', 'two']);
  });

  it('flushes errors immediately and batches the rest on a timer', async () => {
    jest.useFakeTimers();
    try {
      const b = new MemBackend();
      const s = new LogFileStore(b);
      s.write(entry('w'));
      expect(b.current).toBe('');
      jest.advanceTimersByTime(300);
      await Promise.resolve();
      await Promise.resolve();
      await s.flush();
      expect(b.current).toContain('"w"');
      s.write(entry('e', 'error'));
      await s.flush();
      expect(b.current).toContain('"e"');
    } finally {
      jest.useRealTimers();
    }
  });

  it('rotates when the size cap would be exceeded and keeps order across files', async () => {
    const b = new MemBackend();
    const s = new LogFileStore(b, 300);
    for (let i = 0; i < 12; i++) {
      s.write(entry(`message-${i}`));
      await s.flush();
    }
    expect(b.rotations).toBeGreaterThan(0);
    expect(Buffer.byteLength(b.current)).toBeLessThanOrEqual(300);
    const msgs = (await s.read()).map((e) => e.message);
    expect(msgs[msgs.length - 1]).toBe('message-11');
    const nums = msgs.map((m) => Number(m.split('-')[1]));
    expect([...nums].sort((a, c) => a - c)).toEqual(nums); // chronological
  });

  it('skips malformed lines on read', async () => {
    const b = new MemBackend();
    b.current = '{"ts":"t","level":"info","scope":"s","message":"ok"}\n{"partial\n';
    const s = new LogFileStore(b);
    expect((await s.read()).map((e) => e.message)).toEqual(['ok']);
  });

  it('never rejects when the backend fails', async () => {
    const b = new MemBackend();
    b.failAppend = true;
    const s = new LogFileStore(b);
    s.write(entry('lost'));
    await expect(s.flush()).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalled();
    b.failAppend = false;
    s.write(entry('after'));
    await s.flush();
    expect((await s.read()).map((e) => e.message)).toEqual(['after']);
  });

  it('clear empties both generations', async () => {
    const b = new MemBackend();
    const s = new LogFileStore(b, 100);
    for (let i = 0; i < 5; i++) {
      s.write(entry(`m${i}`));
      await s.flush();
    }
    await s.clear();
    expect(await s.read()).toEqual([]);
  });
});
