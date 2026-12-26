// Pure skeleton projector for the studio overlay.
//
// Consumes named normalized keypoints (the provider-independent `Keypoint`
// contract) plus the measured stage dimensions and joins joints by *name*,
// never by array position: `mapKeypoints` drops low-confidence detections and
// providers may emit joints in any order, so positional addressing would
// connect unrelated body parts whenever the filtered array shifts.
//
// Every primitive is projected into stage pixels once (`x*width`, `y*height`)
// so dots and segments share a single coordinate space. Segments are anchored
// at their midpoint (`left = midX - width/2`, `top = midY - 1` for the 2px
// bar) so the RN View renderer's default center-origin rotation keeps the
// endpoints stable while the stage resizes.
//
// Pure and dependency-free (type-only import): unit-tests in node without a
// rendering or pose-model dependency.

import type { Keypoint } from '@/pose';

// One named edge per segment. The order within a pair defines the A→B
// direction used for the segment angle.
export const SKELETON_EDGES = [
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
] as const;

// The studio renders segments as 2px-high bars and joints as 6px dots; the
// projector bakes in the centering offsets so the screen can place the
// returned pixel values directly.
const SEGMENT_HEIGHT = 2;
const DOT_RADIUS = 3;

export interface SkeletonSegment {
  key: string;
  left: number;
  top: number;
  width: number;
  angle: number;
}

export interface SkeletonDot {
  key: string;
  left: number;
  top: number;
}

export interface SkeletonProjection {
  segments: SkeletonSegment[];
  dots: SkeletonDot[];
}

// Project named normalized keypoints into stage-pixel dots and center-anchored
// segments. Nonfinite points are skipped (they drive neither dots nor edges),
// so missing joints omit only their incident edges. Zero or nonfinite stage
// dimensions produce empty geometry.
export function projectSkeleton(
  points: readonly Keypoint[],
  dims: { w: number; h: number },
): SkeletonProjection {
  if (
    !Number.isFinite(dims.w) ||
    !Number.isFinite(dims.h) ||
    dims.w <= 0 ||
    dims.h <= 0
  ) {
    return { segments: [], dots: [] };
  }

  // Join by name so shuffling or filtering the input cannot rewire topology.
  const joints = new Map<string, { x: number; y: number }>();
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    joints.set(String(point.name), { x: point.x, y: point.y });
  }

  const dots: SkeletonDot[] = [];
  for (const [name, joint] of joints) {
    dots.push({
      key: `dot-${name}`,
      left: joint.x * dims.w - DOT_RADIUS,
      top: joint.y * dims.h - DOT_RADIUS,
    });
  }

  const segments: SkeletonSegment[] = [];
  for (const [a, b] of SKELETON_EDGES) {
    const first = joints.get(a);
    const second = joints.get(b);
    if (!first || !second) continue;
    const ax = first.x * dims.w;
    const ay = first.y * dims.h;
    const bx = second.x * dims.w;
    const by = second.y * dims.h;
    const dx = bx - ax;
    const dy = by - ay;
    const width = Math.hypot(dx, dy);
    segments.push({
      key: `seg-${a}-${b}`,
      left: (ax + bx) / 2 - width / 2,
      top: (ay + by) / 2 - SEGMENT_HEIGHT / 2,
      width,
      angle: Math.atan2(dy, dx),
    });
  }

  return { segments, dots };
}