import { commitReview } from '../../src/capture/commitReview';
import { discardImage } from '../../src/capture/discardImage';
import { r } from '@/store';
import { AppError } from '../../src/store/result';

// #267: commitReview persists the chosen review image first and only discards the
// distinct unchosen image after a successful insert. Cleanup and the store are
// mocks — no real file is ever touched.
jest.mock('@/store', () => ({ r: { insertItem: jest.fn() } }));
jest.mock('../../src/capture/discardImage', () => ({ discardImage: jest.fn() }));
jest.mock('../../src/capture/removeBackground', () => ({ removeBackground: jest.fn() }));
jest.mock('@/log', () => ({ log: { warn: jest.fn(), error: jest.fn(), info: jest.fn() } }));

const mockInsert = r.insertItem as jest.Mock;
const mockDiscard = discardImage as jest.MockedFunction<typeof discardImage>;

const RAW = 'file:///captures/raw.jpg';
const CUT = 'file:///captures/cutout.png';
const removedReview = { rawUri: RAW, cutoutUri: CUT, removed: true };
const passthroughReview = { rawUri: RAW, cutoutUri: RAW, removed: false };

const item = (imagePath: string) => ({
   id: 1,
   type: 'other',
   name: 'New item',
   color: 'unknown',
   tags: ['draft', 'camera'],
   imagePath,
   thumbnailPath: imagePath,
   createdAt: '2026-01-01',
});

describe('commitReview', () => {
   beforeEach(() => {
      jest.clearAllMocks();
      mockInsert.mockImplementation(async (d: { imagePath: string }) => ({
         ok: true,
         value: item(d.imagePath),
      }));
   });

   it('saves the cutout and discards the original exactly once after insert', async () => {
      const res = await commitReview(removedReview, 'cutout', 'camera', 'top');
      expect(res.ok).toBe(true);
      expect(mockInsert).toHaveBeenCalledTimes(1);
      const draft = mockInsert.mock.calls[0][0];
      expect(draft.imagePath).toBe(CUT);
      expect(draft.thumbnailPath).toBe(CUT);
      expect(draft.tags).toEqual(['draft', 'camera', 'top']);
      expect(mockDiscard).toHaveBeenCalledTimes(1);
      expect(mockDiscard).toHaveBeenCalledWith(RAW);
      expect(mockInsert.mock.invocationCallOrder[0]).toBeLessThan(
         mockDiscard.mock.invocationCallOrder[0],
      );
   });

   it('saves the original and discards the cutout when keeping the original', async () => {
      const res = await commitReview(removedReview, 'original', 'library', '');
      expect(res.ok).toBe(true);
      const draft = mockInsert.mock.calls[0][0];
      expect(draft.imagePath).toBe(RAW);
      expect(draft.tags).toEqual(['draft', 'library']);
      expect(mockDiscard).toHaveBeenCalledTimes(1);
      expect(mockDiscard).toHaveBeenCalledWith(CUT);
      expect(mockInsert.mock.invocationCallOrder[0]).toBeLessThan(
         mockDiscard.mock.invocationCallOrder[0],
      );
   });

   it.each(['cutout', 'original'] as const)(
      'passthrough (%s) saves the shared URI and discards nothing',
      async (choice) => {
         const res = await commitReview(passthroughReview, choice, 'library', '');
         expect(res.ok).toBe(true);
         expect(mockInsert.mock.calls[0][0].imagePath).toBe(RAW);
         expect(mockDiscard).not.toHaveBeenCalled();
      },
   );

   it('returns a failed Result unchanged and never cleans up', async () => {
      const error = new AppError('INSERT_ITEM', 'disk full');
      mockInsert.mockResolvedValue({ ok: false, error });
      const res = await commitReview(removedReview, 'cutout', 'camera', '');
      expect(res).toEqual({ ok: false, error });
      if (!res.ok) expect(res.error.code).toBe('INSERT_ITEM');
      expect(mockDiscard).not.toHaveBeenCalled();
   });

   it('maps a thrown insert to a CAPTURE_SAVE AppError and never cleans up', async () => {
      mockInsert.mockRejectedValue(new Error('boom'));
      const res = await commitReview(removedReview, 'original', 'camera', '');
      expect(res.ok).toBe(false);
      if (!res.ok) {
         expect(res.error).toBeInstanceOf(AppError);
         expect(res.error.code).toBe('CAPTURE_SAVE');
         expect(res.error.message).toBe('boom');
      }
      expect(mockDiscard).not.toHaveBeenCalled();
   });

   it('preserves an existing code on a thrown insert', async () => {
      mockInsert.mockRejectedValue(Object.assign(new Error('bad'), { code: 'VALIDATION' }));
      const res = await commitReview(removedReview, 'cutout', 'camera', '');
      expect(!res.ok && res.error.code).toBe('VALIDATION');
      expect(mockDiscard).not.toHaveBeenCalled();
   });

   it('keeps a successful insert when cleanup throws', async () => {
      mockDiscard.mockImplementation(() => {
         throw new Error('cleanup failed');
      });
      const res = await commitReview(removedReview, 'cutout', 'camera', '');
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.value.imagePath).toBe(CUT);
      expect(mockDiscard).toHaveBeenCalledTimes(1);
      expect(mockInsert).toHaveBeenCalledTimes(1);
   });
});
