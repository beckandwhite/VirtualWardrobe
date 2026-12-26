import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { downloadDataUri, exportTryOn } from '../../src/composer/export';
import { log } from '../../src/log';
import type { ExportInput } from '../../src/composer/compose';
import { containFit, outputSize, type Size } from '../../src/composer/geometry';

// Platform export layer (src/composer/export.ts). export.test.ts covers the pure
// compose.ts core; this file drives the real export.ts so the web canvas composite
// (contain-fit body + transformed garment), the native expo-image-manipulator
// degradation, and the graceful-degradation catches are all exercised. The DOM is
// stubbed via a recording canvas + a controllable window.Image; react-native and
// expo-image-manipulator are mocked at the module boundary.

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('expo-image-manipulator', () => ({
    manipulateAsync: jest.fn(),
    SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
}));

const mockPlatform = Platform as { OS: string };
const mockManipulate = manipulateAsync as jest.MockedFunction<typeof manipulateAsync>;

const BODY = 'body://photo';
const GARMENT = 'assets://shirt.png';
const PLACEHOLDER = 'catalog://placeholder';
const W = 720;
const H = 960;
const TRANSFORM: ExportInput['transform'] = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 };

// --- controllable window.Image stub -------------------------------------------
// loadImage() assigns onload/onerror and then sets src; the src setter runs the
// outcome configured here so a test can make any URI load or fail on demand.
interface ImageLoadOutcome {
    ok: boolean;
    width?: number;
    height?: number;
}
let imageLoad: (src: string) => ImageLoadOutcome = () => ({ ok: true, width: 360, height: 240 });

class StubImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    width = 0;
    height = 0;
    private _src = '';

    set src(value: string) {
        this._src = value;
        const outcome = imageLoad(value);
        if (outcome.ok) {
            this.width = outcome.width ?? 0;
            this.height = outcome.height ?? 0;
            this.onload?.();
        } else {
            this.onerror?.();
        }
    }

    get src(): string {
        return this._src;
    }
}

// --- recording canvas + document stub -----------------------------------------
interface CanvasCall {
    type: string;
    args: unknown[];
}
let canvasCalls: CanvasCall[] = [];
let anchorStubs: { href: string; download: string; click: jest.Mock }[] = [];
let contextAvailable = true;

function installDom(): void {
    canvasCalls = [];
    anchorStubs = [];
    const ctx: Record<string, unknown> = {
        save: () => canvasCalls.push({ type: 'save', args: [] }),
        restore: () => canvasCalls.push({ type: 'restore', args: [] }),
        translate: (x: number, y: number) => canvasCalls.push({ type: 'translate', args: [x, y] }),
        rotate: (r: number) => canvasCalls.push({ type: 'rotate', args: [r] }),
        drawImage: (...args: unknown[]) => canvasCalls.push({ type: 'drawImage', args }),
        fillRect: (x: number, y: number, w: number, h: number) =>
            canvasCalls.push({ type: 'fillRect', args: [x, y, w, h] }),
        imageSmoothingEnabled: true,
    };
    // Record fillStyle / globalAlpha assignments so the grey fallback and the
    // garment opacity can be asserted.
    let fillStyle = '';
    let globalAlpha = 1;
    Object.defineProperties(ctx, {
        fillStyle: {
            get: () => fillStyle,
            set: (v: unknown) => {
                fillStyle = typeof v === 'string' ? v : String(v);
                canvasCalls.push({ type: 'fillStyle', args: [fillStyle] });
            },
        },
        globalAlpha: {
            get: () => globalAlpha,
            set: (v: unknown) => {
                globalAlpha = typeof v === 'number' ? v : Number(v);
                canvasCalls.push({ type: 'globalAlpha', args: [globalAlpha] });
            },
        },
    });
    const canvas = {
        width: 0,
        height: 0,
        getContext: (_kind: string) => (contextAvailable ? ctx : null),
        toDataURL: (type?: string, quality?: number) => {
            canvasCalls.push({ type: 'toDataURL', args: [type, quality] });
            return 'data:image/jpeg;base64,STUB';
        },
    };
    const g = globalThis as unknown as { window?: unknown; document?: unknown };
    g.window = { Image: StubImage };
    g.document = {
        createElement: (tag: string) => {
            if (tag === 'canvas') return canvas;
            if (tag === 'a') {
                const anchor = { href: '', download: '', click: jest.fn() };
                anchorStubs.push(anchor);
                return anchor;
            }
            return {};
        },
    };
}

