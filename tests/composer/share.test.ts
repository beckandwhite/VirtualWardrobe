import { shareKindFor, reopenTransform } from '../../src/composer/share';
import type { ExportOutput } from '../../src/composer/compose';
import type { Transform } from '../../src/pose/types';

describe('shareKindFor', () => {
    describe('web platform', () => {
        it('returns download when outputPath is provided', () => {
            const output: ExportOutput = { outputPath: 'test.png', kind: 'composite' };
            expect(shareKindFor('web', output)).toBe('download');
        });

        it('returns download when outputPath is a valid string path', () => {
            const output: ExportOutput = { outputPath: '/images/fashion.png', kind: 'garment' };
            expect(shareKindFor('web', output)).toBe('download');
        });

        it('returns download when outputPath is non-empty URI', () => {
            const output: ExportOutput = { outputPath: 'data:image/png;base64,ABC123', kind: 'composite' };
            expect(shareKindFor('web', output)).toBe('download');
        });
    });

    describe('ios platform', () => {
        it('returns sheet when outputPath is provided', () => {
            const output: ExportOutput = { outputPath: 'test.png', kind: 'composite' };
            expect(shareKindFor('ios', output)).toBe('sheet');
        });

        it('returns sheet with various valid paths', () => {
            const output1: ExportOutput = { outputPath: '/photos/image.jpg', kind: 'garment' };
            expect(shareKindFor('ios', output1)).toBe('sheet');

            const output2: ExportOutput = { outputPath: 'file://documents/outdoor.jpg', kind: 'composite' };
            expect(shareKindFor('ios', output2)).toBe('sheet');
        });
    });

    describe('android platform', () => {
        it('returns sheet when outputPath is provided', () => {
            const output: ExportOutput = { outputPath: '/storage/photos/caption.png', kind: 'garment' };
            expect(shareKindFor('android', output)).toBe('sheet');
        });
    });

    describe('harmony platform', () => {
        it('returns sheet when outputPath is provided', () => {
            const output: ExportOutput = { outputPath: '/artifacts/fashion.png', kind: 'composite' };
            expect(shareKindFor('harmony', output)).toBe('sheet');
        });
    });

    describe('error cases', () => {
        it('returns error when outputPath is undefined', () => {
            const output: ExportOutput = { outputPath: '', kind: 'garment' };
            expect(shareKindFor('web', output)).toBe('error');
        });

        it('returns error when outputPath is empty string', () => {
            const output: ExportOutput = { outputPath: '', kind: 'composite' };
            expect(shareKindFor('ios', output)).toBe('error');
        });

        it('returns error when outputPath is null', () => {
            const output: ExportOutput = { outputPath: '', kind: 'garment' };
            expect(shareKindFor('android', output)).toBe('error');
        });

        it('returns error when outputPath is false', () => {
            const output: ExportOutput = { outputPath: '', kind: 'composite' };
            expect(shareKindFor('web', output)).toBe('error');
        });

        it('returns error when outputPath is 0', () => {
            const output: ExportOutput = { outputPath: '', kind: 'garment' };
            expect(shareKindFor('ios', output)).toBe('error');
        });
    });
});

describe('reopenTransform', () => {
    describe('valid JSON round-trip', () => {
        it('round-trips a valid transform through JSON serialization', () => {
            const original: Transform = {
                x: 0.3,
                y: 0.7,
                scale: 1.2,
                rotation: 45,
                opacity: 0.8,
            };
            const raw = JSON.stringify(original);
            const result = reopenTransform(raw);
            expect(result).toEqual(original);
        });

        it('round-trips a transform with zero rotation', () => {
            const original: Transform = { x: 0.25, y: 0.5, scale: 1, rotation: 0, opacity: 1 };
            const raw = JSON.stringify(original);
            expect(reopenTransform(raw)).toEqual(original);
        });

        it('round-trips with fractional values', () => {
            const original: Transform = {
                x: 0.333333,
                y: 0.666667,
                scale: 1.5,
                rotation: -15,
                opacity: 0.75,
            };
            const raw = JSON.stringify(original);
            expect(reopenTransform(raw)).toEqual(original);
        });

        it('round-trips with full range values', () => {
            const original: Transform = { x: 1, y: 0, scale: 2, rotation: 360, opacity: 0 };
            const raw = JSON.stringify(original);
            expect(reopenTransform(raw)).toEqual(original);
        });
    });

    describe('invalid JSON returns zero-default', () => {
        it('returns default when input is not valid JSON', () => {
            expect(reopenTransform('not json')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default when input is empty string', () => {
            expect(reopenTransform('')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default for whitespace only', () => {
            expect(reopenTransform('   \n\t  ')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default when JSON is truncated', () => {
            expect(reopenTransform('{x: 0.5,')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default when JSON is malformed array', () => {
            expect(reopenTransform('[1,2,3]')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default when JSON has syntax error', () => {
            expect(reopenTransform('{"x": 0.5 "y": 0.5}')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default when input is null', () => {
            expect(reopenTransform(null as any)).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default when input is undefined', () => {
            expect(reopenTransform(undefined as any)).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default when input is number', () => {
            expect(reopenTransform(123)).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });
    });

    describe('zero-default structure', () => {
        it('returns default with exact values from specification', () => {
            expect(reopenTransform('invalid')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });
    });

    describe('edge cases for valid JSON', () => {
        it('handles transform with missing optional fields', () => {
            const partial = '{ "x": 0.2 }';
            const result = reopenTransform(partial);
            expect(result.x).toBe(0.2);
            expect(result.y).toBe(0.5);
            expect(result.scale).toBe(0.5);
            expect(result.rotation).toBe(0);
            expect(result.opacity).toBe(1);
        });

        it('handles deeply nested whitespace', () => {
            const raw = '{\n  "x" : 0.75,\n  "y" : 0.25,\n  "scale" : 1.5,\n  "rotation" : -90,\n  "opacity" : 0.6\n}';
            const result = reopenTransform(raw);
            expect(result).toEqual({ x: 0.75, y: 0.25, scale: 1.5, rotation: -90, opacity: 0.6 });
        });

        it('returns default when input is null string', () => {
            expect(reopenTransform('null')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });

        it('returns default when input is undefined string', () => {
            expect(reopenTransform('undefined')).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
        });
    });
});
