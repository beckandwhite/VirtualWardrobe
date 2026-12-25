// QA #260 · Boot-adapter tests for the catalog ingester's production wiring.
//
// `src/catalog/runIngest.ts` adapts the concrete `Repo` (every method returns
// `Result<T>`) down to the legacy raw-returning `IngestRepo` the core consumes:
// a `{ ok: false, error }` must be re-thrown so the boot layout's `.catch`
// surfaces it, and because `setSetting` runs after the insert loop, a failed
// insert can never write the `catalog_ingested` flag — the next boot retries.
//
// These tests drive the *real* `runCatalogIngest` and the *real* `runIngest`
// core; the only mocked boundaries are the `@/store` repository (`r`) and the
// bundled `assets/store.json` manifest. No SQLite, no Expo runtime, no sleeps.

import { runCatalogIngest } from '../../src/catalog/runIngest';
import {
   runIngest,
   CATALOG_FLAG,
   CATALOG_VERSION,
   type IngestRepo,
   type CatalogEntry,
} from '../../src/catalog/ingest';
import { AppError, fail, ok, type Result } from '../../src/store/result';
import type { StoreItem, NewStoreEntry } from '../../src/store/db';
import catalogManifest from '../../assets/store.json';

// The mocked manifest, narrowed the same way the production module narrows it:
// the JSON module carries no catalog ambient, so the boundary cast is explicit.
const MANIFEST = catalogManifest as unknown as CatalogEntry[];

type Op = 'getSetting' | 'setSetting' | 'listStoreItems' | 'insertStoreItem';

interface FakeOpts {
   /** Stored `catalog_ingested` value; absent simulates a fresh install. */
   flag?: string;
   /** Rows `listStoreItems` sees before the run. */
   present?: StoreItem[];
   /** The operation whose Result must be `{ ok: false }` instead of a value. */
   failOp?: Op;
   /** 1-based insert call that fails when `failOp` is `insertStoreItem`. */
   failAt?: number;
   /** Error the failing Result carries. */
   failure?: AppError;
}

// A configurable fake standing in for the real Result-returning `r`. Every
// operation is recorded (in order) so tests can prove the adapter's sequencing:
// flag read → list → inserts → flag write, and that a failure halts the run
// before any later operation. Successful inserts commit a row, mirroring the
// real store so a retry sees the crashed run's partial state.
function makeFakeRepo(opts: FakeOpts = {}) {
   const calls: { op: Op; args: unknown[] }[] = [];
   const settings: Record<string, string> =
      opts.flag === undefined ? {} : { [CATALOG_FLAG]: opts.flag };
   const rows: StoreItem[] = [...(opts.present ?? [])];
   const failure = opts.failure ?? new AppError('FAKE_REPO', 'failure not configured');
   let seq = 0;
   let insertCall = 0;
   return {
      calls,
      rows,
      async getSetting(key: string): Promise<Result<string | undefined>> {
         calls.push({ op: 'getSetting', args: [key] });
         if (opts.failOp === 'getSetting') return fail(failure);
         return ok(settings[key]);
      },
      async setSetting(key: string, value: string): Promise<Result<void>> {
         calls.push({ op: 'setSetting', args: [key, value] });
         if (opts.failOp === 'setSetting') return fail(failure);
         settings[key] = value;
         return ok(undefined);
      },
      async listStoreItems(): Promise<Result<StoreItem[]>> {
         calls.push({ op: 'listStoreItems', args: [] });
         if (opts.failOp === 'listStoreItems') return fail(failure);
         return ok(rows.slice());
      },
      async insertStoreItem(input: NewStoreEntry): Promise<Result<StoreItem>> {
         calls.push({ op: 'insertStoreItem', args: [input] });
         insertCall += 1;
         if (opts.failOp === 'insertStoreItem' && insertCall === (opts.failAt ?? 1)) {
            return fail(failure);
         }
         const row: StoreItem = {
            id: ++seq,
            source: 'catalog',
            name: input.name,
            category: input.category,
            color: input.color,
            imagePaths: input.imagePaths ?? [],
            specs: input.specs ?? null,
            createdAt: '2020-01-01T00:00:00.000Z',
         };
         rows.push(row);
         return ok(row);
      },
   };
}

// `mockRepo` is the name Jest's out-of-scope guard allows the jest.mock factory
// to reference; the adapter resolves it lazily per call, so each case installs
// its own fake (same pattern as tests/store/result.test.ts).
let mockRepo: ReturnType<typeof makeFakeRepo> | null = null;

// Mock the store boundary: the production adapter's four `rawRepo` operations
// delegate to these `r` methods, which forward to the active fake.
jest.mock('../../src/store', () => ({
   r: {
      getSetting: jest.fn((key: string) => mockRepo!.getSetting(key)),
      setSetting: jest.fn((key: string, value: string) => mockRepo!.setSetting(key, value)),
      listStoreItems: jest.fn(() => mockRepo!.listStoreItems()),
      insertStoreItem: jest.fn((input: NewStoreEntry) => mockRepo!.insertStoreItem(input)),
   },
}));

// Mock the bundled-manifest boundary with the two-entry fixture every case
// below asserts against.
jest.mock('../../assets/store.json', () => [
   {
      id: 'qa-tee',
      name: 'QA Fixture Tee',
      category: 'top',
      color: 'white',
      imagePaths: ['assets/store/placeholder-top.png'],
      specs: 'Fixture crew-neck tee.',
   },
   {
      id: 'qa-hoodie',
      name: 'QA Fixture Hoodie',
      category: 'top',
      color: 'grey',
      imagePaths: ['assets/store/placeholder-top.png'],
      specs: null,
   },
]);