let warnSpy: jest.SpyInstance;

beforeEach(() => {
    mockPlatform.OS = 'web';
    mockManipulate.mockReset();
    imageLoad = () => ({ ok: true, width: 360, height: 240 });
    contextAvailable = true;
    installDom();
    warnSpy = jest.spyOn(log, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('exportTryOn — web composite', () => {
    it('composites body and garment onto a JPEG data URI', async () => {
        imageLoad = (src) =>
            src === BODY ? { ok: true, width: 360, height: 240 } : { ok: true, width: 50, height: 50 };
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: GARMENT, transform: TRANSFORM });

        expect(out.kind).toBe('composite');
        expect(out.error).toBeUndefined();
        expect(out.garmentSkipped).toBeUndefined();
        expect(out.outputPath).toMatch(/^data:image\/jpeg/);

        const draws = canvasCalls.filter((c) => c.type === 'drawImage');
        expect(draws).toHaveLength(2);
        // Body contain-fit: 360x240 into 720x960 → scale 2, centred rect (0, 240, 720, 480).
        expect(draws[0].args.slice(1)).toEqual([0, 240, 720, 480]);
        // Garment: a square 50x50 image contain-fitted into 720x960 (720x720 at
        // scale 1), centred on the transform origin.
        expect(draws[1].args.slice(1)).toEqual([-360, -360, 720, 720]);
        expect(canvasCalls).toContainEqual({ type: 'translate', args: [360, 480] });
        expect(canvasCalls).toContainEqual({ type: 'toDataURL', args: ['image/jpeg', 0.9] });
    });

    it('falls back to a grey fill for the sample://body sentinel', async () => {
        const out = await exportTryOn({ bodyUri: 'sample://body', garmentSource: PLACEHOLDER, transform: TRANSFORM });

        expect(out.error).toBeUndefined();
        expect(out.kind).toBe('composite');
        expect(out.garmentSkipped).toBeUndefined();
        expect(canvasCalls).toContainEqual({ type: 'fillStyle', args: ['#f0f0f0'] });
        expect(canvasCalls).toContainEqual({ type: 'fillRect', args: [0, 0, W, H] });
        // Placeholder garment source resolves to null, so no garment layer is drawn.
        expect(canvasCalls.filter((c) => c.type === 'drawImage')).toHaveLength(0);
    });

    it('composites on grey and warns when the body image fails to load', async () => {
        imageLoad = (src) => (src === BODY ? { ok: false } : { ok: true, width: 50, height: 50 });
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: GARMENT, transform: TRANSFORM });

        expect(out.error).toBeUndefined();
        expect(out.kind).toBe('composite');
        expect(warnSpy).toHaveBeenCalledWith(
            'export',
            'body image failed to load, compositing on grey',
            expect.any(Error),
        );
        expect(canvasCalls).toContainEqual({ type: 'fillStyle', args: ['#f0f0f0'] });
        expect(canvasCalls).toContainEqual({ type: 'fillRect', args: [0, 0, W, H] });
    });

    it('exports body-only and warns when the garment image fails to load', async () => {
        imageLoad = (src) => (src === BODY ? { ok: true, width: 360, height: 240 } : { ok: false });
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: GARMENT, transform: TRANSFORM });

        expect(out.error).toBeUndefined();
        expect(out.kind).toBe('composite');
        expect(out.garmentSkipped).toBe(true);
        expect(warnSpy).toHaveBeenCalledWith(
            'export',
            'garment image failed to load, exporting body-only',
            expect.any(Error),
        );
        // Only the body drawImage ran; the garment transform was never applied.
        expect(canvasCalls.filter((c) => c.type === 'drawImage')).toHaveLength(1);
        expect(canvasCalls.find((c) => c.type === 'translate')).toBeUndefined();
    });

    it('marks garmentSkipped when the garment image loads with zero dimensions', async () => {
        imageLoad = (src) =>
            src === BODY ? { ok: true, width: 360, height: 240 } : { ok: true, width: 0, height: 0 };
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: GARMENT, transform: TRANSFORM });

        expect(out.error).toBeUndefined();
        expect(out.kind).toBe('composite');
        // #302: a real URI that loaded but has no usable pixels is a skip, not a
        // silent body-only export.
        expect(out.garmentSkipped).toBe(true);
        expect(warnSpy).toHaveBeenCalledWith(
            'export',
            'garment image has unusable dimensions, exporting body-only',
        );
        // The garment was never drawn: only the body drawImage ran.
        expect(canvasCalls.filter((c) => c.type === 'drawImage')).toHaveLength(1);
        expect(canvasCalls.find((c) => c.type === 'translate')).toBeUndefined();
    });

    it('does not mark garmentSkipped for a null garment source', async () => {
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: null, transform: TRANSFORM });

        expect(out.error).toBeUndefined();
        expect(out.kind).toBe('composite');
        // #302: a null source is the expected "no garment" case, never a skip.
        expect(out.garmentSkipped).toBeUndefined();
        expect(canvasCalls.filter((c) => c.type === 'drawImage')).toHaveLength(1);
    });

    it('returns an error output when the canvas has no 2d context', async () => {
        contextAvailable = false;
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: GARMENT, transform: TRANSFORM });

        expect(out).toEqual({ kind: 'composite', outputPath: '', error: 'no 2d context' });
    });
});

