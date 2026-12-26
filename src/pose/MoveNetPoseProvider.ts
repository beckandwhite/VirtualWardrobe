import type { Keypoint } from './types';
import type { PoseProvider } from './PoseProvider';
import { loadPoseDetector, PoseUnavailable, type PoseDetectorLike } from './poseLoader';
import { mapKeypoints, normalizeKeypointCoords, type RawKeypoint } from './keypoints';

// Web MoveNet pose provider. Wraps the cached detector; `estimate` returns
// normalized 0..1 keypoints that feed `computeGarmentBox` (M0-2) directly, or
// throws (`PoseUnavailable`) so the studio's `safeEstimate` falls back to the
// manual path.
//
// The detector reports keypoints in the image's *pixel* space (pose-detection
// multiplies its normalized output by the image width/height before returning
// them), so this adapter is the boundary that converts pixels back to the
// normalized 0..1 image space the PoseProvider contract promises — exactly
// once, against the decoded image's intrinsic dimensions.
//
// ADR-004: the model bytes are a bundled asset (see `MOVENET_MODEL_URL` in
// poseLoader), so after a one-time vendor (`npm run fetch:pose`) inference is
// network-free at runtime.
export class MoveNetPoseProvider implements PoseProvider {
   readonly name = 'movenet-web';
   private detector: PoseDetectorLike | null = null;

   // Optional pre-loaded detector (test seam); otherwise lazily loaded.
   constructor(detector?: PoseDetectorLike) {
      this.detector = detector ?? null;
       }

   async estimate(image: string): Promise<Keypoint[]> {
      if(!this.detector) this.detector = await loadPoseDetector();

        // pose-detection consumes a decodable image on web. A bare string is the
        // body URI the studio passes; turn it into an HTMLImageElement so the
        // model sees pixels. `Image` only exists in the web runtime — guarded.
      const source = await toDecodableSource(image);
      const poses = await this.detector.estimatePoses(source);
      if(!poses.length) return [];

        // The detector's coordinates are pixels relative to the decoded image;
        // the PoseProvider contract is normalized 0..1 image space. Normalize
        // exactly once here, against the image's intrinsic dimensions (never the
        // rendered CSS size). A source without usable intrinsic dimensions
        // rejects so `safeEstimate` degrades to manual instead of emitting
        // unusable geometry.
      const size = requireIntrinsicSize(source);
        // MoveNet single-pose returns one pose with 17 COCO keypoints in a fixed
        // order; normalize pixels -> 0..1, then map names + confidence.
      return mapKeypoints(
         normalizeKeypointCoords(
            poses[0].keypoints as unknown as RawKeypoint[],
            size.width,
            size.height,
         ),
      );
        }

     /** Drop the detector reference so the model can be GC'd on unmount. */
   reset(): void {
      this.detector = null;
        }
    }

// Read the intrinsic pixel size off a decoded image source: `naturalWidth` /
// `naturalHeight` are the image's real pixel dimensions, not its rendered CSS
// size. Returns null when the source is not a decoded image (e.g. the non-DOM
// string passthrough) or lacks numeric intrinsic dimensions.
function intrinsicSizeOf(source: unknown): { width: number; height: number } | null {
   if(typeof source !== 'object' || source === null) return null;
   const { naturalWidth, naturalHeight } = source as {
      naturalWidth?: unknown;
      naturalHeight?: unknown;
   };
   if(typeof naturalWidth !== 'number' || typeof naturalHeight !== 'number') return null;
   return { width: naturalWidth, height: naturalHeight };
}

// Intrinsic size or fail: zero, missing, or non-finite dimensions reject so the
// studio's `safeEstimate` degrades to manual instead of emitting unusable
// geometry. Dimensions are never invented (no defaulting to 1x1) and a string
// input is never normalized as if it had pixels.
function requireIntrinsicSize(source: unknown): { width: number; height: number } {
   const size = intrinsicSizeOf(source);
   if(
      !size ||
      !Number.isFinite(size.width) ||
      !Number.isFinite(size.height) ||
      size.width <= 0 ||
      size.height <= 0
   ) {
      throw new PoseUnavailable(
         size
            ? `invalid intrinsic image dimensions: ${size.width}x${size.height}`
            : 'pose input has no intrinsic image dimensions (not a decoded image)',
      );
   }
   return size;
}

// Turn a body-photo URI into something pose-detection can read on web. A string
// becomes a decoded HTMLImageElement; an already-decodable object (e.g. a test
// stub) passes through. In a non-DOM runtime (it should never be reached) it
// resolves to the raw string so the load path is still exercisable.
async function toDecodableSource(image: string): Promise<unknown> {
   const g = globalThis as { Image?: new () => HTMLImageElement };
   if(typeof g.Image === 'undefined') return image;
   const img = new g.Image() as unknown as HTMLImageElement;
   img.crossOrigin = 'anonymous';
   await new Promise((resolve, reject) => {
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(e instanceof Error ? e : new Error('image load failed'));
      img.src = image;
       });
   return img;
}
