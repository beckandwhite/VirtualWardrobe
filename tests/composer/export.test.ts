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
    it('translates to the transform position and paints the centred square', () => {
       const { ctx, calls } = makeStubContext();
       placeGarment(ctx, { x: 0.5, y: 0.3, scale: 1, rotation: 0, opacity: 1 }, W, H,
          (x, y, side) => calls.push({ type: 'paint', args: [x, y, side] }));
       // Garment is translated to (x*w, y*h) = (360, 288).
       expect(calls.find((c) => c.type === 'translate')).toEqual({
          type: 'translate',
          args: [360, 288],
       });
       // Side = max(W,H)*scale = 960, centred square at (-480,-480) with side 960.
       expect(calls.find((c) => c.type === 'paint')).toEqual({
          type: 'paint',
          args: [-480, -480, 960],
       });
    });

    it('brackets the placement in save/restore', () => {
       const { ctx, calls } = makeStubContext();
       placeGarment(ctx, { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }, W, H,
          (x, y, side) => calls.push({ type: 'paint', args: [x, y, side] }));
       expect(calls.map((c) => c.type)).toEqual(['save', 'translate', 'rotate', 'paint', 'restore']);
    });

    it('rotates the garment when rotation is non-zero', () => {
       const { ctx, calls } = makeStubContext();
       placeGarment(ctx, { x: 0.5, y: 0.5, scale: 1, rotation: 180, opacity: 1 }, W, H,
          (x, y, side) => calls.push({ type: 'paint', args: [x, y, side] }));
       const rotate = calls.find((c) => c.type === 'rotate');
       expect(rotate?.args[0]).toBeCloseTo(Math.PI, 5); // 180deg → π rad
    });
});
