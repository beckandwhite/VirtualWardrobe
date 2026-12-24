// #269: the studio skeleton projector is pure and name-addressed, so it is
// asserted here with exact pixel geometry — horizontal, vertical and diagonal
// segments, shuffled and missing joints, nonfinite inputs and stage resizing —
// without a renderer or a pose model.

import {
  projectSkeleton,
  SKELETON_EDGES,
  type SkeletonDot,
  type SkeletonSegment,
} from '@/studio/skeleton';
import type { Keypoint } from '@/pose';

// A full 17-joint COCO set (any order — the projector joins joints by name).
const ALL_JOINTS: readonly Keypoint[] = [
  { name: 'nose', x: 0.5, y: 0.1 },
  { name: 'left_eye', x: 0.47, y: 0.08 },
  { name: 'right_eye', x: 0.53, y: 0.08 },
  { name: 'left_ear', x: 0.44, y: 0.07 },
  { name: 'right_ear', x: 0.56, y: 0.07 },
  { name: 'left_shoulder', x: 0.35, y: 0.25 },
  { name: 'right_shoulder', x: 0.65, y: 0.25 },
  { name: 'left_elbow', x: 0.28, y: 0.45 },
  { name: 'right_elbow', x: 0.72, y: 0.45 },
  { name: 'left_wrist', x: 0.22, y: 0.62 },
  { name: 'right_wrist', x: 0.78, y: 0.62 },
  { name: 'left_hip', x: 0.42, y: 0.55 },
  { name: 'right_hip', x: 0.58, y: 0.55 },
  { name: 'left_knee', x: 0.4, y: 0.75 },
  { name: 'right_knee', x: 0.6, y: 0.75 },
  { name: 'left_ankle', x: 0.38, y: 0.95 },
  { name: 'right_ankle', x: 0.62, y: 0.95 },
];

// The exact segment keys the full joint set must produce, in edge-list order.
const EXPECTED_SEGMENT_KEYS = [
  'seg-left_shoulder-right_shoulder',
  'seg-left_shoulder-left_hip',
  'seg-right_shoulder-right_hip',
  'seg-left_hip-right_hip',
  'seg-left_shoulder-left_elbow',
  'seg-left_elbow-left_wrist',
  'seg-right_shoulder-right_elbow',
  'seg-right_elbow-right_wrist',
  'seg-left_hip-left_knee',
  'seg-left_knee-left_ankle',
  'seg-right_hip-right_knee',
  'seg-right_knee-right_ankle',
  'seg-nose-left_eye',
  'seg-left_eye-left_ear',
  'seg-nose-right_eye',
  'seg-right_eye-right_ear',
];

function segmentsByKey(
  segments: readonly SkeletonSegment[],
): Record<string, SkeletonSegment> {
  return Object.fromEntries(segments.map((s) => [s.key, s]));
}

function dotsByKey(dots: readonly SkeletonDot[]): Record<string, SkeletonDot> {
  return Object.fromEntries(dots.map((d) => [d.key, d]));
}