describe('runCatalogIngest', () => {
   it('ingests every manifest entry on first run and writes the flag only after the last insert', async () => {
      const fake = makeFakeRepo();
      mockRepo = fake;
      const result = await runCatalogIngest();
      expect(result).toEqual({ ingested: 2, skipped: 0, upToDate: false });
      // Ordered proof that the flag write is the final operation: it can never
      // precede an insert, so a failed insert leaves `catalog_ingested` unwritten.
      expect(fake.calls.map((c) => c.op)).toEqual([
         'getSetting',
         'listStoreItems',
         'insertStoreItem',
         'insertStoreItem',
         'setSetting',
      ]);
      expect(fake.calls[0].args).toEqual([CATALOG_FLAG]);
      // The insert inputs are the manifest entries themselves.
      const inserts = fake.calls.filter((c) => c.op === 'insertStoreItem');
      expect(inserts.map((c) => c.args[0])).toEqual(MANIFEST);
      expect(fake.rows.map((row) => row.name)).toEqual(['QA Fixture Tee', 'QA Fixture Hoodie']);
      const flagWrite = fake.calls.find((c) => c.op === 'setSetting');
      expect(flagWrite?.args).toEqual([CATALOG_FLAG, String(CATALOG_VERSION)]);
   });

   it('is a no-op when the stored flag already matches the version', async () => {
      const fake = makeFakeRepo({ flag: String(CATALOG_VERSION) });
      mockRepo = fake;
      const result = await runCatalogIngest();
      expect(result).toEqual({ ingested: 0, skipped: 0, upToDate: true });
      // The gate trips before any other repository operation: no listing, no
      // inserts, no settings write.
      expect(fake.calls.map((c) => c.op)).toEqual(['getSetting']);
      expect(fake.rows).toHaveLength(0);
   });

   const failureCases = [
      ['getSetting', undefined, ['getSetting']],
      ['listStoreItems', undefined, ['getSetting', 'listStoreItems']],
      ['insertStoreItem', 1, ['getSetting', 'listStoreItems', 'insertStoreItem']],
      [
         'setSetting',
         undefined,
         ['getSetting', 'listStoreItems', 'insertStoreItem', 'insertStoreItem', 'setSetting'],
      ],
   ] as const;

   it.each(failureCases)('a failing %s rejects with the exact error and halts the run', async (op, failAt, expectedOps) => {
      const failure = new AppError(`${op.toUpperCase()}_FAILED`, `simulated ${op} failure`);
      const fake = makeFakeRepo({ failOp: op, failAt, failure });
      mockRepo = fake;
      // The adapter re-throws the very error object the Result carried.
      await expect(runCatalogIngest()).rejects.toBe(failure);
      expect(fake.calls.map((c) => c.op)).toEqual(expectedOps);
   });

   it('retries a crashed run: the flag stays unwritten and the committed row is deduped', async () => {
      const failure = new AppError('INSERT_STORE_ITEM', 'simulated mid-insert crash');
      const crashed = makeFakeRepo({ failOp: 'insertStoreItem', failAt: 2, failure });
      mockRepo = crashed;
      await expect(runCatalogIngest()).rejects.toBe(failure);
      // The first row committed before the crash; the flag was never written and
      // the failed insert was not retried within the run.
      expect(crashed.rows).toHaveLength(1);
      expect(crashed.calls.map((c) => c.op)).toEqual([
         'getSetting',
         'listStoreItems',
         'insertStoreItem',
         'insertStoreItem',
      ]);

      // Next boot: the store still holds the committed row, the flag is stale and
      // the repository is healthy. The adapter must dedupe the already-inserted
      // row and finish importing the remainder.
      const next = makeFakeRepo({ present: crashed.rows });
      mockRepo = next;
      const result = await runCatalogIngest();
      expect(result).toEqual({ ingested: 1, skipped: 1, upToDate: false });
      expect(next.calls.map((c) => c.op)).toEqual([
         'getSetting',
         'listStoreItems',
         'insertStoreItem',
         'setSetting',
      ]);
      expect(next.calls[2].args[0]).toEqual(MANIFEST[1]);
      expect(next.rows).toHaveLength(2);
      expect(next.calls[3].args).toEqual([CATALOG_FLAG, String(CATALOG_VERSION)]);
   });

   it('delegates to the real core over the same manifest the adapter sees', async () => {
      // Control: drive the real core directly with a raw-returning fake over a
      // fresh store; the adapter must produce the identical outcome.
      const rawRepo: IngestRepo = {
         getSetting: async () => undefined,
         setSetting: async () => undefined,
         listStoreItems: async () => [],
         insertStoreItem: async (input) => ({
            id: 1,
            source: 'catalog',
            name: input.name,
            category: input.category,
            color: input.color,
            imagePaths: input.imagePaths ?? [],
            specs: input.specs ?? null,
            createdAt: '2020-01-01T00:00:00.000Z',
         }),
      };
      const control = await runIngest(rawRepo, MANIFEST);
      const fake = makeFakeRepo();
      mockRepo = fake;
      const adapter = await runCatalogIngest();
      expect(adapter).toEqual(control);
      expect(control).toEqual({ ingested: 2, skipped: 0, upToDate: false });
   });
});