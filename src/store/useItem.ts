import { useCallback, useEffect, useState } from 'react';
import { r, type NewItem } from './repo';
import type { Item } from './db';
import type { AppError } from './result';
import { log } from '@/log';

// M1-2: hooks over the M0-3 repo so UI stays stateless w.r.t. persistence — await
// the repo, then refresh local state. The screen never touches the db layer.
//
// M8 / #115: the repo now returns a `Result<T>` instead of throwing, so these
// hooks branch on `.ok` — a failed read logs the typed `AppError` and surfaces
// it as an `error` state rather than crashing (the gap behind #66).

// Load + refresh the full list of wardrobe items.
export function useItems() {
   const [items, setItems] = useState<Item[]>([]);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState<AppError | null>(null);

   const load = useCallback(async () => {
      const res = await r.listItems();
      if (res.ok) {
         setItems(res.value);
         setError(null);
      } else {
         setError(res.error);
         log.error('useItems', 'load failed', res.error);
      }
      setLoading(false);
   }, []);

   useEffect(() => {
      load();
   }, [load]);

   return { items, loading, error, reload: load };
}

// Load + refresh a single item by id. Refreshes when id changes.
export function useItem(id: number | null | undefined) {
   const [item, setItem] = useState<Item | null>(null);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState<AppError | null>(null);

   const load = useCallback(async () => {
      if (id == null) {
         setItem(null);
         setError(null);
         setLoading(false);
         return;
         }
      const res = await r.getItem(id);
      if (res.ok) {
         setItem(res.value ?? null);
         setError(null);
         } else {
          setError(res.error);
          log.error('useItem', 'load failed', res.error);
          }
      setLoading(false);
   }, [id]);

   useEffect(() => {
      load();
   }, [load]);

   return { item, loading, error, reload: load };
}

// Persist edits to an existing item (no duplicate rows — updates in place).
// Keeps a throwing contract so the item screen's existing try/catch surfaces a
// save failure as a notice; the typed `AppError` is re-thrown on a failed write.
export async function upsertItem(id: number, patch: Partial<NewItem>): Promise<void> {
   const res = await r.updateItem(id, patch);
   if (!res.ok) throw res.error;
}

// Delete an item; the repo cascades its TryOn rows first (no orphans for M3-2).
// As with upsertItem, re-throw the typed `AppError` on a failed delete so the
// caller's existing error handling (notice + no navigation) still fires.
export async function deleteItem(id: number): Promise<void> {
   const res = await r.deleteItem(id);
   if (!res.ok) throw res.error;
}
