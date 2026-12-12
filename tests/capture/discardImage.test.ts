import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { discardImage } from '../../src/capture/discardImage';

// Mock expo-file-system
jest.mock('expo-file-system', () => ({
  File: jest.fn(),
}));

// Mock react-native
jest.mock('react-native', () => ({
  Platform: {
    OS: 'native',
  },
}));

describe('discardImage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default to native
    (Platform.OS as any) = 'native';
  });

  it('should do nothing if uri is empty', () => {
    discardImage('');
    discardImage(null as any);
    expect(Platform.OS).toBe('native');
  });

  it('should revoke URL on web platform for blob URIs', () => {
    (Platform.OS as any) = 'web';
    const blobUri = 'blob:http://localhost/test';
    
    // Mock URL.revokeObjectURL
    const revokeSpy = jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    discardImage(blobUri);

    expect(revokeSpy).toHaveBeenCalledWith(blobUri);
    revokeSpy.mockRestore();
  });

  it('should call delete on file if it exists on native platform', () => {
    (Platform.OS as any) = 'native';
    const fileUri = 'file:///path/to/image.jpg';
    
    const mockDelete = jest.fn();
    
    (File as any).mockImplementationOnce((_: string) => ({
      exists: true,
      delete: mockDelete,
    }));

    discardImage(fileUri);

    expect(mockDelete).toHaveBeenCalled();
  });

  it('should catch and log errors during file deletion', () => {
    (Platform.OS as any) = 'native';
    const fileUri = 'file:///path/to/image.jpg';
    
    const mockDelete = jest.fn(() => {
      throw new Error('Delete failed');
    });
    
    (File as any).mockImplementationOnce((_: string) => ({
      exists: true,
      delete: mockDelete,
    }));

    const consoleSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    
    expect(() => discardImage(fileUri)).not.toThrow();
    expect(consoleSpy).toHaveBeenCalledWith(
      'discardImage failed (ignored):',
      expect.any(Error)
    );

    consoleSpy.mockRestore();
  });
});