// --- preview ↔ export geometry equivalence (#263) -----------------------------
// The studio preview lays the garment out in a layer equal to containFit(garment,
// stage) and applies the Transform as translate → scale → rotate about the layer
// centre (React Native's transform order). The export records canvas ops. Both are
// reduced to the garment's four corners in normalized stage coordinates and must
// agree. containFit / outputSize are the production helpers both paths import.
type Point = [number, number];

function previewCorners(stage: Size, garment: Size, t: ExportInput['transform']): Point[] {
    const layer = containFit(garment, stage)!;
    const cx = layer.x + layer.w / 2;
    const cy = layer.y + layer.h / 2;
    const rad = (t.rotation * Math.PI) / 180;
    const corners: Point[] = [
        [layer.x, layer.y],
        [layer.x + layer.w, layer.y],
        [layer.x + layer.w, layer.y + layer.h],
        [layer.x, layer.y + layer.h],
    ];
    return corners.map(([px, py]) => {
        const dx = (px - cx) * t.scale;
        const dy = (py - cy) * t.scale;
        const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
        const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
        return [(cx + (t.x - 0.5) * stage.w + rx) / stage.w, (cy + (t.y - 0.5) * stage.h + ry) / stage.h];
    });
}

function exportedCorners(out: Size): Point[] {
    const translate = canvasCalls.find((c) => c.type === 'translate')!.args as number[];
    const rotate = (canvasCalls.find((c) => c.type === 'rotate')!.args as number[])[0];
    const draw = canvasCalls.filter((c) => c.type === 'drawImage').pop()!.args as number[];
    const [x, y, w, h] = draw.slice(1);
    const corners: Point[] = [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
    ];
    return corners.map(([px, py]) => [
        (translate[0] + px * Math.cos(rotate) - py * Math.sin(rotate)) / out.w,
        (translate[1] + px * Math.sin(rotate) + py * Math.cos(rotate)) / out.h,
    ]);
}

