/**
 * Unit tests for pickImage.web.ts - Web image picker functionality
 * Tests three paths: SSR guard, cancel (no files), and success (file selected)
 */

import type { PickedImage } from '@/capture/pickImage';

// Mock the browser APIs that are needed for this web-only module
jest.mock('window', () => {
  const realWindow = global.window;
  return {
    ...realWindow,
    URL: {
      createObjectURL: jest.fn(),
    },
  };
});

describe('pickImageFromLibrary (Web)', () => {
  // ── Test Case 1: SSR Guard ─────────────────────────────────────────────────

  it('returns null when document is undefined (SSR guard)', async () => {
    const originalDocument = global.document;

    // Delete document to simulate SSR environment
    delete (global as any).document;

    const result = await import('@/capture/pickImage.web').then(m => m.pickImageFromLibrary());

    expect(result).toBeNull();

    // Restore for subsequent tests
    global.document = originalDocument;
  });

  it('returns null when document.createElement throws', async () => {
    // Save original document
    const originalDocument = global.document;

    // Create a mock that throws on createElement (simulating SSR-like behavior)
    const throwingDocument = {
      createElement: jest.fn(() => {
        throw new Error('Document not available');
      }),
      body: {
        appendChild: jest.fn(),
        removeChild: jest.fn(),
      } as any,
    };

    global.document = throwingDocument;

    const result = await import('@/capture/pickImage.web').then(m => m.pickImageFromLibrary());

    expect(result).toBeNull();

    // Restore for subsequent tests
    global.document = originalDocument;
  });

  // ── Test Case 2: Cancel (No files selected) ───────────────────────────────

  it('resolves to null when file picker is dismissed', async () => {
    const originalDocument = global.document;

    const mockInputElement = jest.fn().mockReturnValue({
      type: 'file' as const,
      accept: 'image/*',
      style: { display: 'none' },
      files: null, // No files - user cancelled
      dispatchEvent: jest.fn(),
      addEventListener: jest.fn((event: string, handler: EventListener) => {
        if (event === 'cancel') {
          // Simulate cancel event firing after a moment
          setTimeout(() => {
            handler({ type: 'cancel' } as any);
          }, 0);
        }
      }),
      click: jest.fn(),
    });

    const mockDocument = {
      createElement: mockInputElement,
      body: {
        appendChild: jest.fn(),
        removeChild: jest.fn(),
      },
    };

    global.document = mockDocument;

    const result = await import('@/capture/pickImage.web').then(m => m.pickImageFromLibrary());

    expect(result).toBeNull();

    // Restore for subsequent tests
    global.document = originalDocument;
  });

  // ── Test Case 3: Success (File selected) ───────────────────────────────────

  it('resolves to URI when file is successfully selected', async () => {
    const originalDocument = global.document;

    const mockFile = new File(['fake image data'], 'photo.jpg', {
      type: 'image/jpeg',
    });

    const mockInputElement = jest.fn().mockReturnValue({
      type: 'file' as const,
      accept: 'image/*',
      style: { display: 'none' },
      files: [mockFile], // File selected!
      dispatchEvent: jest.fn(),
      addEventListener: jest.fn((event: string, handler: EventListener) => {
        if (event === 'change') {
          // Simulate change event - this is how the real code detects file selection
          setTimeout(() => {
            const target = mockInputElement();
            handler({ target } as any);
          }, 0);
        }
      }),
      click: jest.fn(),
    });

    const mockDocument = {
      createElement: mockInputElement,
      body: {
        appendChild: jest.fn(),
        removeChild: jest.fn(),
      },
    };

    global.document = mockDocument;

    // Setup URL.createObjectURL to return a predictable result
    const createObjectUrlMock = (global.URL.createObjectURL as jest.Mock);
    createObjectUrlMock.mockReturnValueOnce(`blob://test-uri/photo.jpg`);

    const result = await import('@/capture/pickImage.web').then(m => m.pickImageFromLibrary());

    expect(result).toBeDefined();
    expect(typeof result?.uri).toBe('string');
    expect(createObjectUrlMock).toHaveBeenCalled();

    // Restore for subsequent tests
    global.document = originalDocument;
  });

  it('resolves with correct blob URL format from File object', async () => {
    const originalDocument = global.document;

    const mockPngFile = new File(['PNG data'], 'test.png', {
      type: 'image/png',
    });

    let changeHandlerCalled = false;

    const mockInputElement = jest.fn().mockReturnValue({
      type: 'file' as const,
      accept: 'image/*',
      style: { display: 'none' },
      files: [mockPngFile],
      addEventListener: jest.fn((event: string, handler: EventListener) => {
        if (event === 'change') {
          changeHandlerCalled = true;
          setTimeout(() => {
            const target = mockInputElement();
            handler({ target } as any);
          }, 0);
        }
      }),
      click: jest.fn(),
    });

    const mockDocument = {
      createElement: mockInputElement,
      body: {
        appendChild: jest.fn(),
      },
    };

    global.document = mockDocument;

    const result = await import('@/capture/pickImage.web').then(m => m.pickImageFromLibrary());

    expect(result).toBeDefined();
    expect(typeof result?.uri).toBe('string');
    expect(result?.uri).toContain('blob:');

    // Restore for subsequent tests
    global.document = originalDocument;
  });
});
