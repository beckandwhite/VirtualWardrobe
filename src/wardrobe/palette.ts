import type { ItemCategory } from '@/store';

// M7-2b: the garment category + color swatch palettes, extracted from the two
// screens that had each hand-declared their own copy — `app/(tabs)/wardrobe.tsx`
// (the browse filter: CATEGORIES + SWATCH) and `app/item.tsx` (the detail/edit
// chips: CATEGORIES + COLORS). The two copies had already diverged: the wardrobe
// filter offered an `unknown` swatch the item editor could not *set* (it seeded
// `color` to 'unknown' with no matching swatch), and the two swatch arrays used
// different shapes (`{ name, hex }` vs `{ name, swatch }`). This module is now the
// single source of truth both screens import, so the two palettes are identical.
// Issue #176.
//
// `ItemCategory` is the canonical category vocabulary (src/store/db.ts); the
// category list below is `satisfies`-checked against it, so a category added to
// the union forces this list to grow with it.

// A color swatch: a human color name (the i18n `color.<name>` key and the stored
// `Item.color` value) and the hex fill used to paint the swatch circle.
export interface ColorSwatch {
    name: string;
    hex: string;
}

// The garment categories, in display order. Typed against the `ItemCategory` union
// so the two never drift.
export const GARMENT_CATEGORIES = [
    'top',
    'bottom',
    'dress',
    'outerwear',
    'shoes',
    'other',
] as const satisfies readonly ItemCategory[];

// The color swatch palette, in display order. `unknown` is the canonical "no color
// recorded" sentinel: it is the default every new item seeds to (see DEFAULT_COLOR)
// and is offered by the wardrobe filter so a user can locate items captured before a
// color was chosen. All nine real colors plus `unknown` live here once, in the same
// `{ name, hex }` shape, so both screens render identically.
export const COLOR_SWATCHES = [
    { name: 'white', hex: '#ffffff' },
    { name: 'black', hex: '#111111' },
    { name: 'gray', hex: '#9aa0a6' },
    { name: 'red', hex: '#d64545' },
    { name: 'blue', hex: '#4a6cd4' },
    { name: 'green', hex: '#3f9d5a' },
    { name: 'brown', hex: '#7a5230' },
    { name: 'pink', hex: '#d47ba0' },
    { name: 'yellow', hex: '#e3b53e' },
    { name: 'unknown', hex: '#dddddd' },
] as const satisfies readonly ColorSwatch[];

// The canonical default color for a freshly captured item: 'unknown' (no color
// recorded yet). The capture draft (src/capture/draft.ts) and the catalog ingest
// (src/composer/share.ts) seed new items to this, and the item editor (app/item.tsx)
// seeds its color field to it — one home for the sentinel so the three can't drift.
// It is a member of COLOR_SWATCHES, so it always has a matching swatch.
export const DEFAULT_COLOR = 'unknown' as const;
