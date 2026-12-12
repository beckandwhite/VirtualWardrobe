import { describe, it, expect } from '@jest/selected-env';
import { shareKindFor, reopenTransform } from '../../src/composer/share';
import type { ExportOutput } from '../../src/composer/export';

describe('src/composer/share.ts', () => {
  describe('shareKindFor', () => {
    it('should return "download" for "web" platform', () => {
      const result = shareKindFor('web', { outputPath: 'x' });
      expect(result).toBe('download');
    });

    it('should return "sheet" for "ios" platform', () => {
      const result = shareKindFor('ios', { outputPath: 'x' });
      expect(result).toBe('sheet');
    });

    it('should return "error" when outputPath is falsy', () => {
      const result = shareKindFor('web', { outputPath: '' });
      expect(result).toBe('error');
    });

    it('should return "error" when outputPath is missing', () => {
      const result = shareKindFor('web', {});
      expect(result).toBe('error');
    });
  });

  describe('reopenTransform', () => {
    it('should round-trip a valid JSON-serialised transform', () => {
      const validTransform = { x: 0.1, y: 0.2, scale: 0.3, rotation: 0, opacity: 1 };
      const raw = JSON.stringify(validTransform);
      const result = reopenTransform(raw);
      expect(result).toEqual(validTransform);
    });

    it('should return zero-default on invalid JSON', () => {
      const result = reopenTransform('invalid json');
      expect(result).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
    });
  });
});
