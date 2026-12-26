import {
    containFit,
    garmentPlacement,
    isUsableSize,
    outputSize,
    OUTPUT_MIN_H,
    OUTPUT_MIN_W,
} from '../../src/composer/geometry';

// Pure geometry shared by the studio preview and the web exporter (#263).

describe('isUsableSize', () => {
    it('accepts finite positive sizes only', () => {
        expect(isUsableSize({ w: 1, h: 2 })).toBe(true);
        for (const bad of [
            null,
            undefined,
            { w: 0, h: 10 },
            { w: 10, h: 0 },
            { w: -1, h: 10 },
            { w: NaN, h: 10 },
            { w: 10, h: Infinity },
        ]) {
            expect(isUsableSize(bad)).toBe(false);
        }
    });
});

describe('containFit', () => {
    const stage = { w: 300, h: 600 };

    it('fits a landscape garment to the stage width, centred', () => {
        expect(containFit({ w: 200, h: 100 }, stage)).toEqual({ x: 0, y: 225, w: 300, h: 150 });
    });

    it('fits a portrait garment to the stage height, centred', () => {
        expect(containFit({ w: 100, h: 400 }, stage)).toEqual({ x: 75, y: 0, w: 150, h: 600 });
    });

    it('fits a square garment to the shorter stage side', () => {
        expect(containFit({ w: 50, h: 50 }, stage)).toEqual({ x: 0, y: 150, w: 300, h: 300 });
    });

    it('upscales a small garment (contain, not shrink-only)', () => {
        const fit = containFit({ w: 3, h: 6 }, stage);
        expect(fit).toEqual({ x: 0, y: 0, w: 300, h: 600 });
    });

    it('preserves the intrinsic aspect ratio', () => {
        const fit = containFit({ w: 123, h: 457 }, { w: 811, h: 377 });
        expect(fit!.w / fit!.h).toBeCloseTo(123 / 457, 10);
    });

    it('returns null for unusable sizes instead of NaN', () => {
        expect(containFit({ w: 0, h: 10 }, stage)).toBeNull();
        expect(containFit({ w: 10, h: NaN }, stage)).toBeNull();
        expect(containFit(null, stage)).toBeNull();
        expect(containFit({ w: 10, h: 10 }, { w: 0, h: 0 })).toBeNull();
        expect(containFit({ w: 10, h: 10 }, undefined)).toBeNull();
    });
});

describe('outputSize', () => {
    it('uses 720x960 for unknown or zero stage dimensions', () => {
        const fallback = { w: OUTPUT_MIN_W, h: OUTPUT_MIN_H };
        expect(outputSize()).toEqual(fallback);
        expect(outputSize(null)).toEqual(fallback);
        expect(outputSize({ w: 0, h: 0 })).toEqual(fallback);
        expect(outputSize({ w: 400, h: 0 })).toEqual(fallback);
        expect(outputSize({ w: NaN, h: 800 })).toEqual(fallback);
    });

    it('applies one uniform factor max(1, 720/w, 960/h)', () => {
        // factor = max(1, 2.4, 1.6) = 2.4
        expect(outputSize({ w: 300, h: 600 })).toEqual({ w: 720, h: 1440 });
        // factor = max(1, 1.8, 1.2) = 1.8
        expect(outputSize({ w: 400, h: 800 })).toEqual({ w: 720, h: 1440 });
        // factor = max(1, 1.2, 3.2) = 3.2
        expect(outputSize({ w: 600, h: 300 })).toEqual({ w: 1920, h: 960 });
        // factor = max(1, 1.44, 1.92) = 1.92
        expect(outputSize({ w: 500, h: 500 })).toEqual({ w: 960, h: 960 });
    });

    it('never shrinks a stage already larger than the floor', () => {
        expect(outputSize({ w: 1440, h: 1920 })).toEqual({ w: 1440, h: 1920 });
        expect(outputSize({ w: 1000, h: 2000 })).toEqual({ w: 1000, h: 2000 });
    });

    it('does not floor width and height independently (aspect preserved)', () => {
        // 400x400 used to become 720x960 (aspect 0.75); now it stays square.
        expect(outputSize({ w: 400, h: 400 })).toEqual({ w: 960, h: 960 });
    });

    it('keeps stage/output aspect within one pixel of rounding', () => {
        const stages = [
            { w: 333, h: 777 },
            { w: 411.5, h: 823.25 },
            { w: 1023, h: 517 },
            { w: 97, h: 211 },
            { w: 375, h: 667 },
        ];
        for (const stage of stages) {
            const out = outputSize(stage);
            expect(Number.isInteger(out.w)).toBe(true);
            expect(Number.isInteger(out.h)).toBe(true);
            // Output height implied by the output width and the stage aspect.
            expect(Math.abs(out.h - (out.w * stage.h) / stage.w)).toBeLessThanOrEqual(1);
            expect(Math.abs(out.w - (out.h * stage.w) / stage.h)).toBeLessThanOrEqual(1);
            expect(out.w).toBeGreaterThanOrEqual(OUTPUT_MIN_W);
            expect(out.h).toBeGreaterThanOrEqual(OUTPUT_MIN_H);
        }
    });
});

describe('garmentPlacement', () => {
    const stage = { w: 300, h: 600 };

    it('yields a 150x75 garment for a 2:1 garment at scale 0.5 on a 300x600 stage', () => {
        const placement = garmentPlacement(
            { x: 0.5, y: 0.5, scale: 0.5, rotation: 0 },
            { w: 2000, h: 1000 },
            stage,
        );
        expect(placement).toEqual({ cx: 150, cy: 300, w: 150, h: 75, rotation: 0 });
    });

    it('applies scale exactly once to the contain-fit size', () => {
        const base = garmentPlacement({ x: 0.5, y: 0.5, scale: 1, rotation: 0 }, { w: 100, h: 400 }, stage)!;
        const scaled = garmentPlacement({ x: 0.5, y: 0.5, scale: 0.4, rotation: 0 }, { w: 100, h: 400 }, stage)!;
        expect(scaled.w).toBeCloseTo(base.w * 0.4, 10);
        expect(scaled.h).toBeCloseTo(base.h * 0.4, 10);
    });

    it('centres on the normalized transform position and passes rotation through', () => {
        const placement = garmentPlacement({ x: 0.3, y: 0.7, scale: 1, rotation: 35 }, { w: 1, h: 1 }, stage)!;
        expect(placement.cx).toBeCloseTo(90, 10);
        expect(placement.cy).toBeCloseTo(420, 10);
        expect(placement.rotation).toBe(35);
    });

    it('returns null for unusable garment/stage sizes or a non-finite transform', () => {
        const t = { x: 0.5, y: 0.5, scale: 1, rotation: 0 };
        expect(garmentPlacement(t, { w: 0, h: 0 }, stage)).toBeNull();
        expect(garmentPlacement(t, null, stage)).toBeNull();
        expect(garmentPlacement(t, { w: 10, h: 10 }, { w: 0, h: 600 })).toBeNull();
        expect(garmentPlacement({ ...t, scale: NaN }, { w: 10, h: 10 }, stage)).toBeNull();
    });
});
