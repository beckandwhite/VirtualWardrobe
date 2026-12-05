import {
    GARMENT_CATEGORIES,
    COLOR_SWATCHES,
    DEFAULT_COLOR,
    type ColorSwatch,
} from '../../src/wardrobe/palette';

// Issue #176: the garment category + color palettes were hand-declared independently
// in `app/(tabs)/wardrobe.tsx` (CATEGORIES + SWATCH) and `app/item.tsx` (CATEGORIES +
// COLORS), and the two copies had diverged (different shapes, different membership).
// `src/wardrobe/palette.ts` is now the single source of truth both screens import.
// These tests lock the shared shape + contents so the two palettes can't drift again,
// and they run device-free under the bare-node `logic` jest project.

describe('GARMENT_CATEGORIES', () => {
    it('lists exactly the six garment categories, in display order', () => {
        expect([...GARMENT_CATEGORIES]).toEqual([
            'top',
            'bottom',
            'dress',
            'outerwear',
            'shoes',
            'other',
        ]);
    });

    it('has no duplicate categories', () => {
        expect(new Set(GARMENT_CATEGORIES).size).toBe(GARMENT_CATEGORIES.length);
    });
});

describe('COLOR_SWATCHES', () => {
    it('has the canonical member set, including the "unknown" sentinel', () => {
        expect(COLOR_SWATCHES.map((s) => s.name).sort()).toEqual(
            [
                'white',
                'black',
                'gray',
                'red',
                'blue',
                'green',
                'brown',
                'pink',
                'yellow',
                'unknown',
            ].sort(),
        );
    });

    it('uses a single consistent { name, hex } shape', () => {
        for (const s of COLOR_SWATCHES) {
            expect(typeof s.name).toBe('string');
            expect(typeof s.hex).toBe('string');
            expect(s.hex).toMatch(/^#[0-9a-fA-F]{6}$/);
            // A ColorSwatch is the one shape both screens render; assert it structurally.
            const asSwatch: ColorSwatch = s;
            expect(asSwatch.hex).toBe(s.hex);
        }
    });

    it('has no duplicate color names', () => {
        const names = COLOR_SWATCHES.map((s) => s.name);
        expect(new Set(names).size).toBe(names.length);
    });
});

describe('DEFAULT_COLOR', () => {
    it('is the "unknown" sentinel that new items seed to', () => {
        expect(DEFAULT_COLOR).toBe('unknown');
    });

    it('is a member of COLOR_SWATCHES, so the default always has a matching swatch', () => {
        expect(COLOR_SWATCHES.some((s) => s.name === DEFAULT_COLOR)).toBe(true);
    });
});
