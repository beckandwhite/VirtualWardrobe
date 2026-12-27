import { r, type Item } from '@/store';
import { AppError, fail, toAppError, type Result } from '@/store/result';
import { log } from '@/log';
import { resolveReviewChoice, type CutoutReview, type ReviewChoice } from './processCapture';
import { discardImage } from './discardImage';
import { buildDraftFromCapture } from './draft';
import type { CaptureSource } from './useCapture';

// #267: commit a capture review — persist first, clean up second. The chosen
// image is saved via `r.insertItem`; only a successful insert transfers image
// ownership to the item and permits best-effort destruction of the distinct
// unchosen image (D57.1). On a failed Result or a thrown insert nothing is
// deleted or revoked, so the review stays retryable. Not atomic across SQLite
// and the filesystem: a process kill after insert can leave an extra unchosen
// file, which is preferable to deleting the only retryable original.
//
// `source` and `hint` are passed explicitly so the caller commits the values
// captured for this review, not UI state that may change mid-await.
export async function commitReview(
   review: CutoutReview,
   choice: ReviewChoice,
   source: CaptureSource,
   hint: string,
): Promise<Result<Item>> {
   const { keptUri, discardUri } = resolveReviewChoice(review, choice);
   const draft = buildDraftFromCapture({ uri: keptUri, source }, hint);
   if (!draft) {
      return fail(new AppError('CAPTURE_SAVE', 'commitReview: no draft to save'));
   }

   let res: Result<Item>;
   try {
      res = await r.insertItem(draft);
   } catch (e) {
      return fail(toAppError(e, 'CAPTURE_SAVE'));
   }
   if (!res.ok) return res;

   // Persisted: the unchosen image is now safe to drop. discardImage is already
   // best-effort; the guard keeps an unexpected throw from undoing the success.
   if (discardUri) {
      try {
         discardImage(discardUri);
      } catch (e) {
         log.warn('capture', 'cleanup after save failed (ignored)', e);
      }
   }
   return res;
}
