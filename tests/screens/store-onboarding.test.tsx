/**
 * Onboarding-store hook tests (#104).
 *
 * Unit coverage for the four hooks in src/store/onboarding.ts — useOnboarding,
 * useSeenWelcome, usePersonPhoto, usePersonPhotoPresence. Screen tests mock these
 * hooks away; here they run for real so their load / resolve / error / persist /
 * reload behaviour is exercised, not stubbed.
 *
 * Dependency rationale: the hooks call useState/useEffect, so this file lives in
 * the jest-expo "screens" project (RNTL `renderHook`) rather than the bare-node
 * "logic" project, which has no React renderer. We mock ONLY the expo-sqlite
 * native boundary and let ./db, ./repo, and the hooks run unmodified against an
 * in-memory Map-backed mock DB — per the issue, no jest.mock of the store module.
 * The real repo's getSetting/setSetting drive the mock DB, so "persist then
 * reload" reflects what a real SQLite round-trip would.
 *
 * The hooks fire-and-forget an async load in a mount effect and call setState
 * outside any act() call, so React must track those updates: set
 * IS_REACT_ACT_ENVIRONMENT=true here (RNTL only flips it during an act() call) and
 * settle with RNTL's waitFor, which wraps every poll in act.
 */
import { renderHook, waitFor } from '@testing-library/react-native';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── in-memory SQLite mock ──────────────────────────────────────────────────────
// A Map-backed stand-in for the `app_settings` table. expo-sqlite's
// openDatabaseAsync is replaced so db.ts's getFirstAsync/getAllAsync/runAsync hit
// this store instead of native SQLite. The same object backs every call, mirroring
// db.ts's module-level getDb() singleton — a value the repo writes is visible to a
// hook that reads it later (the "persist + reload" path).
//
// A key-scoped gate (`gateKey` + `gatePromise`) holds a single setting's read open
// so a hook can be observed in its null loading state. It is key-scoped on purpose:
// initStore() also reads `schema_version` via getFirstAsync, so a blanket gate would
// wedge the store init for every later test. Only the gated key waits.
let gateKey: string | null = null;
let gatePromise: Promise<void> | null = null;

// Default getFirstAsync read: wait on the gate for the gated key only, then look the
// key up in the settings map. Kept as a named function so it can be re-installed each
// test, which stops a test that swaps getFirstAsync (the error path) leaking on.
async function readFirst(_sql: string, params?: unknown) {
  const key = Array.isArray(params) ? String(params[0]) : undefined;
  if (gateKey && key === gateKey && gatePromise) await gatePromise;
  const value = key === undefined ? undefined : mockDatabase.settings.get(key);
  return value === undefined ? null : { value };
}

// Jest's babel-plugin-jest-hoist lets the jest.mock factory reference an
// out-of-scope "mock"-prefixed var (the same trick init.test.ts uses with
// `mockDatabase`), so the same in-memory object is returned for every call.
const mockDatabase = {
  settings: new Map<string, string>(),
  execAsync: jest.fn(async () => undefined),
  getFirstAsync: jest.fn(),
  getAllAsync: jest.fn(async () => []),
  runAsync: jest.fn(async (sql: string, params?: unknown) => {
    // Only app_settings writes carry the (key, value) upsert shape the store uses;
    // the migration UPDATE loops never run on a fresh store (getAllAsync → []).
    if (/app_settings/.test(sql) && Array.isArray(params) && params.length >= 2) {
      mockDatabase.settings.set(String(params[0]), String(params[1]));
    }
    return { lastInsertRowId: 0, changes: 1 };
  }),
  withTransactionAsync: jest.fn(async (fn: () => Promise<unknown>) => fn()),
};

// Install the default read now that readFirst is defined.
mockDatabase.getFirstAsync.mockImplementation(readFirst);

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => mockDatabase),
}));

// ── imports after mocks (jest.mock is hoisted above these) ─────────────────────
import { r } from '@/store';
import {
  PERSON_PHOTO_KEY,
  useOnboarding,
  usePersonPhoto,
  usePersonPhotoPresence,
  useSeenWelcome,
} from '@/store/onboarding';

