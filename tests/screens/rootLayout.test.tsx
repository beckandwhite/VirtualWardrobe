/**
 * #240 · Root layout boot logging.
 *
 * A successful launch leaves exactly one INFO `boot` milestone carrying the
 * catalog-ingest counts; a failed boot leaves exactly one ERROR `boot` entry.
 * The real logger runs (captured via a sink); the store, catalog ingest, file
 * sink and router are mocked at the module boundary.
 */
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { addLogSink, resetLogSinks, type LogEntry } from '@/log/logger';
import RootLayout from '../../app/_layout';

jest.mock('expo-router', () => {
  function Stack({ children }: { children?: React.ReactNode }) {
    return <>{children}</>;
  }
  Stack.Screen = function Screen() {
    return null;
  };
  return { Stack };
});

const mockInitStore = jest.fn();
jest.mock('@/store', () => ({ initStore: () => mockInitStore() }));

const mockRunCatalogIngest = jest.fn();
jest.mock('@/catalog', () => ({ runCatalogIngest: () => mockRunCatalogIngest() }));

jest.mock('@/log/fileSink', () => ({ initFileLogging: jest.fn() }));

jest.mock('@/i18n/useI18n', () => ({
  I18nProvider: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

jest.mock('@/components/ErrorBoundary', () => ({
  __esModule: true,
  default: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));

let entries: LogEntry[];

beforeEach(() => {
  jest.clearAllMocks();
  resetLogSinks();
  entries = [];
  addLogSink((e) => entries.push(e));
  jest.spyOn(console, 'info').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockInitStore.mockResolvedValue(undefined);
});

afterEach(() => {
  resetLogSinks();
  jest.restoreAllMocks();
});

const bootEntries = () => entries.filter((e) => e.scope === 'boot');

describe('RootLayout boot logging (#240)', () => {
  it('logs one INFO milestone with ingest counts on a fresh ingest', async () => {
    mockRunCatalogIngest.mockResolvedValue({ ingested: 12, skipped: 3, upToDate: false });
    render(<RootLayout />);

    await waitFor(() => expect(bootEntries()).toHaveLength(1));
    const [entry] = bootEntries();
    expect(entry.level).toBe('info');
    expect(entry.message).toBe('store ready, catalog ingested');
    expect(entry.ctx).toEqual({ ingested: 12, skipped: 3, upToDate: false });
    expect(entry.error).toBeUndefined();
    expect(entries.filter((e) => e.level === 'error')).toHaveLength(0);
  });

  it('logs one INFO milestone marking the version-gated (up-to-date) skip', async () => {
    mockRunCatalogIngest.mockResolvedValue({ ingested: 0, skipped: 0, upToDate: true });
    render(<RootLayout />);

    await waitFor(() => expect(bootEntries()).toHaveLength(1));
    const [entry] = bootEntries();
    expect(entry.level).toBe('info');
    expect(entry.ctx).toEqual({ ingested: 0, skipped: 0, upToDate: true });
  });

  it('logs exactly one ERROR and no INFO when ingest rejects', async () => {
    const boom = new Error('insert failed');
    mockRunCatalogIngest.mockRejectedValue(boom);
    render(<RootLayout />);

    await waitFor(() => expect(bootEntries()).toHaveLength(1));
    // Let any trailing microtasks settle so a double-log would be observed.
    await new Promise((r) => setTimeout(r, 0));
    expect(bootEntries()).toHaveLength(1);
    const [entry] = bootEntries();
    expect(entry.level).toBe('error');
    expect(entry.message).toBe('store init / catalog ingest failed');
    expect(entry.error).toMatchObject({ name: 'Error', message: 'insert failed' });
  });

  it('logs exactly one ERROR when store init rejects (ingest never runs)', async () => {
    mockInitStore.mockRejectedValue(new Error('migrate failed'));
    render(<RootLayout />);

    await waitFor(() => expect(bootEntries()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(bootEntries()).toHaveLength(1);
    expect(bootEntries()[0].level).toBe('error');
    expect(mockRunCatalogIngest).not.toHaveBeenCalled();
  });
});
