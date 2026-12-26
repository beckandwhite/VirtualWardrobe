import { mapKeypoints, normalizeKeypointCoords, COCO_KEYPOINT_NAMES, type RawKeypoint } from '../../src/pose/keypoints';
import { MoveNetPoseProvider } from '../../src/pose/MoveNetPoseProvider';
import { computeGarmentBox } from '../../src/composer';
import type { PoseDetectorLike } from '../../src/pose/poseLoader';

// A raw single-pose output: 17 COCO keypoints in order, all high confidence,
// in normalized 0..1 image space. This is the shape `mapKeypoints` / the
// composer consume; the detector itself reports pixels (see `pixelPose`).
function rawPose(overrides: Partial<RawKeypoint> = {}): RawKeypoint[] {
   return COCO_KEYPOINT_NAMES.map((_, i) => ({
      x: 0.5,
      y: i * (1 / COCO_KEYPOINT_NAMES.length),
      score: 0.9,
        ...overrides,
       }));
}

describe('mapKeypoints', () => {
   it('names positional COCO output and keeps normalized coords', () => {
      const out = mapKeypoints(rawPose());
      expect(out).toHaveLength(17);
       // Index 0 is 'nose', 16 is 'right_ankle' — the fixed COCO ordering.
      expect(out[0].name).toBe('nose');
      expect(out[5].name).toBe('left_shoulder');
      expect(out[16].name).toBe('right_ankle');
       // Coordinates pass through untouched — unit conversion is
       // normalizeKeypointCoords' job, composed by the provider.
      expect(out.every((k) => k.x >= 0 && k.x <= 1 && k.y >= 0 && k.y <= 1)).toBe(true);
   });

   it('drops keypoints below the confidence floor', () => {
      const raw = rawPose({ score: 0.1 }); // all below 0.3
      expect(mapKeypoints(raw)).toHaveLength(0);
       const mixed = rawPose({ score: 0.5 });
      mixed[3] = { ...mixed[3], score: 0.1 };
      expect(mapKeypoints(mixed)).toHaveLength(16);
       });

   it('falls back to the numeric index when an out-of-range keypoint appears', () => {
      const raw = [
          ...rawPose(),
          { x: 0.5, y: 0.5, score: 1 },
          { x: 0.5, y: 0.5, score: 1 },
          ];
      const out = mapKeypoints(raw);
      expect(out).toHaveLength(19);
       expect(out[17].name).toBe('17');
       expect(out[18].name).toBe('18');
        });
});

describe('normalizeKeypointCoords', () => {
   it('divides pixel coordinates by the intrinsic dimensions', () => {
      const out = normalizeKeypointCoords([{ x: 320, y: 480, score: 1 }], 640, 960);
      expect(out).toHaveLength(1);
      expect(out[0].x).toBe(0.5);
      expect(out[0].y).toBe(0.5);
      expect(out[0].score).toBe(1);
   });

   it('normalizes the same relative position identically across image sizes', () => {
      // (320,480) on 640×960 and (480,320) on 960×640 are the same relative
      // position — both must normalize to (0.5,0.5).
      const portrait = normalizeKeypointCoords([{ x: 320, y: 480, score: 1 }], 640, 960);
      const landscape = normalizeKeypointCoords([{ x: 480, y: 320, score: 1 }], 960, 640);
      expect(portrait[0].x).toBe(landscape[0].x);
      expect(portrait[0].y).toBe(landscape[0].y);
      expect(portrait[0].x).toBe(0.5);
      expect(portrait[0].y).toBe(0.5);
   });

   it('clamps out-of-range coordinates into 0..1', () => {
      const out = normalizeKeypointCoords([{ x: -100, y: 2000, score: 1 }], 640, 960);
      expect(out[0].x).toBe(0);
      expect(out[0].y).toBe(1);
   });

   it('drops non-finite coordinates so every retained point is finite', () => {
      const out = normalizeKeypointCoords(
          [
              { x: Number.NaN, y: 480, score: 1 },
              { x: 320, y: Number.POSITIVE_INFINITY, score: 1 },
              { x: 320, y: 480, score: 1 },
          ],
          640,
          960,
      );
      expect(out).toHaveLength(1);
      expect(out[0].x).toBe(0.5);
      expect(out[0].y).toBe(0.5);
      expect(Number.isFinite(out[0].x) && Number.isFinite(out[0].y)).toBe(true);
   });

   it('throws on zero, missing, or non-finite dimensions', () => {
      const raw = [{ x: 320, y: 480, score: 1 }];
      expect(() => normalizeKeypointCoords(raw, 0, 960)).toThrow();
      expect(() => normalizeKeypointCoords(raw, 640, 0)).toThrow();
      expect(() => normalizeKeypointCoords(raw, -640, 960)).toThrow();
      expect(() => normalizeKeypointCoords(raw, Number.NaN, 960)).toThrow();
      expect(() => normalizeKeypointCoords(raw, 640, Number.POSITIVE_INFINITY)).toThrow();
      const missing = undefined as unknown as number;
      expect(() => normalizeKeypointCoords(raw, missing, 960)).toThrow();
      expect(() => normalizeKeypointCoords(raw, 640, missing)).toThrow();
   });
});

// End-to-end: a pixel-output detector fake (no TensorFlow, no network) flows
// through the provider's normalization + mapping into computeGarmentBox — the
// decoded-image fake supplies the intrinsic dimensions the detector's pixel
// coordinates are relative to, proving the provider's output is drop-in for
// the existing composer with no changes to its input contract.
function fakeDetector(poses: { keypoints: RawKeypoint[]}[]): PoseDetectorLike {
   return {
      async estimatePoses() {
          return poses;
      },
      };
}

// What @tensorflow-models/pose-detection emits: the normalized fixture points
// multiplied into the image's pixel space.
function pixelPose(width: number, height: number): RawKeypoint[] {
   return rawPose().map((kp) => ({ ...kp, x: kp.x * width, y: kp.y * height }));
}

// A decoded-image fake: naturalWidth / naturalHeight are the intrinsic pixel
// dimensions the provider normalizes against (never the rendered CSS size).
function installFakeImage(width: number, height: number): void {
   globalThis.Image = class {
      crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      naturalWidth = width;
      naturalHeight = height;
      private _src = '';
      set src(val: string) {
         this._src = val;
         setTimeout(() => this.onload?.(), 0);
      }
      get src() {
         return this._src;
      }
   } as any;
}

describe('MoveNetPoseProvider → computeGarmentBox', () => {
   let originalImage: any;

   beforeAll(() => {
      originalImage = globalThis.Image;
   })

   afterEach(() => {
      globalThis.Image = originalImage;
   })

   it('maps a detected pose into an auto-box the composer consumes', async () => {
      installFakeImage(640, 960);
      const detector = fakeDetector([{ keypoints: pixelPose(640, 960) }]);
      const provider = new MoveNetPoseProvider(detector);
      const kps = await provider.estimate('body://photo');
      expect(kps.length).toBeGreaterThan(0);
       // A top needs shoulder + hip context; the fixture has both.
      const t = computeGarmentBox(kps, 'top');
      expect(t).not.toBeNull();
      expect(t!.x).toBeGreaterThanOrEqual(0);
      expect(t!.x).toBeLessThanOrEqual(1);
       });

   it('returns no keypoints when the pose is empty', async () => {
      const provider = new MoveNetPoseProvider(fakeDetector([]));
      expect(await provider.estimate('body://blank')).toEqual([]);
        });
});