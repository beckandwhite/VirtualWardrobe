import { placeGarment, resolveGarmentUri } from '../../src/composer/compose';

// A stubbed 2D-canvas context that records every call, so the test can assert
// the garment placement math (translate / rotate / centred square) that
// placeGarment — shared by the web export renderer and this suite — performs.
// This is the seam the M3-5 e2e harness uses in place of a real browser canvas.
function makeStubContext() {
    const calls: { type: string; args: number[] }[] = [];
    const ctx = {
       save: () => calls.push({ type: 'save', args: [] }),
       restore: () => calls.push({ type: 'restore', args: [] }),
       translate: (x: number, y: number) => calls.push({ type: 'translate', args: [x, y] }),
       rotate: (r: number) => calls.push({ type: 'rotate', args: [r] }),
    };
    return { ctx, calls };
}

const garmentUri = 'assets://shirt.png';
const W = 720;
const H = 960;

describe('resolveGarmentUri', () => {
    it('returns the real uri for a real path', () => {
       expect(resolveGarmentUri(garmentUri)).toBe(garmentUri);
       expect(resolveGarmentUri({ uri: garmentUri })).toBe(garmentUri);
    });
    it('returns null for the catalog placeholder', () => {
       expect(resolveGarmentUri('catalog://placeholder')).toBeNull();
       expect(resolveGarmentUri('catalog://other')).toBeNull();
       expect(resolveGarmentUri(null)).toBeNull();
       expect(resolveGarmentUri({ uri: undefined })).toBeNull();
    });
});

describe('placeGarment', () => {
    const stage = { w: W, h: H };
    const paint = (calls: { type: string; args: number[] }[]) => (x: number, y: number, w: number, h: number) =>
        calls.push({ type: 'paint', args: [x, y, w, h] });

    it('translates to the transform position and paints the contain-fitted garment centred', () => {
       const { ctx, calls } = makeStubContext();
       const placed = placeGarment(ctx, { x: 0.5, y: 0.3, scale: 1, rotation: 0, opacity: 1 }, stage,
          { w: 360, h: 240 }, paint(calls));
       expect(placed).toBe(true);
       // Garment is translated to (x*w, y*h) = (360, 288).
       expect(calls.find((c) => c.type === 'translate')).toEqual({
          type: 'translate',
          args: [360, 288],
       });
       // 3:2 garment contain-fitted into 720x960 → 720x480, painted centred on the origin.
       expect(calls.find((c) => c.type === 'paint')).toEqual({
          type: 'paint',
          args: [-360, -240, 720, 480],
       });
    });

    it('multiplies the contain-fit size by scale once, keeping the aspect ratio', () => {
       const { ctx, calls } = makeStubContext();
       placeGarment(ctx, { x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 }, { w: 300, h: 600 },
          { w: 200, h: 100 }, paint(calls));
       // 2:1 garment on a 300x600 stage at scale 0.5 → 150x75 (not a 300x300 square).
       expect(calls.find((c) => c.type === 'paint')).toEqual({
          type: 'paint',
          args: [-75, -37.5, 150, 75],
       });
    });

    it('brackets the placement in save/restore', () => {
       const { ctx, calls } = makeStubContext();
       placeGarment(ctx, { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }, stage, { w: 50, h: 50 }, paint(calls));
       expect(calls.map((c) => c.type)).toEqual(['save', 'translate', 'rotate', 'paint', 'restore']);
    });

    it('rotates the garment when rotation is non-zero', () => {
       const { ctx, calls } = makeStubContext();
       placeGarment(ctx, { x: 0.5, y: 0.5, scale: 1, rotation: 180, opacity: 1 }, stage, { w: 50, h: 50 }, paint(calls));
       const rotate = calls.find((c) => c.type === 'rotate');
       expect(rotate?.args[0]).toBeCloseTo(Math.PI, 5); // 180deg → π rad
    });

    it('does nothing and returns false for unusable garment or stage dimensions', () => {
       const t = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 };
       for (const [st, g] of [
          [stage, { w: 0, h: 0 }],
          [stage, { w: NaN, h: 10 }],
          [{ w: 0, h: 0 }, { w: 10, h: 10 }],
       ] as const) {
          const { ctx, calls } = makeStubContext();
          expect(placeGarment(ctx, t, st, g, paint(calls))).toBe(false);
          expect(calls).toEqual([]);
       }
    });
});
