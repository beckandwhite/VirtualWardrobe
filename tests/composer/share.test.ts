import { shareKindFor } from '../../src/composer/share';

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