describe('projectSkeleton', () => {
  it('exposes exactly the sixteen named edges', () => {
    expect(SKELETON_EDGES).toEqual([
      ['left_shoulder', 'right_shoulder'],
      ['left_shoulder', 'left_hip'],
      ['right_shoulder', 'right_hip'],
      ['left_hip', 'right_hip'],
      ['left_shoulder', 'left_elbow'],
      ['left_elbow', 'left_wrist'],
      ['right_shoulder', 'right_elbow'],
      ['right_elbow', 'right_wrist'],
      ['left_hip', 'left_knee'],
      ['left_knee', 'left_ankle'],
      ['right_hip', 'right_knee'],
      ['right_knee', 'right_ankle'],
      ['nose', 'left_eye'],
      ['left_eye', 'left_ear'],
      ['nose', 'right_eye'],
      ['right_eye', 'right_ear'],
    ]);
  });

  it('projects a full joint set onto every named edge with name-derived keys', () => {
    const { segments, dots } = projectSkeleton(ALL_JOINTS, {
      w: 400,
      h: 800,
    });
    expect(segments.map((s) => s.key)).toEqual(EXPECTED_SEGMENT_KEYS);
    expect(dots.map((d) => d.key)).toEqual(
      ALL_JOINTS.map((k) => `dot-${k.name}`),
    );
  });

  it('projects a horizontal segment into centered stage pixels', () => {
    const { segments, dots } = projectSkeleton(
      [
        { name: 'left_shoulder', x: 0.25, y: 0.5 },
        { name: 'right_shoulder', x: 0.75, y: 0.5 },
      ],
      { w: 400, h: 800 },
    );
    // Endpoints (100, 400)–(300, 400): a 200px bar centred at (200, 400),
    // i.e. left = midX - width/2 and top = midY - 1 for the 2px height.
    expect(segments).toEqual([
      {
        key: 'seg-left_shoulder-right_shoulder',
        left: 100,
        top: 399,
        width: 200,
        angle: 0,
      },
    ]);
    expect(dots).toEqual([
      { key: 'dot-left_shoulder', left: 97, top: 397 },
      { key: 'dot-right_shoulder', left: 297, top: 397 },
    ]);
  });

  it('projects a vertical segment with a quarter-turn angle', () => {
    const { segments } = projectSkeleton(
      [
        { name: 'left_hip', x: 0.25, y: 0.25 },
        { name: 'left_knee', x: 0.25, y: 0.75 },
      ],
      { w: 400, h: 800 },
    );
    // Endpoints (100, 200)–(100, 600): atan2(+400, 0) is exactly π/2.
    expect(segments).toEqual([
      {
        key: 'seg-left_hip-left_knee',
        left: -100,
        top: 399,
        width: 400,
        angle: Math.PI / 2,
      },
    ]);
  });

  it('projects a diagonal segment from pixel deltas', () => {
    const { segments } = projectSkeleton(
      [
        { name: 'left_shoulder', x: 0.125, y: 0.125 },
        { name: 'left_elbow', x: 0.5, y: 0.625 },
      ],
      { w: 400, h: 400 },
    );
    expect(segments).toHaveLength(1);
    const [segment] = segments;
    // Endpoints (50, 50)–(200, 250): a 3-4-5 triangle scaled by 50.
    expect(segment.key).toBe('seg-left_shoulder-left_elbow');
    expect(segment.left).toBe(0);
    expect(segment.top).toBe(149);
    expect(segment.width).toBe(250);
    expect(segment.angle).toBeCloseTo(0.9272952180016122, 12);
  });

  it('joins joints by name so shuffled input yields identical segments and dots', () => {
    const dims = { w: 400, h: 800 };
    const ordered = projectSkeleton(ALL_JOINTS, dims);
    const shuffled = projectSkeleton([...ALL_JOINTS].reverse(), dims);
    expect(shuffled.segments.map((s) => s.key)).toEqual(
      ordered.segments.map((s) => s.key),
    );
    expect(segmentsByKey(shuffled.segments)).toEqual(
      segmentsByKey(ordered.segments),
    );
    expect(dotsByKey(shuffled.dots)).toEqual(dotsByKey(ordered.dots));
  });

  it('omits only edges incident to missing joints', () => {
    const dims = { w: 400, h: 800 };
    // A lone shoulder pair plus a joint with no edges (nose without eyes).
    const partial = projectSkeleton(
      [
        { name: 'left_shoulder', x: 0.25, y: 0.5 },
        { name: 'right_shoulder', x: 0.75, y: 0.5 },
        { name: 'nose', x: 0.5, y: 0.1 },
      ],
      dims,
    );
    expect(partial.segments.map((s) => s.key)).toEqual([
      'seg-left_shoulder-right_shoulder',
    ]);
    expect(partial.dots).toHaveLength(3);

    // Dropping one joint from the full set removes exactly its incident edges
    // and leaves every other key untouched (keys are names, not positions).
    const withoutElbow = projectSkeleton(
      ALL_JOINTS.filter((k) => k.name !== 'right_elbow'),
      dims,
    );
    expect(withoutElbow.segments).toHaveLength(14);
    const fullKeys = new Set(EXPECTED_SEGMENT_KEYS);
    const remaining = new Set(withoutElbow.segments.map((s) => s.key));
    for (const key of remaining) {
      expect(fullKeys.has(key)).toBe(true);
    }
    expect(remaining.has('seg-right_shoulder-right_elbow')).toBe(false);
    expect(remaining.has('seg-right_elbow-right_wrist')).toBe(false);
  });

  it('skips nonfinite points', () => {
    const { segments, dots } = projectSkeleton(
      [
        { name: 'left_shoulder', x: Number.NaN, y: 0.5 },
        { name: 'right_shoulder', x: 0.75, y: 0.5 },
        { name: 'nose', x: 0.5, y: Number.POSITIVE_INFINITY },
        { name: 'left_hip', x: 0.4, y: Number.NEGATIVE_INFINITY },
      ],
      { w: 400, h: 800 },
    );
    expect(segments).toEqual([]);
    expect(dots).toEqual([
      { key: 'dot-right_shoulder', left: 297, top: 397 },
    ]);
  });

  it('returns empty geometry for zero or nonfinite stage dimensions', () => {
    const points: readonly Keypoint[] = [
      { name: 'left_shoulder', x: 0.25, y: 0.5 },
      { name: 'right_shoulder', x: 0.75, y: 0.5 },
    ];
    const empty = { segments: [], dots: [] };
    expect(projectSkeleton(points, { w: 0, h: 0 })).toEqual(empty);
    expect(
      projectSkeleton(points, { w: Number.NaN, h: 800 }),
    ).toEqual(empty);
    expect(
      projectSkeleton(points, { w: 400, h: Number.POSITIVE_INFINITY }),
    ).toEqual(empty);
    expect(projectSkeleton(points, { w: -400, h: 800 })).toEqual(empty);
  });

  it('rescales geometry when the stage resizes', () => {
    const points: readonly Keypoint[] = [
      { name: 'left_shoulder', x: 0.25, y: 0.5 },
      { name: 'right_shoulder', x: 0.75, y: 0.5 },
    ];
    const small = projectSkeleton(points, { w: 200, h: 400 });
    expect(small.segments).toEqual([
      {
        key: 'seg-left_shoulder-right_shoulder',
        left: 50,
        top: 199,
        width: 100,
        angle: 0,
      },
    ]);
    const large = projectSkeleton(points, { w: 400, h: 800 });
    expect(large.segments).toEqual([
      {
        key: 'seg-left_shoulder-right_shoulder',
        left: 100,
        top: 399,
        width: 200,
        angle: 0,
      },
    ]);
    // The 1px half-height offset is stage-invariant: top₂ = 2·top₁ + 1.
    const [smallSegment] = small.segments;
    const [largeSegment] = large.segments;
    expect(largeSegment.top).toBe(smallSegment.top * 2 + 1);
  });
});