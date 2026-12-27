import {
  validateItemName,
  validateColor,
  validateTag,
  validateTags,
  validateSpecs,
  ValidationError,
} from '../../src/store/validate';

// M9 · #122 — input-validation boundary for the store layer.
//
// Free-text fields (name/color/tags/specs) are sanitised + length-limited here
// before they reach SQLite. These tests pin the AC3 behaviours: empty rejected,
// over-length truncated, control chars stripped, and — the M8-2 regression — a
// tag containing a comma must survive validation intact.

describe('M9 #122 · store input validation', () => {
  // ── validateItemName ────────────────────────────────────────────────────────
  describe('validateItemName', () => {
    it('passes a normal name through unchanged', () => {
      expect(validateItemName('Classic White Tee')).toBe('Classic White Tee');
    });

    it('trims surrounding whitespace', () => {
      expect(validateItemName('  Classic Tee  ')).toBe('Classic Tee');
    });

    it('rejects an empty name (AC3: empty name rejected)', () => {
      expect(() => validateItemName('')).toThrow(ValidationError);
      expect(() => validateItemName('   ')).toThrow(ValidationError);
      expect(() => validateItemName('\t\n ')).toThrow(ValidationError);
    });

    it('rejects a name that is only control characters', () => {
      // NUL / bell / unit-separator all sit in U+0000–U+001F and are stripped,
      // leaving nothing → empty → rejected.
      expect(() => validateItemName('\u0000\u0007\u001f')).toThrow(ValidationError);
    });

    it('truncates a name over 100 chars to exactly 100 (AC3: >100 truncated)', () => {
      const out = validateItemName('a'.repeat(150));
      expect(out).toHaveLength(100);
      expect(out).toBe('a'.repeat(100));
    });

    it('strips control characters but keeps tab and newline (AC3: control char stripped)', () => {
      // \u0000, \u0007, \u001f removed; \t and \n are legitimate and survive.
      expect(validateItemName('Shir\u0000t\u0007Name\u001f')).toBe('ShirtName');
      expect(validateItemName('line1\nline2\ttab')).toBe('line1\nline2\ttab');
    });

    it('strips control chars before trimming so no leftover space remains (#227)', () => {
      // clean() removes the NUL first, then trims — the space that hugged it is
      // not left behind as leading whitespace.
      expect(validateItemName('\u0000 hi ')).toBe('hi');
      expect(validateItemName(' hi \u001f')).toBe('hi');
    });

    it('rejects control chars mixed with whitespace with the field-specific message (#227)', () => {
      expect(() => validateItemName('\u0000 \u0007\t\n ')).toThrow(
        '"item name" must not be empty after sanitisation',
      );
    });

    it('leaves a name of exactly 100 chars untouched (cap no-op branch, #227)', () => {
      const exact = 'n'.repeat(100);
      expect(validateItemName(exact)).toBe(exact);
    });

    it('caps after cleaning, so stripped control chars do not count toward the limit (#227)', () => {
      const out = validateItemName('\u0000'.repeat(20) + 'q'.repeat(100));
      expect(out).toBe('q'.repeat(100));
    });

    it('removes carriage return and other C0 controls', () => {
      // \r (U+000D) is a control char that is NOT tab/newline, so it is stripped.
      expect(validateItemName('a\rb\vc\f')).toBe('abc');
    });

    it('throws a ValidationError with a stable code + field in the message', () => {
      try {
        validateItemName('');
        throw new Error('expected validateItemName to throw');
      } catch (e) {
        expect(e).toBeInstanceOf(ValidationError);
        expect((e as ValidationError).code).toBe('VALIDATION');
        expect((e as Error).name).toBe('ValidationError');
        expect((e as Error).message).toMatch(/item name/);
      }
    });
  });

  // ── validateColor ───────────────────────────────────────────────────────────
  describe('validateColor', () => {
    it('rejects an empty color', () => {
      expect(() => validateColor('')).toThrow(ValidationError);
      expect(() => validateColor('   ')).toThrow(ValidationError);
    });

    it('passes a normal color through and trims it', () => {
      expect(validateColor('  navy  ')).toBe('navy');
    });

    it('truncates a color over 50 chars to exactly 50', () => {
      expect(validateColor('b'.repeat(80))).toHaveLength(50);
    });
  });

  // ── validateTag / validateTags ──────────────────────────────────────────────
  describe('validateTag / validateTags', () => {
    it('preserves a comma inside a tag (AC3 regression for M8-2)', () => {
      // The M8-2 JSON-column refactor requires a comma to survive a tag; the
      // validator must never strip it.
      expect(validateTag('navy, blue')).toBe('navy, blue');
      expect(validateTags(['a,b', 'c', 'd,e'])).toEqual(['a,b', 'c', 'd,e']);
    });

    it('trims and caps each tag at 50 chars, preserving order', () => {
      expect(validateTag('  red  ')).toBe('red');
      expect(validateTag('x'.repeat(60))).toHaveLength(50);
      expect(validateTags(['z', 'a', 'm'])).toEqual(['z', 'a', 'm']);
    });

    it('rejects an empty tag and propagates the first failure', () => {
      expect(() => validateTag('   ')).toThrow(ValidationError);
      expect(() => validateTags(['ok', ''])).toThrow(ValidationError);
    });

    it('validates each tag individually and preserves order (#227)', () => {
      expect(validateTags(['  b ', 'a\u0000', 'c'])).toEqual(['b', 'a', 'c']);
      // An empty tag mid-list is rejected rather than silently dropped.
      expect(() => validateTags(['a', '', 'b'])).toThrow(
        '"tag" must not be empty after sanitisation',
      );
      expect(validateTags([])).toEqual([]);
    });

    it('maps a list without mutating the input', () => {
      const input = ['a', 'b'];
      const out = validateTags(input);
      expect(out).toEqual(['a', 'b']);
      expect(input).toEqual(['a', 'b']);
      expect(out).not.toBe(input);
    });
  });

  // ── validateSpecs ───────────────────────────────────────────────────────────
  describe('validateSpecs', () => {
    it('treats null / undefined / empty as null (optional field)', () => {
      expect(validateSpecs(null)).toBeNull();
      expect(validateSpecs(undefined)).toBeNull();
      expect(validateSpecs('   ')).toBeNull();
      expect(validateSpecs('\u0000\u0007')).toBeNull(); // control chars only → empty → null
    });

    it('cleans, trims and caps at 500 chars', () => {
      expect(validateSpecs('  100% cotton crew-neck.  ')).toBe('100% cotton crew-neck.');
      expect(validateSpecs('c'.repeat(700))).toHaveLength(500);
      expect(validateSpecs('a\u0000b')).toBe('ab');
    });

    it('returns short specs unchanged and an exactly-500-char spec untouched (#227)', () => {
      expect(validateSpecs('Linen blend')).toBe('Linen blend');
      const exact = 's'.repeat(500);
      expect(validateSpecs(exact)).toBe(exact);
      expect(validateSpecs('\u0000 ' + 'p'.repeat(600))).toBe('p'.repeat(500));
    });
  });
});
