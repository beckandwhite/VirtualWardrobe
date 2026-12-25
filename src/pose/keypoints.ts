import type { Keypoint } from './types';

// MoveNet (and pose-detection in general) emits 17 COCO keypoints in a fixed
// order. The studio's computeGarmentBox looks up keypoints by *name*, so we map
// the positional output of the model to the named `Keypoint` shape the pure
// composer consumes. Kept as a pure function so it unit-tests in node.
// Order per @tensorflow-models/pose-detection `COCO_KEYPOINTS` and tfhub MoveNet.
export const COCO_KEYPOINT_NAMES = [
   'nose',
   'left_eye',
   'right_eye',
   'left_ear',
   'right_ear',
   'left_shoulder',
   'right_shoulder',
   'left_elbow',
   'right_elbow',
   'left_wrist',
   'right_wrist',
   'left_hip',
   'right_hip',
   'left_knee',
   'right_knee',
   'left_ankle',
   'right_ankle',
] as const;

// The minimal shape of a raw pose-detection keypoint we rely on. We avoid
// importing the model's own types here to keep this module dependency-free.
export interface RawKeypoint {
   x: number;
   y: number;
   score?: number;
}

// Map an ordered raw keypoint array to our named, normalized `Keypoint[]`.
// Out-of-range indices fall back to the numeric index so nothing is silently
// dropped. `score < minScore` keypoints are dropped (the model's own confidence
// filter) so weak detections don't drive the auto-box. Coordinates are passed
// through untouched — this function neither assumes nor converts their unit;
// pixel normalization is `normalizeKeypointCoords`' job, composed by the caller.
export function mapKeypoints(raw: RawKeypoint[], minScore = 0.3): Keypoint[] {
   return raw
    .map((kp, i) => {
       const name: string = i < COCO_KEYPOINT_NAMES.length ? COCO_KEYPOINT_NAMES[i] : String(i);
       return { name, x: kp.x, y: kp.y, score: kp.score };
       })
    .filter((k) => (k.score ?? 1) >= minScore);
}

// Convert detector pixel coordinates to the normalized 0..1 image space the
// PoseProvider contract promises. This runs exactly once, at the web adapter
// boundary, against the decoded image's *intrinsic* dimensions — values are
// never guessed to be pixels from their magnitude. `width` / `height` must be
// positive finite numbers; zero, missing, or non-finite dimensions throw so the
// caller's `safeEstimate` path degrades to manual instead of emitting unusable
// geometry (no invented dimensions, no string-input normalization).
//
// Each coordinate is divided by its dimension and clamped to 0..1; keypoints
// whose raw coordinates are not finite are dropped, so every retained point is
// finite. Name + confidence mapping stays in `mapKeypoints`, which the caller
// composes on top of this.
export function normalizeKeypointCoords(
   raw: RawKeypoint[],
   width: number,
   height: number,
): RawKeypoint[] {
   if(!isUsableDimension(width) || !isUsableDimension(height)) {
      throw new Error(
         `invalid image dimensions for keypoint normalization: ${String(width)}x${String(height)}`,
      );
   }
   return raw
    .filter((kp) => Number.isFinite(kp.x) && Number.isFinite(kp.y))
    .map((kp) => ({
       x: clampUnit(kp.x / width),
       y: clampUnit(kp.y / height),
       score: kp.score,
       }));
}

function isUsableDimension(dimension: number): boolean {
   return typeof dimension === 'number' && Number.isFinite(dimension) && dimension > 0;
}

function clampUnit(value: number): number {
   return Math.min(1, Math.max(0, value));
}