// The settings db.ts seeds on initStore() (see db.ts initializeStore).
const DEFAULT_SETTINGS: [string, string][] = [
  ['has_onboarded', '0'],
  ['has_seen_welcome', '0'],
  ['catalog_ingested', '0'],
  ['language', 'en'],
];

beforeEach(() => {
  jest.clearAllMocks();
  gateKey = null;
  gatePromise = null;
  mockDatabase.settings = new Map(DEFAULT_SETTINGS);
  // Undo any test-local getFirstAsync swap (the error path) and restore the Map.
  mockDatabase.getFirstAsync.mockImplementation(readFirst);
});

// ── tests ──────────────────────────────────────────────────────────────────────

describe('useOnboarding', () => {
  it('exposes a null loading state before the store resolves', async () => {
    // Hold the has_onboarded read open so the hook stays in its loading state.
    let release = () => {};
    gateKey = 'has_onboarded';
    gatePromise = new Promise<void>((res) => {
      release = res;
    });
    const { result } = await renderHook(() => useOnboarding());
    expect(result.current).toBeNull(); // read gated → still loading
    release(); // lift the gate inside waitFor's act so the load settles cleanly
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('resolves to false when has_onboarded is unset (the default)', async () => {
    const { result } = await renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('resolves to true once has_onboarded has been persisted', async () => {
    await r.setOnboarded();
    const { result } = await renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('degrades to false and logs when the store read fails', async () => {
    mockDatabase.getFirstAsync.mockImplementation(async (_sql, params) => {
      const key = Array.isArray(params) ? String(params[0]) : undefined;
      if (key === 'has_onboarded') throw new Error('simulated store failure');
      const value = key === undefined ? undefined : mockDatabase.settings.get(key);
      return value === undefined ? null : { value };
    });
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = await renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current).toBe(false));
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('useSeenWelcome', () => {
  it('resolves to false by default (welcome not yet seen)', async () => {
    const { result } = await renderHook(() => useSeenWelcome());
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('persists setSeenWelcome(true) and re-reads it as true on reload', async () => {
    const first = await renderHook(() => useSeenWelcome());
    await waitFor(() => expect(first.result.current).toBe(false));

    // Persist through the real repo → mock DB.
    await r.setSeenWelcome();
    expect(mockDatabase.settings.get('has_seen_welcome')).toBe('1');

    // Reload: a fresh mount re-reads the persisted value from the same store.
    const reloaded = await renderHook(() => useSeenWelcome());
    await waitFor(() => expect(reloaded.result.current).toBe(true));
  });
});

describe('usePersonPhoto', () => {
  it('resolves to null when no photo is persisted', async () => {
    const { result } = await renderHook(() => usePersonPhoto());
    // A null result alone can't tell "still loading" from "read and unset", so
    // assert the hook actually queried the store for the key before settling to null.
    await waitFor(() => {
      expect(mockDatabase.getFirstAsync).toHaveBeenCalledWith(
        expect.stringContaining('app_settings'),
        [PERSON_PHOTO_KEY],
      );
    });
    expect(result.current).toBeNull();
  });

  it('resolves to the persisted uri after a photo is set', async () => {
    await r.setSetting(PERSON_PHOTO_KEY, 'file:///me.jpg');
    expect(mockDatabase.settings.get(PERSON_PHOTO_KEY)).toBe('file:///me.jpg');
    const { result } = await renderHook(() => usePersonPhoto());
    await waitFor(() => expect(result.current).toBe('file:///me.jpg'));
  });
});

describe('usePersonPhotoPresence', () => {
  it('resolves to false when no photo is set', async () => {
    const { result } = await renderHook(() => usePersonPhotoPresence());
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('resolves to true once a photo is set (the presence flag follows)', async () => {
    await r.setSetting(PERSON_PHOTO_KEY, 'file:///me.jpg');
    const { result } = await renderHook(() => usePersonPhotoPresence());
    await waitFor(() => expect(result.current).toBe(true));
  });
});
