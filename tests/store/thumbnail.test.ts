// #108 — test coverage for `makeThumbnail` in `src/store/thumbnail.ts`.
// Happy path and failure-fallback paths are now verified through mocked
// `expo-image-manipulator`, ensuring no real image processing occurs.

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { PNG: 'png' },
}));

import { makeThumbnail, THUMB_SIZE } from '@/store';

describe('M3 #108 · makeThumbnail', () => {
  // ── Happy path: calls manipulateAsync with resize action for THUMB_SIZE (400px) and SaveFormat.PNG, returns res.uri
  // ── Custom size: makeThumbnail(uri, 200) passes 200 as both width and height
  // ── Failure fallback: when manipulateAsync throws, makeThumbnail returns the original uri without rethrowing

  describe('makeThumbnail happy path', () => {
    it('returns res.uri when manipulation succeeds with default size (400px)', async () => {
      const mockUri = 'data:image/png;base64,ABC123';
      const manipulatedUri = 'data:image/png;base64,MANIPULATED';

      // Mock the happy path - manipulateAsync resolves successfully
      jest.mocked(manipulateAsync).mockResolvedValue({ uri: manipulatedUri });

      const result = await makeThumbnail(mockUri);

      expect(makeThumbnail).toBeCalledTimes(1);
      expect(manipulateAsync).toHaveBeenCalledWith(
        mockUri,
        expect.objectContaining({
          resize: expect.objectContaining({
            width: THUMB_SIZE, // 400px default
            height: THUMB_SIZE, // 400px default
          }),
        }),
        expect.objectContaining({ format: 'png' })
      );
      expect(result).toBe(manipulatedUri);
    });

    it('returns res.uri when manipulation succeeds with custom size (200px)', async () => {
      const mockUri = 'data:image/png;base64,ABC123';
      const manipulatedUri = 'data:image/png;base64,CUSTOM_SIZE_200';

      // Mock the happy path - manipulateAsync resolves successfully
      jest.mocked(manipulateAsync).mockResolvedValue({ uri: manipulatedUri });

      const result = await makeThumbnail(mockUri, 200);

      expect(makeThumbnail).toBeCalledTimes(1);
      expect(manipulateAsync).toHaveBeenCalledWith(
        mockUri,
        expect.objectContaining({
          resize: expect.objectContaining({
            width: 200,
            height: 200,
          }),
        }),
        expect.objectContaining({ format: 'png' })
      );
      expect(result).toBe(manipulatedUri);
    });

    it('passes correct arguments to manipulateAsync for standard thumbnail', async () => {
      const mockUri = 'file:///path/to/image.jpg';
      const fakeUri = 'data:image/png;base64,FALSE';

      jest.mocked(manipulateAsync).mockResolvedValue({ uri: fakeUri });

      await makeThumbnail(mockUri);

      expect(manipulateAsync).toHaveBeenCalledWith(
        mockUri,
        [{ resize: { width: THUMB_SIZE, height: THUMB_SIZE } }],
        { format: SaveFormat.PNG }
      );
    });
  });

  describe('makeThumbnail failure fallback', () => {
    it('returns original uri when manipulateAsync throws an error', async () => {
      const originalUri = 'data:image/png;base64,ORIGINAL';
      const fakeError = new Error('Manipulation failed: unsupported format');

      // Mock the failure path - manipulateAsync rejects/throws
      jest.mocked(manipulateAsync).mockRejectedValue(fakeError);

      const result = await makeThumbnail(originalUri);

      expect(manipulateAsync).toHaveBeenCalledWith(
        originalUri,
        expect.any(Object),
        expect.any(Object)
      );
      // Most important: returns original uri WITHOUT rethrowing
      expect(result).toBe(originalUri);
    });

    it('returns original uri when manipulateAsync throws TypeError', async () => {
      const originalUri = 'data:image/jpeg;base64,JPEG_DATA';
      const fakeError = new TypeError('Invalid image data');

      jest.mocked(manipulateAsync).mockRejectedValue(fakeError);

      const result = await makeThumbnail(originalUri);

      expect(result).toBe(originalUri);
    });

    it('returns original uri when manipulateAsync throws generic error', async () => {
      const originalUri = 'file:///photos/capture.png';
      const fakeError = new Error('Network error: could not access device media');

      jest.mocked(manipulateAsync).mockRejectedValue(fakeError);

      const result = await makeThumbnail(originalUri);

      expect(result).toBe(originalUri);
    });
  });
});
