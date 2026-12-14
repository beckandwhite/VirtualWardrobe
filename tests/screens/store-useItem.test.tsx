/**
 * Unit tests for the store data hooks `useItems` / `useItem` (#106).
 *
 * These hooks (src/store/useItem.ts) wrap the SQLite repository with
 * loading / error / reload state. Until now they had no direct tests — they were
 * only *mocked* inside the screen integration tests — so loading race conditions
 * and the error branch were invisible to the suite.
 *
 * Unlike the screen tests (which mock `@/store` and therefore the hooks
 * themselves), these exercise the REAL hooks end-to-end: the only boundary
 * mocked is `expo-sqlite`, swapped for a small in-memory fake (the pattern from
 * tests/store/init.test.ts, extended to back a real item table). The real
 * repository (src/store/repo.ts) and db (src/store/db.ts) run unchanged, so the
 * hooks' loading → settled transition, their error branch (a failed `Result` is
 * surfaced as state, never thrown), and reload / id-change re-fetches are all
 * asserted against genuine repository behaviour.
 *
 * The hooks use React (useState / useEffect), so this file lives in the jest-expo
 * `screens` project (RNTL `renderHook`), not the bare-node `logic` project, which
 * has no React renderer.
 *
 * A per-test `mockStore` backs the fake db. Reads are gated behind an optional
 * deferred so a test can hold a fetch open, observe the loading state, then
 * release it (the "pending read" pattern from looks.test.tsx AC2). Fault
 * injection (`failList`) and call counters (`listCalls` / `getCalls`) make the
 * error and re-fetch assertions explicit.
 */
import { renderHook, waitFor, act } from '@testing-library/react-native';
import { useItems, useItem } from '@/store/useItem';
import { AppError } from '@/store/result';

// ── in-memory SQLite fake ─────────────────────────────────────────────────────
//
// A minimal, behaviourally-faithful stand-in for the four methods the repository
// touches: execAsync (schema, no-op), getFirstAsync / getAllAsync (reads) and
// runAsync (writes). The item table is a real in-memory array; app_settings is a
// Map (the schema-version stamp initStore writes on first run). This mirrors the
// fake in tests/store/init.test.ts but is extended to back listItems / getItem.

interface RawItemRow {
  id: number;
  type: string;
  name: string;
  color: string;
  tags: string; // JSON-encoded; repo.ts parseStringList decodes it back to []
  image_path: string;
  thumbnail_path: string | null;
  created_at: string;
}

// The fake db reads/writes this store live, so a test can seed or mutate the
// table between a hook's initial load and a reload / re-fetch.
const mockStore = {
  items: [] as RawItemRow[],
  settings: new Map<string, string>(),
  failList: false, // when true, listItems' read throws → a failed Result
  gate: null as null | Promise<void>, // when set, the next read awaits it
  listCalls: 0,
  getCalls: 0,
};

jest.mock('expo-sqlite', () => {
  const norm = (sql: string): string => sql.replace(/\s+/g, ' ').trim();
  const db = {
    execAsync: jest.fn(async () => undefined),
    getFirstAsync: jest.fn(async (sql: string, params: unknown[]) => {
      const q = norm(sql);
      if (q.startsWith('SELECT value FROM app_settings')) {
        const key = params[0] as string;
        return mockStore.settings.has(key)
          ? { value: mockStore.settings.get(key) as string }
          : null;
      }
      if (q.startsWith('SELECT * FROM items')) {
        if (mockStore.gate) await mockStore.gate;
        mockStore.getCalls += 1;
        const row = mockStore.items.find((i) => i.id === (params[0] as number));
        return row ? { ...row } : null;
      }
      return null;
    }),
    getAllAsync: jest.fn(async (sql: string) => {
      const q = norm(sql);
      if (q.startsWith('SELECT * FROM items')) {
        if (mockStore.failList) throw new Error('listItems: sqlite read failed');
        if (mockStore.gate) await mockStore.gate;
        mockStore.listCalls += 1;
        return mockStore.items
          .slice()
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .map((row) => ({ ...row }));
      }
      // The v2 migration rewrites legacy delimiter lists; not used by these hooks.
      if (q.startsWith('SELECT id, tags FROM items')) {
        return mockStore.items.map((row) => ({ id: row.id, tags: row.tags }));
      }
      if (q.startsWith('SELECT id, image_paths FROM store_items')) {
        return [];
      }
      return [];
    }),
    runAsync: jest.fn(async (sql: string, params: unknown[]) => {
      const q = norm(sql);
      if (q.startsWith('INSERT OR REPLACE INTO app_settings')) {
        mockStore.settings.set(params[0] as string, params[1] as string);
        return { lastInsertRowId: 0, changes: 1 };
      }
      // UPDATE items / store_items (the v2 migration rewrite) and any other write
      // are no-ops on the read paths these hooks exercise.
      return { lastInsertRowId: 0, changes: 1 };
    }),
  };
  return { openDatabaseAsync: jest.fn(async () => db) };
});

