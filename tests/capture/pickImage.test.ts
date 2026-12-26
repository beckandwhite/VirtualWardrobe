import * as ImagePicker from 'expo-image-picker';
import { pickImageFromLibrary } from '../../src/capture/pickImage';

// #261 · Native image-library picker logic. expo-image-picker is the only
// boundary: the real pickImageFromLibrary flow (permission gate → launch →
// cancel/asset guard) runs untouched, so denial, cancellation, missing assets
// and API rejections are all asserted without a device.

jest.mock('expo-image-picker', () => ({
  PermissionStatus: {
    GRANTED: 'granted',
    UNDETERMINED: 'undetermined',
    DENIED: 'denied',
  },
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

const mockRequestPermissions = jest.mocked(ImagePicker.requestMediaLibraryPermissionsAsync);
const mockLaunchLibrary = jest.mocked(ImagePicker.launchImageLibraryAsync);

const permission = (granted: boolean): ImagePicker.MediaLibraryPermissionResponse => ({
  status: granted ? ImagePicker.PermissionStatus.GRANTED : ImagePicker.PermissionStatus.DENIED,
  expires: 'never',
  granted,
  canAskAgain: true,
});

const asset = (uri: string): ImagePicker.ImagePickerAsset => ({
  uri,
  width: 100,
  height: 100,
});

describe('pickImageFromLibrary (native)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('launches the image library for images at 0.7 quality and returns the first asset URI', async () => {
    mockRequestPermissions.mockResolvedValue(permission(true));
    mockLaunchLibrary.mockResolvedValue({
      canceled: false,
      assets: [asset('file:///first.jpg'), asset('file:///second.jpg')],
    });

    await expect(pickImageFromLibrary()).resolves.toEqual({ uri: 'file:///first.jpg' });
    expect(mockLaunchLibrary).toHaveBeenCalledWith({ mediaTypes: 'images', quality: 0.7 });
  });

  it('returns null without launching when the library permission is denied', async () => {
    mockRequestPermissions.mockResolvedValue(permission(false));

    await expect(pickImageFromLibrary()).resolves.toBeNull();
    expect(mockLaunchLibrary).not.toHaveBeenCalled();
  });

  it('returns null when the user cancels the picker', async () => {
    mockRequestPermissions.mockResolvedValue(permission(true));
    mockLaunchLibrary.mockResolvedValue({ canceled: true, assets: null });

    await expect(pickImageFromLibrary()).resolves.toBeNull();
  });

  it('returns null when the result carries no assets at all', async () => {
    mockRequestPermissions.mockResolvedValue(permission(true));
    // The SDK types require `assets` on a successful result, but the
    // production guard (`!res.assets?.[0]`) must also survive runtimes that
    // omit the field entirely.
    mockLaunchLibrary.mockResolvedValue(
      { canceled: false } as unknown as ImagePicker.ImagePickerResult,
    );

    await expect(pickImageFromLibrary()).resolves.toBeNull();
  });

  it('returns null when the asset list is empty', async () => {
    mockRequestPermissions.mockResolvedValue(permission(true));
    mockLaunchLibrary.mockResolvedValue({ canceled: false, assets: [] });

    await expect(pickImageFromLibrary()).resolves.toBeNull();
  });

  it('propagates a rejection from the permission API without launching', async () => {
    mockRequestPermissions.mockRejectedValue(new Error('permission API down'));

    await expect(pickImageFromLibrary()).rejects.toThrow('permission API down');
    expect(mockLaunchLibrary).not.toHaveBeenCalled();
  });

  it('propagates a rejection from the library API', async () => {
    mockRequestPermissions.mockResolvedValue(permission(true));
    mockLaunchLibrary.mockRejectedValue(new Error('library API down'));

    await expect(pickImageFromLibrary()).rejects.toThrow('library API down');
  });
});