import { reopenTransform, shareKindFor } from '../../src/composer/share';
import { serializeTransform } from '../../src/composer/transform';
import type { Transform } from '../../src/pose/types';

jest.mock('react-native', () => ({}));
jest.mock('expo-sharing', () => ({}));
jest.mock('../../src/store', () => ({}));
jest.mock('../../src/composer/export', () => ({}));

describe('shareKindFor', () => {
    it.each([
        ['web', 'download'],
        ['ios', 'sheet'],
        ['android', 'sheet'],
        ['harmony', 'sheet'],
    ] as const)('returns the expected sharing kind on %s', (os, expected) => {
        expect(shareKindFor(os, { kind: 'garment', outputPath: 'x' })).toBe(expected);
    });

    it.each(['web', 'ios', 'android', 'harmony'] as const)(
        'returns an error for an empty output path on %s',
        (os) => {
            expect(shareKindFor(os, { kind: 'garment', outputPath: '' })).toBe('error');
        },
    );
});

describe('reopenTransform', () => {
    it('reopens a serialized transform', () => {
        const transform: Transform = { x: 0.33, y: 0.66, scale: 1.4, rotation: -12, opacity: 0.8 };
        expect(reopenTransform(serializeTransform(transform))).toEqual(transform);
    });

    it.each(['not json', ''])('returns the default for invalid JSON %p', (raw) => {
        expect(reopenTransform(raw)).toEqual({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 });
    });
});
