import { File } from 'node:buffer';
import { pickImageFromLibrary } from '../../src/capture/pickImage.web';

describe('pickImageFromLibrary (web)', () => {
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');

  afterEach(() => {
    jest.restoreAllMocks();
    if (documentDescriptor) {
      Object.defineProperty(globalThis, 'document', documentDescriptor);
    } else {
      delete (globalThis as { document?: Document }).document;
    }
    if (createObjectURLDescriptor) {
      Object.defineProperty(URL, 'createObjectURL', createObjectURLDescriptor);
    } else {
      delete (URL as { createObjectURL?: typeof URL.createObjectURL }).createObjectURL;
    }
  });

  function mockPicker(files: File[] = []) {
    const listeners: Record<string, () => void> = {};
    const input = {
      type: '',
      accept: '',
      style: { display: '' },
      files,
      parentNode: null as typeof body | null,
      addEventListener: jest.fn((event: string, listener: () => void) => {
        listeners[event] = listener;
      }),
      click: jest.fn(),
    };
    const body = {
      appendChild: jest.fn(() => { input.parentNode = body; }),
      removeChild: jest.fn(() => { input.parentNode = null; }),
    };
    const createElement = jest.fn().mockReturnValue(input);
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement, body },
    });
    return { input, body, createElement, listeners };
  }

  it('returns null when document is unavailable', async () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: undefined });
    await expect(pickImageFromLibrary()).resolves.toBeNull();
  });

  it('returns null when the change event has no selected files', async () => {
    const { input, body, createElement, listeners } = mockPicker();

    const result = pickImageFromLibrary();
    expect(createElement).toHaveBeenCalledWith('input');
    expect(input.type).toBe('file');
    expect(input.accept).toBe('image/*');
    expect(input.style.display).toBe('none');
    expect(body.appendChild).toHaveBeenCalledWith(input);
    expect(input.click).toHaveBeenCalledTimes(1);

    listeners.change();
    await expect(result).resolves.toBeNull();
    expect(body.removeChild).toHaveBeenCalledWith(input);
  });

  it('returns null when the picker emits cancel', async () => {
    const { input, body, listeners } = mockPicker();

    const result = pickImageFromLibrary();
    listeners.cancel();

    await expect(result).resolves.toBeNull();
    expect(body.removeChild).toHaveBeenCalledWith(input);
  });

  it('returns a blob URI for the selected file with its MIME type', async () => {
    const file = new File(['image data'], 'photo.png', { type: 'image/png' });
    const { input, body, listeners } = mockPicker([file]);
    const createObjectURL = jest.fn().mockReturnValue('blob:photo');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });

    const result = pickImageFromLibrary();
    listeners.change();

    await expect(result).resolves.toEqual({ uri: 'blob:photo' });
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledWith(file);
    expect(file.type).toBe('image/png');
    expect(body.removeChild).toHaveBeenCalledWith(input);
  });
});
