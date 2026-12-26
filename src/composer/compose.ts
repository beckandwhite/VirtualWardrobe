import type { Transform } from '../pose/types';

// Shared export plumbing for the composer: the export input/output types,
// garment-URI resolution, and `placeGarment` — the single place the garment
// transform math lives. export.ts's web renderer and the unit tests both call
// it, so renderer and tests cannot drift. Nothing here imports expo/react-native,
// so it stays testable without a real browser canvas.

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
// (x*w, y*h), rotate by `rotation` degrees, then paint a `side`-sized square
// centred on the origin through `paint`. The placement is bracketed in
// save/restore so the caller's canvas state is untouched. Both the web export
// renderer (export.ts) and the unit tests call this — the transform math lives
// here and nowhere else.
export function placeGarment(
    ctx: GarmentCanvasContext,
    transform: Transform,
    w: number,
    h: number,
    paint: (x: number, y: number, side: number) => void,
): void {
    const { x, y, scale, rotation } = transform;
    ctx.save();
    ctx.translate(x * w, y * h);
    ctx.rotate((rotation * Math.PI) / 180);
    const side = Math.max(w, h) * scale;
    paint(-side / 2, -side / 2, side);
    ctx.restore();
}