describe('exportTryOn — preview/export geometry equivalence', () => {
    const STAGES: Record<string, Size> = {
        portrait: { w: 300, h: 600 },
        landscape: { w: 600, h: 300 },
        square: { w: 500, h: 500 },
    };
    const GARMENTS: Record<string, Size> = {
        portrait: { w: 100, h: 400 },
        landscape: { w: 400, h: 100 },
        square: { w: 250, h: 250 },
    };
    const TRANSFORMS: Record<string, ExportInput['transform']> = {
        centred: { x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 },
        offCentreRotated: { x: 0.3, y: 0.7, scale: 0.8, rotation: 30, opacity: 0.6 },
    };

    for (const [stageName, stage] of Object.entries(STAGES)) {
        for (const [garmentName, garment] of Object.entries(GARMENTS)) {
            for (const [transformName, transform] of Object.entries(TRANSFORMS)) {
                it(`${stageName} stage / ${garmentName} garment / ${transformName}`, async () => {
                    imageLoad = () => ({ ok: true, width: garment.w, height: garment.h });
                    const out = outputSize(stage);
                    const result = await exportTryOn(
                        { bodyUri: 'sample://body', garmentSource: GARMENT, transform },
                        out,
                    );
                    expect(result.error).toBeUndefined();

                    const expected = previewCorners(stage, garment, transform);
                    const actual = exportedCorners(out);
                    // Output aspect differs from the stage by at most a pixel of rounding.
                    const tolerance = 2 / Math.min(out.w, out.h);
                    actual.forEach(([ax, ay], i) => {
                        expect(Math.abs(ax - expected[i][0])).toBeLessThanOrEqual(tolerance);
                        expect(Math.abs(ay - expected[i][1])).toBeLessThanOrEqual(tolerance);
                    });
                    // Opacity is applied once, clamped, inside the garment layer.
                    expect(canvasCalls).toContainEqual({ type: 'globalAlpha', args: [transform.opacity] });
                });
            }
        }
    }

    it('draws a 2:1 garment at scale 0.5 on a 300x600 stage as 150x75 in stage units', async () => {
        const stage = { w: 300, h: 600 };
        imageLoad = () => ({ ok: true, width: 2000, height: 1000 });
        const out = outputSize(stage); // 720x1440, a uniform 2.4x
        await exportTryOn(
            { bodyUri: 'sample://body', garmentSource: GARMENT, transform: { ...TRANSFORM, scale: 0.5 } },
            out,
        );
        const draw = canvasCalls.filter((c) => c.type === 'drawImage').pop()!.args as number[];
        expect(draw[3] / 2.4).toBeCloseTo(150, 5);
        expect(draw[4] / 2.4).toBeCloseTo(75, 5);
        // The preview layer for the same inputs is 300x150 before the 0.5 scale.
        expect(containFit({ w: 2000, h: 1000 }, stage)).toEqual({ x: 0, y: 225, w: 300, h: 150 });
    });

    it('exports body-only (no garment draw) when the loaded garment has unusable dimensions', async () => {
        imageLoad = () => ({ ok: true, width: 0, height: 0 });
        const result = await exportTryOn({ bodyUri: 'sample://body', garmentSource: GARMENT, transform: TRANSFORM });
        expect(result.outputPath).toMatch(/^data:image\/jpeg/);
        expect(canvasCalls.filter((c) => c.type === 'drawImage')).toHaveLength(0);
        expect(canvasCalls.find((c) => c.type === 'translate')).toBeUndefined();
        expect(warnSpy).toHaveBeenCalledWith(
            'export',
            'garment image has unusable dimensions, exporting body-only',
        );
        // No NaN ever reaches the canvas.
        expect(JSON.stringify(canvasCalls)).not.toMatch(/null|NaN/);
    });

    it('defaults the canvas to 720x960 when no size is given', async () => {
        await exportTryOn({ bodyUri: 'sample://body', garmentSource: PLACEHOLDER, transform: TRANSFORM });
        expect(canvasCalls).toContainEqual({ type: 'fillRect', args: [0, 0, W, H] });
    });
});

describe('exportTryOn — native garment', () => {
    beforeEach(() => {
        mockPlatform.OS = 'ios';
    });

    it('degrades to the garment image via the manipulator as JPEG', async () => {
        mockManipulate.mockResolvedValue({ uri: 'file:///out.jpg', width: 10, height: 10 });
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: GARMENT, transform: TRANSFORM });

        expect(out).toEqual({ kind: 'garment', outputPath: 'file:///out.jpg' });
        expect(mockManipulate).toHaveBeenCalledWith(GARMENT, [], {
            format: SaveFormat.JPEG,
            compress: 0.9,
            base64: false,
        });
    });

    it('returns an error when there is no garment to export', async () => {
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: PLACEHOLDER, transform: TRANSFORM });

        expect(out).toEqual({ kind: 'garment', outputPath: '', error: 'no garment to export' });
        expect(mockManipulate).not.toHaveBeenCalled();
    });

    it('reports a native export failure when the manipulator rejects', async () => {
        mockManipulate.mockRejectedValue(new Error('boom'));
        const out = await exportTryOn({ bodyUri: BODY, garmentSource: GARMENT, transform: TRANSFORM });

        expect(out).toEqual({
            kind: 'garment',
            outputPath: '',
            error: 'native export failed: Error: boom',
        });
    });
});

describe('downloadDataUri', () => {
    it('is a no-op on non-web platforms', () => {
        mockPlatform.OS = 'ios';
        downloadDataUri('data:image/jpeg;base64,abc', 'look.jpg');
        expect(anchorStubs).toHaveLength(0);
    });

    it('creates and clicks an anchor on web', () => {
        mockPlatform.OS = 'web';
        downloadDataUri('data:image/jpeg;base64,abc', 'out.jpg');
        expect(anchorStubs).toHaveLength(1);
        expect(anchorStubs[0].href).toBe('data:image/jpeg;base64,abc');
        expect(anchorStubs[0].download).toBe('out.jpg');
        expect(anchorStubs[0].click).toHaveBeenCalledTimes(1);
    });
});