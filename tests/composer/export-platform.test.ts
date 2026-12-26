import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import { downloadDataUri, exportTryOn } from '../../src/composer/export';
import { log } from '../../src/log';
import type { ExportInput } from '../../src/composer/compose';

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
        // Garment: a max(w,h)*scale square centred on the transform origin.
        expect(draws[1].args.slice(1)).toEqual([-480, -480, 960, 960]);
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