import { pickImageFromLibrary } from '../../src/capture/pickImage.web';

describe('pickImageFromLibrary', () => {
  beforeEach(() => {
    jest.resetModules();
    // Ensure DOM is available
    document.body.innerHTML = '';
  });

  it('returns null when document is undefined (SSR check)', async () => {
    const originalDocument = global.document;
    // @ts-ignore
    delete global.document;

    const result = await pickImageFromLibrary();
    expect(result).toBeNull();

    global.document = originalDocument;
  });

  it('returns null when document.createElement throws', async () => {
    jest.spyOn(document, 'createElement').mockImplementation(() => {
      throw new Error('Mocked Error');
    });

    const result = await pickImageFromLibrary();
    expect(result).toBeNull();

    jest.spyOn(document, 'createElement').mockRestore();
  });

  it('resolves with a URI when a file is selected', async () => {
    const mockFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
    const mockUrl = 'blob:http://localhost/test.jpg';

    // Mock URL.createObjectURL
    global.URL.createObjectURL = jest.fn().mockReturnValue(mockUrl);

    const promise = pickImageFromLibrary();

    // Simulate the 'change' event
    const input = document.createElement('input');
    input.files = [mockFile];
    
    // Trigger the change event manually
    input.dispatchEvent(new Event('change'));

    const result = await promise;
    expect(result).toEqual({ uri: mockUrl });
    expect(global.URL.createObjectURL).toHaveBeenCalledWith(mockFile);
  });

  it('resolves with null when the picker is cancelled', async () => {
    const promise = pickImageFromLibrary();

    // Simulate the 'cancel' event
    const input = document.createElement('input');
    input.dispatchEvent(new Event('cancel'));

    const result = await promise;
    expect(result).toBeNull();
  });

  it('cleans up the input element after completion', async () => {
    const promise = pickImageFromLibrary();
    
    const input = document.createElement('input');
    input.dispatchEvent(new Event('change'));
    
    await promise;
    expect(document.body.children.length).toBe(0);
  });
});
