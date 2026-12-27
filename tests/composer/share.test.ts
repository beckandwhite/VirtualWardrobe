import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { shareKindFor, shareLook, persistLook, deleteLook } from '../../src/composer/share';
import { exportTryOn, downloadDataUri } from '../../src/composer/export';
import { r } from '../../src/store';
import { AppError } from '../../src/store/result';
import { IDENTITY_TRANSFORM, serializeTransform } from '../../src/pose/types';
import { log } from '../../src/log';
import type { TryOn } from '../../src/store';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('../../src/store', () => ({
    r: {
        insertItem: jest.fn(),
        insertBodyPhoto: jest.fn(),
        insertTryOn: jest.fn(),
        deleteTryOn: jest.fn(),
    },
}));
jest.mock('../../src/composer/export', () => ({
    exportTryOn: jest.fn(),
    downloadDataUri: jest.fn(),
}));

const platform = Platform as { OS: string };
const shareAsync = Sharing.shareAsync as jest.Mock;
const exportMock = exportTryOn as jest.Mock;
const downloadMock = downloadDataUri as jest.Mock;
const repo = r as unknown as {
    insertItem: jest.Mock;
    insertBodyPhoto: jest.Mock;
    insertTryOn: jest.Mock;
    deleteTryOn: jest.Mock;
};

const row = (outputPath: string | null = 'file:///look.png'): TryOn => ({
    id: 7,
    bodyPhotoId: 3,
    itemId: 5,
    transform: '{}',
    outputPath,
    createdAt: '2026-01-01T00:00:00Z',
});

let errorSpy: jest.SpyInstance;

beforeEach(() => {
    jest.clearAllMocks();
    platform.OS = 'ios';
    errorSpy = jest.spyOn(log, 'error').mockImplementation(() => {});
});

afterEach(() => {
    errorSpy.mockRestore();
});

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

describe('shareLook', () => {
    it.each([null, ''])('returns an error result when the look has no output path (%p)', async (outputPath) => {
        const look = row(outputPath);
        const res = await shareLook(look);
        expect(res).toEqual({
            kind: 'error',
            look,
            output: { kind: 'garment', outputPath: '', error: 'no output path' },
            error: 'no output path',
        });
        expect(shareAsync).not.toHaveBeenCalled();
        expect(downloadMock).not.toHaveBeenCalled();
    });

    it('downloads the data URI on web instead of opening the share sheet', async () => {
        platform.OS = 'web';
        const look = row('data:image/png;base64,AAA');
        const res = await shareLook(look);
        expect(downloadMock).toHaveBeenCalledWith('data:image/png;base64,AAA');
        expect(shareAsync).not.toHaveBeenCalled();
        expect(res).toEqual({
            kind: 'downloaded',
            look,
            output: { kind: 'composite', outputPath: 'data:image/png;base64,AAA' },
        });
    });

    it.each(['ios', 'android'])('opens the native share sheet on %s', async (os) => {
        platform.OS = os;
        shareAsync.mockResolvedValueOnce(undefined);
        const look = row();
        const res = await shareLook(look);
        expect(shareAsync).toHaveBeenCalledWith('file:///look.png');
        expect(downloadMock).not.toHaveBeenCalled();
        expect(res).toEqual({
            kind: 'shared',
            look,
            output: { kind: 'garment', outputPath: 'file:///look.png' },
        });
    });

    it('treats a cancelled share sheet as success, not an error', async () => {
        shareAsync.mockRejectedValueOnce(Object.assign(new Error('cancelled'), { code: 'SHARING_CANCELLED' }));
        const look = row();
        const res = await shareLook(look);
        expect(res.kind).toBe('shared');
        expect(res.output).toEqual({ kind: 'garment', outputPath: 'file:///look.png' });
        expect(errorSpy).not.toHaveBeenCalled();
    });

    it('returns an error result and logs when sharing genuinely fails', async () => {
        const failure = new Error('boom');
        shareAsync.mockRejectedValueOnce(failure);
        const look = row();
        const res = await shareLook(look);
        expect(res).toEqual({
            kind: 'error',
            look,
            output: { kind: 'garment', outputPath: 'file:///look.png', error: 'Error: boom' },
            error: 'Error: boom',
        });
        expect(errorSpy).toHaveBeenCalledWith('shareLook', 'sharing failed', failure);
    });

    it('handles a non-object rejection as a real failure', async () => {
        shareAsync.mockRejectedValueOnce(undefined);
        const res = await shareLook(row());
        expect(res.kind).toBe('error');
        expect(errorSpy).toHaveBeenCalledWith('shareLook', 'sharing failed', undefined);
    });
});

