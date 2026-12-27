import { removeBackground } from '../../src/capture/removeBackground';
import { removeBackgroundAsync } from '../../modules/vw-background-removal';
import { addLogSink, resetLogSinks, type LogEntry } from '../../src/log/logger';

// #238: the app wrapper is the single place a native background-removal failure is
// logged. Expected passthrough resolves quietly; an unexpected native failure (which
// now rejects through the bridge) produces exactly one `removeBackground` WARN entry
// in the structured log, and capture always keeps the original image.
jest.mock('../../modules/vw-background-removal', () => ({
  removeBackgroundAsync: jest.fn(),
}));

const mockBridge = removeBackgroundAsync as jest.MockedFunction<typeof removeBackgroundAsync>;

const RAW = 'file:///captures/raw.jpg';

describe('removeBackground (native wrapper)', () => {
  let entries: LogEntry[];

  beforeEach(() => {
    mockBridge.mockReset();
    resetLogSinks();
    entries = [];
    addLogSink((e) => entries.push(e));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    resetLogSinks();
    jest.restoreAllMocks();
  });

  it('returns the cutout on success without logging', async () => {
    mockBridge.mockResolvedValue({ uri: 'file:///caches/cut.png', removed: true });
    await expect(removeBackground(RAW)).resolves.toEqual({
      uri: 'file:///caches/cut.png',
      removed: true,
    });
    expect(entries).toEqual([]);
  });

  it('keeps the original quietly on expected passthrough (no subject / unsupported OS / Expo Go)', async () => {
    mockBridge.mockResolvedValue({ uri: RAW, removed: false });
    await expect(removeBackground(RAW)).resolves.toEqual({ uri: RAW, removed: false });
    expect(entries).toEqual([]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each([
    'ERR_BG_REMOVAL_DECODE',
    'ERR_BG_REMOVAL_SEGMENTATION',
    'ERR_BG_REMOVAL_MODEL_UNAVAILABLE',
    'ERR_BG_REMOVAL_RENDER',
    'ERR_BG_REMOVAL_WRITE',
  ])('logs one WARN and keeps the original on a forced native failure (%s)', async (code) => {
    const err = Object.assign(new Error('Background removal failed'), { code });
    mockBridge.mockRejectedValue(err);

    await expect(removeBackground(RAW)).resolves.toEqual({ uri: RAW, removed: false });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'warn',
      scope: 'removeBackground',
      message: 'native failed, keeping original',
      error: { name: 'Error', message: 'Background removal failed', code },
    });
    expect(typeof entries[0].ts).toBe('string');
  });

  it('logs and keeps the original on a non-Error rejection', async () => {
    mockBridge.mockRejectedValue('boom');
    await expect(removeBackground(RAW)).resolves.toEqual({ uri: RAW, removed: false });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ level: 'warn', scope: 'removeBackground' });
  });
});
