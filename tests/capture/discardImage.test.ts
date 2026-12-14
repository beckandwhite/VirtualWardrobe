import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { discardImage } from '../../src/capture/discardImage';

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('expo-file-system', () => ({ File: jest.fn() }));

const mockPlatform = Platform as { OS: string };
const mockFile = {
   exists: true,
   delete: jest.fn(),
};
const mockFileConstructor = jest.mocked(File);

describe('discardImage', () => {
   let revokeObjectURL: jest.SpiedFunction<typeof URL.revokeObjectURL>;

   beforeEach(() => {
      jest.clearAllMocks();
      mockPlatform.OS = 'web';
      mockFile.exists = true;
      mockFile.delete.mockReset();
      mockFileConstructor.mockImplementation(() => mockFile as unknown as File);
      revokeObjectURL = jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
   });

   afterEach(() => {
      jest.restoreAllMocks();
   });

   it('revokes blob URLs on web without accessing the file system', () => {
      discardImage('blob:captured-image');

      expect(revokeObjectURL).toHaveBeenCalledWith('blob:captured-image');
      expect(mockFileConstructor).not.toHaveBeenCalled();
   });

   it('does not revoke or delete non-blob URLs on web', () => {
      discardImage('https://example.com/image.jpg');

      expect(revokeObjectURL).not.toHaveBeenCalled();
      expect(mockFileConstructor).not.toHaveBeenCalled();
   });

   it.each(['ios', 'android'])('deletes an existing file on %s', (os) => {
      mockPlatform.OS = os;

      discardImage('file:///capture.jpg');

      expect(mockFileConstructor).toHaveBeenCalledWith('file:///capture.jpg');
      expect(mockFile.delete).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).not.toHaveBeenCalled();
   });

   it('does not delete a missing native file', () => {
      mockPlatform.OS = 'ios';
      mockFile.exists = false;

      discardImage('file:///missing.jpg');

      expect(mockFileConstructor).toHaveBeenCalledWith('file:///missing.jpg');
      expect(mockFile.delete).not.toHaveBeenCalled();
   });

   it.each(['web', 'ios'])('ignores an empty URI on %s', (os) => {
      mockPlatform.OS = os;

      discardImage('');

      expect(revokeObjectURL).not.toHaveBeenCalled();
      expect(mockFileConstructor).not.toHaveBeenCalled();
   });

   it('warns without throwing when native deletion fails', () => {
      mockPlatform.OS = 'ios';
      const error = new Error('delete failed');
      mockFile.delete.mockImplementation(() => {
         throw error;
      });
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

      expect(() => discardImage('file:///capture.jpg')).not.toThrow();
      expect(mockFile.delete).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith('[discardImage] failed (ignored)', error);
   });
});
