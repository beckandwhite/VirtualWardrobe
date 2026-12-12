import { makeThumbnail, THUMB_SIZE } from '../../src/store/thumbnail';
import * as ImageManipulator from 'expo-image-manipulator';

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: {
    PNG: 'png',
  },
}));

describe('makeThumbnail', () => {
  const mockUri = 'file:///path/to/image.jpg';
  const mockThumbUri = 'file:///path/to/thumb.png';

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('returns the thumb URI when using the default size', async () => {
    (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValue({
      uri: mockThumbUri,
    });

    const result = await makeThumbnail(mockUri);

    expect(result).toBe(mockThumbUri);
    expect(ImageManipulator.manipulateAsync).toHaveBeenCalledWith(
      mockUri,
      [{ resize: { width: THUMB_SIZE, height: THUMB_SIZE } }],
      { format: 'png' }
    );
  });

  it('returns the thumb URI when using a custom size', async () => {
    const customSize = 200;
    (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValue({
      uri: mockThumbUri,
    });

    const result = await makeThumbnail(mockUri, customSize);

    expect(result).toBe(mockThumbUri);
    expect(ImageManipulator.manipulateAsync).toHaveBeenCalledWith(
      mockUri,
      [{ resize: { width: customSize, height: customSize } }],
      { format: 'png' }
    );
  });

  it('returns the original URI when manipulateAsync fails', async () => {
    (ImageManipulator.manipulateAsync as jest.Mock).mockRejectedValue(
      new Error('Manipulation failed')
    );

    const result = await makeThumbnail(mockUri);

    expect(result).toBe(mockUri);
    expect(ImageManipulator.manipulateAsync).toHaveBeenCalled();
  });
});
