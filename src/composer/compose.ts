import type { Transform } from '../pose/types';
import { garmentPlacement, type Size } from './geometry';

// Shared export plumbing for the composer: the export input/output types,
// garment-URI resolution, and `placeGarment` — the canvas side of the garment
// transform. The geometry itself (contain-fit rectangle, scale, rotation) lives in
// geometry.ts and is consumed by the studio preview as well, so preview and export
// cannot drift. Nothing here imports expo/react-native, so it stays testable
// without a real browser canvas.

export interface ExportInput {
    bodyUri: string;
       // Either a string path/uri, a native asset handle (number), an ImageURISource
       // object, or an array of them (RN ImageSourcePropType).
    garmentSource: string | number | { uri?: string } | (string | number | { uri?: string })[] | null;
    transform: Transform;
}

export interface ExportOutput {
    outputPath: string;
    kind: 'composite' | 'garment';
    error?: string;
    // #302: non-fatal degradation signal. True when the garment layer was NOT
    // drawn even though a real garment URI was supplied (the image failed to
    // load or loaded with unusable dimensions), so the composite is body-only.
    // Never set for the catalog://placeholder / null-URI case — there the
    // absence of a garment is expected, not a failure. The studio surfaces this
    // as an informational notice after saving; it must NOT block Save.
    garmentSkipped?: boolean;
}

const CATALOG_PREFIX = 'catalog://';
const CATALOG_PLACEHOLDER = 'catalog://placeholder';

// Resolve a garment source to a real image URI, or null for a pure placeholder
// (the studio's CATALOG_PLACEHOLDER). Kept here so native export and the UI
// resolve "real vs placeholder" the same way.
export function resolveGarmentUri(
    source: ExportInput['garmentSource'],
): string | null {
    if (source == null) return null;
         // Unwrap an RN image-array source to its first entry.
    const first: string | number | { uri?: string } | undefined = Array.isArray(source)
         ? source[0]
         : source;
    if (first == null) return null;
    const raw = typeof first === 'object' ? first.uri : String(first);
    if (typeof raw !== 'string') return null;
    if (raw === CATALOG_PLACEHOLDER || raw.startsWith(CATALOG_PREFIX)) return null;
    return raw;
}

// The slice of a 2D-canvas context that `placeGarment` needs. Structural, so a
// real CanvasRenderingContext2D satisfies it without a cast — and a test can
// stub it.
export interface GarmentCanvasContext {
    save: () => void;
    restore: () => void;
    translate: (x: number, y: number) => void;
    rotate: (r: number) => void;
}

// Place a garment on a 2D canvas from a normalized 0..1 Transform: translate to
// the garment centre (x*w, y*h), rotate by `rotation` degrees, then paint the
// contain-fitted garment — its intrinsic aspect ratio fitted into the `stage`
// frame and multiplied by `scale` once — centred on the origin through `paint`.
// The placement is bracketed in save/restore so the caller's canvas state is
// untouched. Returns false (and touches nothing) when the stage, garment size or
// transform is unusable, so a bad dimension never reaches the canvas as NaN.
export function placeGarment(
    ctx: GarmentCanvasContext,
    transform: Transform,
    stage: Size,
    garment: Size,
    paint: (x: number, y: number, w: number, h: number) => void,
): boolean {
    const placement = garmentPlacement(transform, garment, stage);
    if (!placement) return false;
    ctx.save();
    ctx.translate(placement.cx, placement.cy);
    ctx.rotate((placement.rotation * Math.PI) / 180);
    paint(-placement.w / 2, -placement.h / 2, placement.w, placement.h);
    ctx.restore();
    return true;
}