// A raw row as the repository reads it from SQLite (snake_case, JSON tags).
function makeRow(
  id: number,
  name: string,
  type: RawItemRow['type'] = 'top',
  color = 'black',
  tags: string[] = [],
  createdAt = '2020-01-01T00:00:00.000Z',
): RawItemRow {
  return {
    id,
    type,
    name,
    color,
    tags: JSON.stringify(tags),
    image_path: `file:///${id}.jpg`,
    thumbnail_path: null,
    created_at: createdAt,
  };
}

function resetStore(): void {
  mockStore.items = [];
  mockStore.settings = new Map();
  mockStore.failList = false;
  mockStore.gate = null;
  mockStore.listCalls = 0;
  mockStore.getCalls = 0;
}

// ── useItems ──────────────────────────────────────────────────────────────────

describe('useItems', () => {
  beforeEach(resetStore);

  // The hook logs a failed load via console.error; restore it after each test so
  // a leak can't swallow a later failure and the output stays clean.
  afterEach(() => jest.restoreAllMocks());

  it('starts in the loading state, then settles to the loaded items', async () => {
    // Hold the read open so the loading state can be observed before it resolves,
    // then release it so the load completes.
    let resolveRead: () => void = () => undefined;
    mockStore.gate = new Promise<void>((resolve) => {
      resolveRead = resolve;
    });
    mockStore.items = [makeRow(1, 'White Tee')];

    const { result } = await renderHook(() => useItems());

    // Before the read resolves: loading is true, nothing has landed, no error.
    expect(result.current.loading).toBe(true);
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toBeNull();

    // Release the read inside act so the settled-state update is wrapped.
    await act(async () => {
      resolveRead();
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0]).toMatchObject({ id: 1, name: 'White Tee' });
    expect(result.current.error).toBeNull();
  });

  it('surfaces a listItems failure in the error field without throwing', async () => {
    mockStore.failList = true;
    // Silence the hook's log; we assert on it below instead of leaking to stdout.
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const { result } = await renderHook(() => useItems());

    // A failed read does NOT propagate as a thrown error — the repository's guard
    // turns it into a typed `Result` failure, which the hook stores in `error`.
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBeInstanceOf(AppError);
    expect(result.current.error?.code).toBe('LIST_ITEMS');
    expect(result.current.items).toEqual([]);
    // The failure was surfaced (logged) and stored, not thrown past the render.
    expect(errorSpy).toHaveBeenCalledWith('[useItems] load failed', expect.any(AppError));
  });

  it('re-fetches and updates the items when reload is called', async () => {
    mockStore.items = [makeRow(1, 'White Tee')];

    const { result } = await renderHook(() => useItems());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toHaveLength(1);

    const callsBefore = mockStore.listCalls;
    // A new item lands in the store; a reload must surface it.
    mockStore.items = [makeRow(1, 'White Tee'), makeRow(2, 'Blue Jeans', 'bottom', 'blue')];

    await act(async () => {
      await result.current.reload();
    });

    // The reload issued a second listItems call and the items reflect it.
    expect(mockStore.listCalls).toBe(callsBefore + 1);
    expect(result.current.items).toHaveLength(2);
    expect(result.current.items[1]).toMatchObject({ id: 2, name: 'Blue Jeans' });
    expect(result.current.loading).toBe(false);
  });
});

// ── useItem ───────────────────────────────────────────────────────────────────

describe('useItem', () => {
  beforeEach(resetStore);

  it('returns the matching item when the id is found', async () => {
    mockStore.items = [makeRow(7, 'Blue Jeans', 'bottom', 'blue', ['denim', 'casual'])];

    const { result } = await renderHook((id: number) => useItem(id), { initialProps: 7 });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.item).toMatchObject({
      id: 7,
      type: 'bottom',
      name: 'Blue Jeans',
      color: 'blue',
      tags: ['denim', 'casual'],
    });
    expect(result.current.error).toBeNull();
  });

  it('returns null (not an error) when the id is not found', async () => {
    mockStore.items = [makeRow(1, 'Some Other Item')]; // id 1 exists; we ask for 999

    const { result } = await renderHook((id: number) => useItem(id), { initialProps: 999 });

    await waitFor(() => expect(result.current.loading).toBe(false));

    // A missing row is a valid "not found" outcome, not a failure.
    expect(result.current.item).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('re-fetches when the id changes', async () => {
    mockStore.items = [
      makeRow(1, 'Item A', 'top', 'black'),
      makeRow(2, 'Item B', 'shoes', 'red'),
    ];

    const { result, rerender } = await renderHook((id: number) => useItem(id), {
      initialProps: 1,
    });
    await waitFor(() => expect(result.current.item?.id).toBe(1));
    expect(result.current.item).toMatchObject({ id: 1, name: 'Item A' });

    const callsBefore = mockStore.getCalls;
    // Changing the id must re-run the hook's load effect and re-fetch the new id.
    await rerender(2);
    await waitFor(() => expect(result.current.item?.id).toBe(2));

    expect(result.current.item).toMatchObject({ id: 2, name: 'Item B', type: 'shoes' });
    expect(mockStore.getCalls).toBe(callsBefore + 1);
  });
});
