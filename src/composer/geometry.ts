import type { Transform } from '../pose/types';

// Framework-free garment geometry shared by the studio preview and the web
// exporter (#263). Nothing here imports react-native / expo, so both renderers
// and the unit tests consume the exact same math.
//
// Contract: a Transform is a normalized stage centre (x, y in 0..1), a uniform
// scale, a rotation in degrees and an opacity. The garment keeps its intrinsic
// aspect ratio: it is contain-fitted (centred, unscaled) into the stage, then
// moved so its centre sits on the Transform centre, scaled once and rotated once
// about that centre.

export interface Size {
    w: number;
    h: number;
}

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

// Export canvas floor: the output is at least this large, grown by ONE uniform
// factor so the stage aspect ratio survives.
export const OUTPUT_MIN_W = 720;
export const OUTPUT_MIN_H = 960;

// True when both sides are finite and strictly positive — the only sizes the
// geometry will accept, so a bad dimension can never produce NaN styles/draws.
export function isUsableSize(size: Size | null | undefined): size is Size {
    return (
        !!size &&
        Number.isFinite(size.w) &&
        Number.isFinite(size.h) &&
        size.w > 0 &&
        size.h > 0
    );
}

// The centred, unscaled contain-fit rectangle of `source` inside `stage`, in the
// stage's own coordinate frame. Null when either size is unusable.
export function containFit(source: Size | null | undefined, stage: Size | null | undefined): Rect | null {
    if (!isUsableSize(source) || !isUsableSize(stage)) return null;
    const fit = Math.min(stage.w / source.w, stage.h / source.h);
    const w = source.w * fit;
    const h = source.h * fit;
    return { x: (stage.w - w) / 2, y: (stage.h - h) / 2, w, h };
}

// Export canvas size for a stage: one uniform factor max(1, 720/w, 960/h) with
// integer rounding, so stage and output aspect ratios differ by at most a pixel
// of rounding. Unknown / zero / non-finite stage dimensions use 720×960.
export function outputSize(stage?: Size | null): Size {
    if (!isUsableSize(stage)) return { w: OUTPUT_MIN_W, h: OUTPUT_MIN_H };
    const factor = Math.max(1, OUTPUT_MIN_W / stage.w, OUTPUT_MIN_H / stage.h);
    return { w: Math.round(stage.w * factor), h: Math.round(stage.h * factor) };
}

// Where a garment ends up in a `stage`-sized frame: centre, scaled size and
// rotation. The preview layer and the canvas both realise exactly this.
export interface GarmentPlacement {
    cx: number;
    cy: number;
    w: number;
    h: number;
    rotation: number; // degrees
}

export function garmentPlacement(
    transform: Pick<Transform, 'x' | 'y' | 'scale' | 'rotation'>,
    source: Size | null | undefined,
    stage: Size | null | undefined,
): GarmentPlacement | null {
    const fit = containFit(source, stage);
    if (!fit || !isUsableSize(stage)) return null;
    const { x, y, scale, rotation } = transform;
    if (![x, y, scale, rotation].every(Number.isFinite)) return null;
    return {
        cx: x * stage.w,
        cy: y * stage.h,
        w: fit.w * scale,
        h: fit.h * scale,
        rotation,
    };
}