describe('persistLook', () => {
    const transform = IDENTITY_TRANSFORM;
    const wardrobeGarment = {
        id: 11,
        type: 'top' as const,
        name: 'Shirt',
        imagePath: 'file:///shirt.png',
        inWardrobe: true,
    };
    const catalogGarment = { ...wardrobeGarment, id: 99, imagePath: 'catalog://shirt', inWardrobe: false };
    const saved = row('file:///out.png');

    const okResult = <T>(value: T) => ({ ok: true as const, value });
    const failResult = (code: string) => ({ ok: false as const, error: new AppError(code, `${code} failed`) });

    beforeEach(() => {
        exportMock.mockResolvedValue({ kind: 'composite', outputPath: 'file:///out.png' });
        repo.insertItem.mockResolvedValue(okResult({ id: 42 }));
        repo.insertBodyPhoto.mockResolvedValue(okResult({ id: 3 }));
        repo.insertTryOn.mockResolvedValue(okResult(saved));
    });

    it('persists a wardrobe garment without inserting a new item', async () => {
        const res = await persistLook({ garment: wardrobeGarment, bodyPath: 'file:///body.jpg', transform });
        expect(exportMock).toHaveBeenCalledWith(
            { bodyUri: 'file:///body.jpg', garmentSource: 'file:///shirt.png', transform },
            expect.objectContaining({ w: expect.any(Number), h: expect.any(Number) }),
        );
        expect(repo.insertItem).not.toHaveBeenCalled();
        expect(repo.insertBodyPhoto).toHaveBeenCalledWith('file:///body.jpg');
        expect(repo.insertTryOn).toHaveBeenCalledWith(3, 11, serializeTransform(transform), 'file:///out.png');
        expect(res).toEqual({ look: saved, garmentSkipped: false });
    });

    it('inserts a catalog garment into the wardrobe and links the new item id', async () => {
        const res = await persistLook({ garment: catalogGarment, bodyPath: 'file:///body.jpg', transform });
        expect(exportMock).toHaveBeenCalledWith(
            expect.objectContaining({ garmentSource: { uri: 'catalog://shirt' } }),
            expect.anything(),
        );
        expect(repo.insertItem).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'top', name: 'Shirt', tags: ['catalog'], imagePath: 'catalog://shirt' }),
        );
        expect(repo.insertTryOn).toHaveBeenCalledWith(3, 42, serializeTransform(transform), 'file:///out.png');
        expect(res.look).toBe(saved);
    });

    it('carries the non-fatal garmentSkipped flag from the export', async () => {
        exportMock.mockResolvedValueOnce({ kind: 'composite', outputPath: 'file:///out.png', garmentSkipped: true });
        const res = await persistLook({ garment: wardrobeGarment, bodyPath: 'file:///body.jpg', transform });
        expect(res.garmentSkipped).toBe(true);
    });

    it('throws the export error before touching the store', async () => {
        exportMock.mockResolvedValueOnce({ kind: 'garment', outputPath: '', error: 'canvas failed' });
        await expect(
            persistLook({ garment: catalogGarment, bodyPath: 'file:///body.jpg', transform }),
        ).rejects.toThrow('canvas failed');
        expect(repo.insertItem).not.toHaveBeenCalled();
        expect(repo.insertBodyPhoto).not.toHaveBeenCalled();
    });

    it('throws a fallback error when the export produced no image', async () => {
        exportMock.mockResolvedValueOnce({ kind: 'garment', outputPath: '' });
        await expect(
            persistLook({ garment: wardrobeGarment, bodyPath: 'file:///body.jpg', transform }),
        ).rejects.toThrow('export produced no image');
    });

    it('aborts with the typed AppError when inserting the catalog garment fails (#115)', async () => {
        const failed = failResult('INSERT_ITEM');
        repo.insertItem.mockResolvedValueOnce(failed);
        await expect(
            persistLook({ garment: catalogGarment, bodyPath: 'file:///body.jpg', transform }),
        ).rejects.toBe(failed.error);
        expect(repo.insertBodyPhoto).not.toHaveBeenCalled();
        expect(repo.insertTryOn).not.toHaveBeenCalled();
    });

    it('propagates the typed AppError when inserting the body photo fails', async () => {
        const failed = failResult('INSERT_BODY_PHOTO');
        repo.insertBodyPhoto.mockResolvedValueOnce(failed);
        const p = persistLook({ garment: wardrobeGarment, bodyPath: 'file:///body.jpg', transform });
        await expect(p).rejects.toBeInstanceOf(AppError);
        await expect(p).rejects.toMatchObject({ code: 'INSERT_BODY_PHOTO' });
        expect(repo.insertTryOn).not.toHaveBeenCalled();
    });

    it('propagates the typed AppError when inserting the try-on fails', async () => {
        const failed = failResult('INSERT_TRY_ON');
        repo.insertTryOn.mockResolvedValueOnce(failed);
        await expect(
            persistLook({ garment: wardrobeGarment, bodyPath: 'file:///body.jpg', transform }),
        ).rejects.toBe(failed.error);
    });
});

describe('deleteLook', () => {
    it('deletes the try-on row', async () => {
        repo.deleteTryOn.mockResolvedValueOnce({ ok: true, value: undefined });
        await expect(deleteLook(7)).resolves.toBeUndefined();
        expect(repo.deleteTryOn).toHaveBeenCalledWith(7);
    });

    it('re-throws the typed AppError when the delete fails (#115)', async () => {
        const error = new AppError('DELETE_TRY_ON', 'delete failed');
        repo.deleteTryOn.mockResolvedValueOnce({ ok: false, error });
        await expect(deleteLook(7)).rejects.toBe(error);
    });
});
