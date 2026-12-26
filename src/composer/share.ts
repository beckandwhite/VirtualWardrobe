import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { r } from '@/store';
import type { TryOn, ItemCategory } from '@/store';
import { exportTryOn, downloadDataUri, type ExportOutput } from './export';
import { outputSize } from './geometry';
import { serializeTransform } from './transform';
import type { Transform } from '@/pose';
import { DEFAULT_COLOR } from '@/wardrobe/palette';
import { log } from '@/log';

/**
 * M3-2 unified share sheet. Both the studio (M2-3) and the Looks gallery call
 * `shareLook` — no duplicated sharing logic. Studio passes a live garment+
 * transform (persisted first if needed); gallery passes an already-persisted
 * `TryOn` row.
 */

export type ShareResult =
    | { kind: 'shared'; look: TryOn; output: ExportOutput }
    | { kind: 'downloaded'; look: TryOn; output: ExportOutput }
    | { kind: 'error'; look: TryOn; output: ExportOutput; error: string };

const SHARING_CANCELLED = 'SHARING_CANCELLED';

// Decide the cross-platform branch for a finished ExportOutput without touching
// the platform itself — pure, callable from node tests. Web = download the
// data URI; native = `expo-sharing` (iOS/Android save to the media library).
// `os` is a string (rather than a literal union) so `Platform.OS` can be passed
// directly; the recognised values are 'web' | 'ios' | 'android' | 'harmony'.
export function shareKindFor(
    os: string,
    out: ExportOutput,
): 'download' | 'sheet' | 'error' {
    if (!out.outputPath) return 'error';
    if (os === 'web') return 'download';
    return 'sheet';
}

/**
 * Shared share path. Takes an already-persisted `TryOn` row and dispatches to
 * the platform share sheet. Both the studio and gallery call this after
 * `persistLook`, so they use the same share sheet — no duplicated code.
 */
export async function shareLook(row: TryOn): Promise<ShareResult> {
    if (!row.outputPath) {
       return {
          kind: 'error',
          look: row,
          output: { kind: 'garment', outputPath: '', error: 'no output path' },
          error: 'no output path',
        };
    }
    // The platform-branch decision lives in shareKindFor — one source of truth,
    // unit-tested without a platform mock.
    if (shareKindFor(Platform.OS, { kind: 'garment', outputPath: row.outputPath }) === 'download') {
        downloadDataUri(row.outputPath);
        return { kind: 'downloaded', look: row, output: { kind: 'composite', outputPath: row.outputPath } };
    }
    try {
        await Sharing.shareAsync(row.outputPath);
        return { kind: 'shared', look: row, output: { kind: 'garment', outputPath: row.outputPath } };
    } catch (e) {
        if ((e as { code?: string })?.code === SHARING_CANCELLED) {
            // Cancellation is not an error; the look was still persisted.
            return { kind: 'shared', look: row, output: { kind: 'garment', outputPath: row.outputPath } };
        }
        log.error('shareLook', 'sharing failed', e);
        return {
            kind: 'error',
            look: row,
            output: { kind: 'garment', outputPath: row.outputPath, error: String(e) },
            error: String(e),
         };
     }
}

/**
 * Persist a live garment+transform into a TryOn row using the M2-3 composer
 * pipeline. Both the studio's `save & share` and the gallery's "re-export"
 * paths flow through this — one code path for both.
 */
export async function persistLook(
     {
       garment,
       bodyPath,
       transform,
       dims,
      }: {
      garment: { id: number; type: ItemCategory; name: string; imagePath: string; inWardrobe: boolean };
      bodyPath: string;
      transform: Transform;
      dims?: { w: number; h: number };
     },
): Promise<{ look: TryOn; garmentSkipped: boolean }> {
    const out = await exportTryOn(
         {
            bodyUri: bodyPath,
            garmentSource: garment.inWardrobe ? garment.imagePath : { uri: garment.imagePath },
            transform,
           },
     outputSize(dims),
     );
    if (out.error || !out.outputPath) throw new Error(out.error ?? 'export produced no image');

     let itemId: number;
    if (garment.inWardrobe) {
      itemId = garment.id;
    } else {
      const inserted = await r.insertItem({
        type: garment.type,
        name: garment.name,
        color: DEFAULT_COLOR,
        tags: ['catalog'],
        imagePath: garment.imagePath,
       });
      // #115: a failed copy aborts persistLook; the typed AppError propagates to
      // the caller (the studio's save handler surfaces it as an error notice).
      if (!inserted.ok) throw inserted.error;
      itemId = inserted.value.id;
     }
    const body = await r.insertBodyPhoto(bodyPath);
    if (!body.ok) throw body.error;
    const tryOn = await r.insertTryOn(body.value.id, itemId, serializeTransform(transform), out.outputPath);
    if (!tryOn.ok) throw tryOn.error;
    // #302: carry the non-fatal "garment skipped" signal from the export so the
    // studio can tell the user the look was saved WITHOUT the garment. The
    // persisted TryOn row and transform JSON are unchanged — this only rides
    // along beside them.
    return { look: tryOn.value, garmentSkipped: out.garmentSkipped === true };
}

/**
 * Delete a saved look: remove the TryOn row. Best-effort: the referenced Item
 * and BodyPhoto are *kept* (per M3-2 AC). No image GC for MVP; tracked as a
 * follow-up in the M3-2 issue.
 */
export async function deleteLook(
        id: number,
): Promise<void> {
    // #115: deleteTryOn returns a Result; re-throw the typed AppError so a failed
    // delete still surfaces to the caller's existing error handling.
    const res = await r.deleteTryOn(id);
    if (!res.ok) throw res.error;
}
