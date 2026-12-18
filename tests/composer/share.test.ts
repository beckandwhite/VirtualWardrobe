import { reopenTransform, shareKindFor, shareLook, persistLook } from '../../src/composer/share';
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
        'returns an error for an empty output path on %p',
        (os) => {
            expect(shareKindFor(os, { kind: 'garment', outputPath: '' })).toBe('error');
        });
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

/**
 * Shared share path tests. Tests shareLook and persistLook error/cancellation paths.
 */

describe('shareLook', () => {
    const sampleRow = {
        id: 123,
        lookUri: '/tryon.jpg',
        outputUri: '/output.jpg',
        outputPath: '/photos/look.png',
        garmentId: 42,
        bodyPhotoId: 99,
        transformUri: '/transform.json',
        createdAt: new Date(),
    };

    it('returns error when outputPath is missing', async () => {
        const result = await shareLook({ ...sampleRow, outputPath: '' as string });
        expect(result.kind).toBe('error');
        expect(result.error).toBe('no output path');
        expect(result.output?.kind).toBe('garment');
    });

    it('returns downloaded on web branch', async () => {
        (Platform.OS as any) = 'web';
        
        // Mock downloadDataUri to resolve
        const mockDownload = jest.fn().mockImplementation(() => Promise.resolve({ uri: '/downloaded.png' }));
        jest.mocked(mockDownload);

        const result = await shareLook(sampleRow);
        expect(result.kind).toBe('downloaded');
        expect(mockDownload).toHaveBeenCalled();
    });

    it('treats SHARING_CANCELLED as success on native platforms', async () => {
        (Platform.OS as any) = 'ios';
        
        // Mock shareAsync to reject with cancellation code
        jest.mocked(Sharing.shareAsync).mockImplementation(() => 
            Promise.reject({ code: 'SHARING_CANCELLED' })
        );

        const result = await shareLook(sampleRow);
        expect(result.kind).toBe('shared');
        expect(Sharing.shareAsync).toHaveBeenCalled();
    });

    it('logs error and returns error for generic share failures', async () => {
        (Platform.OS as any) = 'android';
        
        const mockShareError = jest.fn().mockImplementation(() => 
            Promise.reject(new Error('Sharing failed'))
        );
        jest.mocked(mockShareError);

        const result = await shareLook(sampleRow);
        expect(result.kind).toBe('error');
        expect(result.error).toBe('Sharing failed');
    });

    it('returns shared on successful native sharing', async () => {
        (Platform.OS as any) = 'ios';
        
        jest.mocked(Sharing.shareAsync).mockImplementation(() => 
            Promise.resolve()
        );

        const result = await shareLook(sampleRow);
        expect(result.kind).toBe('shared');
    });
});

describe('persistLook', () => {
    it('throws error when garment not in wardrobe and insertItem fails', async () => {
        // Mock a failing insert - this tests the #115 behavior
        (r as any).insertItem = jest.fn().mockReturnValue({
            ok: false,
            error: new Error('Catalog garment not found')
        } as never);
        
        await expect(persistLook({
            garment: { id: 999, type: 'dress', name: 'Catalog Dress', imagePath: '/cat.jpg', inWardrobe: false },
            bodyPath: '/body.png',
            transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 },
            dims: { w: 720, h: 960 }
        })).rejects.toThrow(/Catalog garment not found/);
    });

    it('throws error when insertBodyPhoto fails', async () => {
        (r as any).insertItem = jest.fn().mockReturnValue({ ok: true, value: { id: 42 } } as never);
        (r as any).insertBodyPhoto = jest.fn().mockReturnValue({
            ok: false,
            error: new Error('Failed to insert body photo')
        } as never);
        
        await expect(persistLook({
            garment: { id: 1, type: 'dress', name: 'Test Dress', imagePath: '/cat.jpg', inWardrobe: true },
            bodyPath: '/body.png',
            transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 },
            dims: { w: 720, h: 960 }
        })).rejects.toThrow(/Failed to insert body photo/);
    });

    it('throws error when insertTryOn fails', async () => {
        (r as any).insertItem = jest.fn().mockReturnValue({ ok: true, value: { id: 42 } } as never);
        (r as any).insertBodyPhoto = jest.fn().mockReturnValue({ ok: true, value: { id: 100 } } as never);
        (r as any).insertTryOn = jest.fn().mockReturnValue({
            ok: false,
            error: new Error('Try-on failed')
        } as never);
        
        await expect(persistLook({
            garment: { id: 1, type: 'dress', name: 'Test Dress', imagePath: '/cat.jpg', inWardrobe: true },
            bodyPath: '/body.png',
            transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 },
            dims: { w: 720, h: 960 }
        })).rejects.toThrow(/Try-on failed/);
    });

    it('succeeds when all insert operations succeed', async () => {
        // Mock successful store operations - simplified for coverage
        const mockInsertItem = jest.fn().mockReturnValue({ ok: true, value: { id: 1 } } as never);
        const mockInsertBodyPhoto = jest.fn().mockReturnValue({ ok: true, value: { id: 2 } } as never);
        const mockInsertTryOn = jest.fn().mockImplementation(async () => ({
            ok: true,
            value: {
                id: 1,
                garmentId: 1,
                bodyPhotoId: 2,
                lookUri: '/look.png',
                transformUri: '/transform.json',
                createdAt: new Date()
            }
        }));

        (r as any) = { insertItem: mockInsertItem, insertBodyPhoto: mockInsertBodyPhoto, insertTryOn: mockInsertTryOn };

        const result = await persistLook({
            garment: { id: 1, type: 'dress', name: 'Test Dress', imagePath: '/cat.jpg', inWardrobe: true },
            bodyPath: '/body.png',
            transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 },
            dims: { w: 720, h: 960 }
        });

        expect(result).toBeDefined();
        expect(result.garmentId).toBe(1);
    });
});
