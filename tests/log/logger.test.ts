import {
  addLogSink,
  formatEntry,
  log,
  resetLogSinks,
  serializeError,
  type LogEntry,
} from '../../src/log/logger';

describe('serializeError', () => {
  it('captures name, message, code and stack of an Error', () => {
    const e = Object.assign(new Error('boom'), { code: 'E_BOOM' });
    const s = serializeError(e);
    expect(s).toMatchObject({ name: 'Error', message: 'boom', code: 'E_BOOM' });
    expect(typeof s.stack).toBe('string');
  });

  it('handles non-Error values', () => {
    expect(serializeError('oops')).toEqual({ name: 'string', message: 'oops' });
    expect(serializeError(42)).toEqual({ name: 'number', message: '42' });
    expect(serializeError({ message: 'm', code: 'C' })).toEqual({
      name: 'Object',
      message: 'm',
      code: 'C',
    });
    expect(serializeError({ a: 1 })).toEqual({ name: 'Object', message: '{"a":1}' });
  });
});

describe('formatEntry', () => {
  const base: LogEntry = { ts: '2026-01-01T00:00:00.000Z', level: 'info', scope: 's', message: 'm' };

  it('produces single-line JSON even when text contains newlines', () => {
    const line = formatEntry({ ...base, message: 'a\nb' });
    expect(line).not.toContain('\n');
    expect(JSON.parse(line).message).toBe('a\nb');
  });

  it('drops an unserialisable ctx instead of throwing', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const parsed = JSON.parse(formatEntry({ ...base, ctx: cyclic }));
    expect(parsed.ctx).toEqual({ unserializable: true });
    expect(parsed.message).toBe('m');
  });
});

describe('log', () => {
  let entries: LogEntry[];
  beforeEach(() => {
    entries = [];
    resetLogSinks();
    addLogSink((e) => entries.push(e));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'info').mockImplementation(() => undefined);
    jest.spyOn(console, 'debug').mockImplementation(() => undefined);
  });
  afterEach(() => {
    resetLogSinks();
    jest.restoreAllMocks();
  });

  it('echoes to console as "[scope] message" with the raw error', () => {
    const err = new Error('x');
    log.error('scope', 'it broke', err);
    expect(console.error).toHaveBeenCalledWith('[scope] it broke', err);
    log.warn('scope', 'careful');
    expect(console.warn).toHaveBeenCalledWith('[scope] careful');
  });

  it('delivers a structured entry to sinks', () => {
    log.error('s', 'm', new Error('e'), { k: 1 });
    log.info('s', 'i');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      level: 'error',
      scope: 's',
      message: 'm',
      error: { name: 'Error', message: 'e' },
      ctx: { k: 1 },
    });
    expect(new Date(entries[0].ts).toISOString()).toBe(entries[0].ts);
    expect(entries[1].error).toBeUndefined();
  });

  it('never throws when a sink throws, and keeps notifying other sinks', () => {
    const second: LogEntry[] = [];
    addLogSink(() => {
      throw new Error('bad sink');
    });
    addLogSink((e) => second.push(e));
    expect(() => log.warn('s', 'm')).not.toThrow();
    expect(second).toHaveLength(1);
  });

  it('unsubscribes a sink', () => {
    const got: LogEntry[] = [];
    const off = addLogSink((e) => got.push(e));
    log.info('s', 'a');
    off();
    log.info('s', 'b');
    expect(got).toHaveLength(1);
  });
});
