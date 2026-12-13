import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { makeThumbnail, THUMB_SIZE } from '../../src/store/thumbnail';

jest.mock('expo-image-manipulator', () => ({
   manipulateAsync: jest.fn(),
   SaveFormat: { PNG: 'png' },
}));

const mockManipulate = manipulateAsync as jest.MockedFunction<typeof manipulateAsync>;
const originalUri = 'file:///capture.jpg';
const thumbnailUri = 'file:///thumbnail.png';

describe('makeThumbnail', () => {
   beforeEach(() => mockManipulate.mockReset());
   afterEach(() => jest.restoreAllMocks());

   it('resizes to the default size as a PNG and returns the thumbnail URI', async () => {
      mockManipulate.mockResolvedValue({ uri: thumbnailUri, width: 400, height: 400 });

      await expect(makeThumbnail(originalUri)).resolves.toBe(thumbnailUri);
      expect(THUMB_SIZE).toBe(400);
      expect(mockManipulate).toHaveBeenCalledTimes(1);
      expect(mockManipulate).toHaveBeenCalledWith(
         originalUri,
         [{ resize: { width: THUMB_SIZE, height: THUMB_SIZE } }],
         { format: SaveFormat.PNG },
      );
   });

   it('uses the custom size for both dimensions', async () => {
      mockManipulate.mockResolvedValue({ uri: thumbnailUri, width: 200, height: 200 });

      await expect(makeThumbnail(originalUri, 200)).resolves.toBe(thumbnailUri);
      expect(mockManipulate).toHaveBeenCalledWith(
         originalUri,
         [{ resize: { width: 200, height: 200 } }],
         { format: SaveFormat.PNG },
      );
   });

   it('returns the original URI when manipulation fails', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockManipulate.mockRejectedValue(new Error('manipulation failed'));

      await expect(makeThumbnail(originalUri)).resolves.toBe(originalUri);
      expect(mockManipulate).toHaveBeenCalledTimes(1);
   });
});
