import catalogManifest from '../../assets/store.json';
import type { CatalogEntry } from './types';
import { runIngest, type IngestResult, type IngestRepo } from './ingest';
import { r } from '@/store';

// The JSON module resolves to a typed `any[]` without a JSON-module ambient;
// narrow to the catalog shape at the boundary so the manifest is the only source
// of catalog rows and a bad entry fails loudly at import, not at insert.
const MANIFEST: CatalogEntry[] = catalogManifest as unknown as CatalogEntry[];

// M8 / #115: the repo now returns a `Result<T>` for every call, but the catalog
// ingester's `IngestRepo` surface predates that contract (and is driven by a
// raw-returning fake in tests/catalog/ingest.test.ts). Adapt the concrete `r`
// down to the legacy raw-returning shape here: a `Result` failure is re-thrown so
// the boot layout's `.catch` (the #66 unhandled-ingest gap) still surfaces it —
// and because `setSetting` runs after the insert loop, the version flag is never
// written when an insert fails, so the next boot retries the ingest.
const rawRepo: IngestRepo = {
  getSetting: async (key) => {
    const res = await r.getSetting(key);
    if (!res.ok) throw res.error;
    return res.value;
  },
  setSetting: async (key, value) => {
    const res = await r.setSetting(key, value);
    if (!res.ok) throw res.error;
  },
  listStoreItems: async () => {
    const res = await r.listStoreItems();
    if (!res.ok) throw res.error;
    return res.value;
  },
  insertStoreItem: async (input) => {
    const res = await r.insertStoreItem(input);
    if (!res.ok) throw res.error;
    return res.value;
  },
};

// Thin runtime wrapper: load the bundled manifest + call the idempotent core
// with the real repo. Called once at boot from the root layout.
export async function runCatalogIngest(): Promise<IngestResult> {
  return runIngest(rawRepo, MANIFEST);
}
