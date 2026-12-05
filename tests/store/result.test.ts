import { r } from '../../src/store/repo';
import { AppError } from '../../src/store/result';

// M8 / #115 · Result<T> contract tests.
//
// These assert the *shape* of the new store contract directly — a successful
// call returns `{ ok: true, value }` and a simulated store failure returns
// `{ ok: false, error }` (a typed `AppError` with a stable `code`) — with no
// consumer in the loop. The fakes mirror the expo-sqlite surface repo.ts drives
// (getFirstAsync / getAllAsync / runAsync / withTransactionAsync); the failing
// fake rejects on every call to simulate a crashed / unavailable connection —
// the #66 failure mode this contract exists to catch.

// A happy in-memory fake: reads return empty/null, writes are no-ops.
function makeOkDb() {
  return {
    getFirstAsync: jest.fn(async () => null),
    getAllAsync: jest.fn(async () => []),
    runAsync: jest.fn(async () => ({ lastInsertRowId: 1, changes: 1 })),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
      await task();
    }),
    execAsync: jest.fn(async () => undefined),
  };
}

// A failing fake: every read/write rejects, simulating a locked / unavailable
// SQLite connection.
function makeFailingDb() {
  const boom = () => Promise.reject(new Error('SQLITE_BUSY: database is locked'));
  return {
    getFirstAsync: jest.fn(boom),
    getAllAsync: jest.fn(boom),
    runAsync: jest.fn(boom),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => {
      await task();
    }),
    execAsync: jest.fn(async () => undefined),
  };
}

// `mockDb` is the name Jest's out-of-scope guard allows the jest.mock factory to
// reference; the repo resolves it lazily, so each case swaps the active fake.
let mockDb: ReturnType<typeof makeOkDb> | ReturnType<typeof makeFailingDb> | null = null;

jest.mock('../../src/store/db', () => ({
  getDb: jest.fn(async () => mockDb!),
  initStore: jest.fn(async () => undefined),
}));

describe('Result<T> contract (#115)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ── AC4 · success arm ────────────────────────────────────────────────────────
  it('a successful call returns { ok: true, value }', async () => {
    mockDb = makeOkDb();
    const res = await r.listItems();
    expect(res).toEqual({ ok: true, value: [] });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value).toEqual([]);
  });

  it('a successful getSetting of a missing key resolves ok with an undefined value', async () => {
    mockDb = makeOkDb();
    const res = await r.getSetting('does_not_exist');
    expect(res).toEqual({ ok: true, value: undefined });
  });

  // ── AC4 · failure arm ────────────────────────────────────────────────────────
  it('a simulated DB failure returns { ok: false, error } without throwing', async () => {
    mockDb = makeFailingDb();
    // A throwing repo would reject here; the Result contract resolves instead.
    const res = await r.listItems();
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBeInstanceOf(AppError);
      expect(res.error.code).toBe('LIST_ITEMS');
      expect(res.error.message).toMatch(/SQLITE_BUSY/);
    }
  });

  it('a failed write returns a typed error carrying a stable code', async () => {
    mockDb = makeFailingDb();
    const res = await r.setSetting('theme', 'dark');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('WRITE_SETTING');
      expect(res.error.message).toMatch(/SQLITE_BUSY/);
    }
  });
});
