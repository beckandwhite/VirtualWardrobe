// M8-2 / #114 · schema v1 → v2 migration.
//
// The migration lives inside initializeStore() in src/store/db.ts and is not
// exported, so it is exercised through the public initStore() entry point. Each
// case spins up a fresh module (jest.resetModules + dynamic import) because the
// store's `initialized` / `dbPromise` / `initializationPromise` are module-level
// singletons that would otherwise short-circuit a second call.
//
// The fake implements exactly the methods the migration touches —
// execAsync / getFirstAsync / getAllAsync / runAsync / withTransactionAsync —
// against in-memory `items` / `store_items` / `app_settings` storage, so the
// rewrite (legacy comma/pipe string → JSON array) is asserted on real data
// shapes with zero device / native / wasm dependency.

interface LegacyItemRow {
   id: number;
   tags: string;
}
interface LegacyStoreRow {
   id: number;
   image_paths: string;
}

function makeFakeDb(schemaVersion: string | null) {
   const settings = new Map<string, string>(schemaVersion ? [['schema_version', schemaVersion]] : []);
   const items: LegacyItemRow[] = [
      { id: 1, tags: 'casual,summer' },
      { id: 2, tags: '' },
   ];
   const storeItems: LegacyStoreRow[] = [
      { id: 1, image_paths: 'a|b|c' },
      { id: 2, image_paths: '' },
   ];

   return {
      settings,
      items,
      storeItems,
      execAsync: jest.fn(async (): Promise<void> => undefined),
      getFirstAsync: jest.fn(async (sql: string): Promise<unknown> => {
         if (sql.includes('schema_version')) {
            const v = settings.get('schema_version');
            return v ? { value: v } : null;
         }
         return null;
      }),
      getAllAsync: jest.fn(async (sql: string): Promise<unknown> => {
         // Shallow copy: the migration updates the element objects in place, so
         // the originals (what we assert on) reflect the rewrite.
         if (sql.includes('FROM items')) return items.slice();
         if (sql.includes('FROM store_items')) return storeItems.slice();
         return [];
      }),
      runAsync: jest.fn(async (sql: string, params: unknown[]): Promise<{ lastInsertRowId: number; changes: number }> => {
         if (sql.includes('UPDATE items SET tags')) {
            const [json, id] = params as [string, number];
            const row = items.find((i) => i.id === id);
            if (row) row.tags = json;
            return { lastInsertRowId: 0, changes: row ? 1 : 0 };
         }
         if (sql.includes('UPDATE store_items SET image_paths')) {
            const [json, id] = params as [string, number];
            const row = storeItems.find((i) => i.id === id);
            if (row) row.image_paths = json;
            return { lastInsertRowId: 0, changes: row ? 1 : 0 };
         }
         if (sql.includes('INSERT OR REPLACE INTO app_settings')) {
            const [key, value] = params as [string, string];
            settings.set(key, value);
            return { lastInsertRowId: 0, changes: 1 };
         }
         return { lastInsertRowId: 0, changes: 0 };
      }),
      withTransactionAsync: jest.fn(async (task: () => Promise<void>): Promise<void> => {
         await task();
      }),
   };
}

// The migration resolves its db lazily via db.ts's getDb(); the test swaps the
// active fake per case. `mockDb` is the name Jest's out-of-scope guard allows
// the jest.mock factory to reference.
let mockDb: ReturnType<typeof makeFakeDb> | null = null;

jest.mock('expo-sqlite', () => ({
   openDatabaseAsync: jest.fn(async () => mockDb!),
}));

async function migrateFrom(schemaVersion: string | null): Promise<void> {
   mockDb = makeFakeDb(schemaVersion);
   jest.resetModules();
   const { initStore } = await import('../../src/store/db');
   await initStore();
}

describe('M8-2 / #114 · schema v1 → v2 JSON migration', () => {
   it('rewrites legacy comma/pipe rows into JSON arrays and stamps version 2', async () => {
      await migrateFrom('1');

      expect(JSON.parse(mockDb!.items[0].tags)).toEqual(['casual', 'summer']);
      expect(JSON.parse(mockDb!.items[1].tags)).toEqual([]);
      expect(JSON.parse(mockDb!.storeItems[0].image_paths)).toEqual(['a', 'b', 'c']);
      expect(JSON.parse(mockDb!.storeItems[1].image_paths)).toEqual([]);
      expect(mockDb!.settings.get('schema_version')).toBe('2');
   });

   it('leaves an already-JSON row untouched but still migrates the rest (idempotent / crash-safe)', async () => {
      mockDb = makeFakeDb('1');
      // Simulate a partial prior migration: one row is already JSON.
      mockDb.items[0].tags = '["already", "migrated"]';
      jest.resetModules();
      const { initStore } = await import('../../src/store/db');
      await initStore();

      // The JSON row is normalised in place, never re-split by a delimiter.
      expect(JSON.parse(mockDb!.items[0].tags)).toEqual(['already', 'migrated']);
      // The remaining legacy row is migrated on the same pass.
      expect(JSON.parse(mockDb!.items[1].tags)).toEqual([]);
      expect(mockDb!.settings.get('schema_version')).toBe('2');
   });

   it('is a no-op for a fresh install that never held a version (born as JSON)', async () => {
      // A cold store has no legacy rows; the migration loops over empty tables
      // and simply stamps the current version.
      mockDb = makeFakeDb(null);
      mockDb.items.length = 0;
      mockDb.storeItems.length = 0;
      jest.resetModules();
      const { initStore } = await import('../../src/store/db');
      await initStore();

      expect(mockDb!.items).toHaveLength(0);
      expect(mockDb!.storeItems).toHaveLength(0);
      expect(mockDb!.settings.get('schema_version')).toBe('2');
   });
});
