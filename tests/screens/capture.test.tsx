/**
 * CaptureScreen integration tests.
 *
 * Covers: initial capture UI (photo button, hint chips), review step with and
 * without background removal, finalize paths (use cutout / keep original),
 * and permission denial / cancel (no save, no navigation). #267: a failed save
 * keeps the review for a retry and shows `capture.saveFailed`; concurrent review
 * actions are latched so at most one insert and one navigation happen.
 *
 * Mock pattern: each jest.mock factory creates its own jest.fn() instances so no
 * outer-scope variable is referenced (babel-jest-hoist only hoists declarations, not
 * chained initializers, making outer-scope references unreliable). References are
 * obtained via import after the mocks are registered.
 */
import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';

// ── module-level mocks ────────────────────────────────────────────────────────

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));

jest.mock('@/store', () => ({
  r: { insertItem: jest.fn() },
}));

// The screen commits through the real `@/capture/commitReview`, which imports its
// collaborators by file; the barrel mock re-exports the same mock instances.
jest.mock('@/capture/processCapture', () => ({
  processCaptureImage: jest.fn(),
  resolveReviewChoice: jest.fn(),
}));
jest.mock('@/capture/discardImage', () => ({ discardImage: jest.fn() }));

jest.mock('@/capture', () => {
  const pc = require('@/capture/processCapture');
  const di = require('@/capture/discardImage');
  return {
    useCapture: jest.fn().mockReturnValue({ cameraAvailable: false, takePhoto: jest.fn() }),
    processCaptureImage: pc.processCaptureImage,
    discardImage: di.discardImage,
    resolveReviewChoice: pc.resolveReviewChoice,
  };
});

jest.mock('@/capture/FilePickerButton', () => {
  const { TouchableOpacity, Text } = require('react-native');
  function FilePickerButtonMock({ children, onPick, disabled }: any) {
    return (
      <TouchableOpacity testID="file-picker" disabled={disabled} onPress={() => onPick('blob:///test-uri')}>
        <Text>{children}</Text>
      </TouchableOpacity>
    );
  }
  return FilePickerButtonMock;
});

jest.mock('@/i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

// ── imports: get references to mock instances via the mocked modules ──────────
import { router } from 'expo-router';
import { r } from '@/store';
import * as captureModule from '@/capture';
import CaptureScreen from '../../app/capture';

const mockRouter = router as jest.Mocked<typeof router>;
const mockInsertItem = r.insertItem as jest.Mock;
const mockUseCapture = captureModule.useCapture as jest.Mock;
const mockProcessCapture = captureModule.processCaptureImage as jest.Mock;
const mockResolveReviewChoice = captureModule.resolveReviewChoice as jest.Mock;
const mockDiscard = captureModule.discardImage as jest.Mock;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// The composite `onPress` handler of the touchable wrapping `el`, captured from
// the current render. Invoking captured handlers back-to-back inside one act()
// simulates presses that land before React re-renders the disabled state, so
// only the ref latch can stop the extras.
function pressHandler(el: any): () => unknown {
  let fiber = el.unstable_fiber;
  while (fiber) {
    if (typeof fiber.memoizedProps?.onPress === 'function') return fiber.memoizedProps.onPress;
    fiber = fiber.return;
  }
  throw new Error('no onPress handler found');
}

// Capture a photo whose background was removed and wait for the review step.
async function renderInReview() {
  const mockTakePhoto = jest.fn().mockResolvedValue({ uri: 'file:///raw.jpg', source: 'library' });
  mockUseCapture.mockReturnValue({ cameraAvailable: false, takePhoto: mockTakePhoto });
  mockProcessCapture.mockResolvedValue({ uri: 'file:///cutout.png', removed: true });
  mockResolveReviewChoice.mockReturnValue({ keptUri: 'file:///cutout.png', discardUri: 'file:///raw.jpg' });
  const utils = await render(<CaptureScreen />);
  await fireEvent.press(utils.getByText('capture.photo'));
  await waitFor(() => expect(utils.getByText('capture.bg.useCutout')).toBeTruthy());
  return utils;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('CaptureScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset to sensible defaults after clearAllMocks wipes call records.
    mockUseCapture.mockReturnValue({ cameraAvailable: false, takePhoto: jest.fn() });
    mockProcessCapture.mockResolvedValue({ uri: 'file:///raw.jpg', removed: false });
    mockResolveReviewChoice.mockReturnValue({ keptUri: 'file:///raw.jpg', discardUri: null });
    mockInsertItem.mockResolvedValue({ ok: true, value: { id: 42 } });
  });

  // ── initial state ──────────────────────────────────────────────────────────

  it('renders the title', async () => {
    const { getByText } = await render(<CaptureScreen />);
    expect(getByText('capture.title')).toBeTruthy();
  });

  it('renders hint type chips', async () => {
    const { getByText } = await render(<CaptureScreen />);
    expect(getByText('top')).toBeTruthy();
    expect(getByText('shoes')).toBeTruthy();
  });

  it('toggles a hint chip on press and deselects on second press', async () => {
    const { getByText } = await render(<CaptureScreen />);
    const chip = getByText('top');
    await fireEvent.press(chip);
    await fireEvent.press(chip);
    expect(getByText('top')).toBeTruthy();
  });

  // ── capture → review state ─────────────────────────────────────────────────

  it('enters review state after a capture with no bg removal', async () => {
    const mockTakePhoto = jest.fn().mockResolvedValue({ uri: 'file:///raw.jpg', source: 'library' });
    mockUseCapture.mockReturnValue({ cameraAvailable: false, takePhoto: mockTakePhoto });
    mockProcessCapture.mockResolvedValue({ uri: 'file:///raw.jpg', removed: false });
    const { getByText } = await render(<CaptureScreen />);
    await fireEvent.press(getByText('capture.photo'));
    await waitFor(() => {
      expect(getByText('capture.bg.failed')).toBeTruthy();
      expect(getByText('capture.bg.keepOriginal')).toBeTruthy();
    });
    expect(() => getByText('capture.bg.useCutout')).toThrow();
  });

  it('shows "Use cutout" when background was successfully removed', async () => {
    const mockTakePhoto = jest.fn().mockResolvedValue({ uri: 'file:///raw.jpg', source: 'library' });
    mockUseCapture.mockReturnValue({ cameraAvailable: false, takePhoto: mockTakePhoto });
    mockProcessCapture.mockResolvedValue({ uri: 'file:///cutout.png', removed: true });
    const { getByText } = await render(<CaptureScreen />);
    await fireEvent.press(getByText('capture.photo'));
    await waitFor(() => {
      expect(getByText('capture.bg.removed')).toBeTruthy();
      expect(getByText('capture.bg.useCutout')).toBeTruthy();
      expect(getByText('capture.bg.keepOriginal')).toBeTruthy();
    });
  });

  // ── cancel / denial ────────────────────────────────────────────────────────

  it('stays on the capture screen when takePhoto is cancelled', async () => {
    const mockTakePhoto = jest.fn().mockResolvedValue(null);
    mockUseCapture.mockReturnValue({ cameraAvailable: false, takePhoto: mockTakePhoto });
    const { getByText, queryByText } = await render(<CaptureScreen />);
    await fireEvent.press(getByText('capture.photo'));
    await new Promise((r) => setTimeout(r, 50));
    expect(queryByText('capture.bg.keepOriginal')).toBeNull();
    expect(getByText('capture.photo')).toBeTruthy();
    expect(mockInsertItem).not.toHaveBeenCalled();
  });

  // ── finalize (review → save + navigate) ───────────────────────────────────

  it('saves item and navigates after keeping the original', async () => {
    const mockTakePhoto = jest.fn().mockResolvedValue({ uri: 'file:///raw.jpg', source: 'library' });
    mockUseCapture.mockReturnValue({ cameraAvailable: false, takePhoto: mockTakePhoto });
    mockProcessCapture.mockResolvedValue({ uri: 'file:///raw.jpg', removed: false });
    mockResolveReviewChoice.mockReturnValue({ keptUri: 'file:///raw.jpg', discardUri: null });
    const { getByText } = await render(<CaptureScreen />);
    await fireEvent.press(getByText('capture.photo'));
    await waitFor(() => expect(getByText('capture.bg.keepOriginal')).toBeTruthy());
    await fireEvent.press(getByText('capture.bg.keepOriginal'));
    await waitFor(() => expect(mockInsertItem).toHaveBeenCalledTimes(1));
    expect(mockRouter.replace).toHaveBeenCalledWith('/wardrobe');
  });

  it('saves the cutout URI when "Use cutout" is chosen', async () => {
    const mockTakePhoto = jest.fn().mockResolvedValue({ uri: 'file:///raw.jpg', source: 'library' });
    mockUseCapture.mockReturnValue({ cameraAvailable: false, takePhoto: mockTakePhoto });
    mockProcessCapture.mockResolvedValue({ uri: 'file:///cutout.png', removed: true });
    mockResolveReviewChoice.mockReturnValue({ keptUri: 'file:///cutout.png', discardUri: 'file:///raw.jpg' });
    const { getByText } = await render(<CaptureScreen />);
    await fireEvent.press(getByText('capture.photo'));
    await waitFor(() => expect(getByText('capture.bg.useCutout')).toBeTruthy());
    await fireEvent.press(getByText('capture.bg.useCutout'));
    await waitFor(() => expect(mockInsertItem).toHaveBeenCalledTimes(1));
    const inserted = mockInsertItem.mock.calls[0][0];
    expect(inserted.imagePath).toBe('file:///cutout.png');
  });

  // ── #267: persist before cleanup, retry-safe review ───────────────────────

  it('keeps the review and both images when the insert returns a failed Result', async () => {
    mockInsertItem.mockResolvedValue({ ok: false, error: { code: 'INSERT_ITEM', message: 'x' } });
    const { getByText } = await renderInReview();
    await fireEvent.press(getByText('capture.bg.useCutout'));
    await waitFor(() => expect(getByText('capture.saveFailed')).toBeTruthy());
    expect(getByText('capture.bg.useCutout')).toBeTruthy();
    expect(getByText('capture.bg.keepOriginal')).toBeTruthy();
    expect(mockDiscard).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('keeps the review when the insert throws', async () => {
    mockInsertItem.mockRejectedValue(new Error('boom'));
    const { getByText } = await renderInReview();
    await fireEvent.press(getByText('capture.bg.keepOriginal'));
    await waitFor(() => expect(getByText('capture.saveFailed')).toBeTruthy());
    expect(getByText('capture.bg.keepOriginal')).toBeTruthy();
    expect(mockDiscard).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('saves on retry after a failure, cleans up once and navigates once', async () => {
    mockInsertItem
      .mockResolvedValueOnce({ ok: false, error: { code: 'INSERT_ITEM', message: 'x' } })
      .mockResolvedValueOnce({ ok: true, value: { id: 7 } });
    const { getByText, queryByText } = await renderInReview();
    await fireEvent.press(getByText('capture.bg.useCutout'));
    await waitFor(() => expect(getByText('capture.saveFailed')).toBeTruthy());
    await fireEvent.press(getByText('capture.bg.useCutout'));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    expect(mockRouter.replace).toHaveBeenCalledWith('/wardrobe');
    expect(mockInsertItem).toHaveBeenCalledTimes(2);
    expect(mockInsertItem.mock.calls[1][0].imagePath).toBe('file:///cutout.png');
    expect(mockDiscard).toHaveBeenCalledTimes(1);
    expect(mockDiscard).toHaveBeenCalledWith('file:///raw.jpg');
    expect(queryByText('capture.saveFailed')).toBeNull();
  });

  it('latches rapid concurrent review actions to one insert and one navigation', async () => {
    const pending = deferred<{ ok: true; value: { id: number } }>();
    mockInsertItem.mockReturnValue(pending.promise);
    const { getByText } = await renderInReview();
    const useCutout = pressHandler(getByText('capture.bg.useCutout'));
    const keepOriginal = pressHandler(getByText('capture.bg.keepOriginal'));
    const retry = pressHandler(getByText('capture.bg.retry'));
    mockProcessCapture.mockClear();
    await act(async () => {
      useCutout();
      useCutout();
      keepOriginal();
      retry();
    });
    expect(mockInsertItem).toHaveBeenCalledTimes(1);
    expect(mockProcessCapture).not.toHaveBeenCalled();
    await act(async () => {
      pending.resolve({ ok: true, value: { id: 1 } });
    });
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledTimes(1));
    expect(mockInsertItem).toHaveBeenCalledTimes(1);
    expect(mockDiscard).toHaveBeenCalledTimes(1);
  });

  it('blocks saving while a background-removal retry is pending', async () => {
    const { getByText } = await renderInReview();
    const pending = deferred<{ uri: string; removed: boolean }>();
    mockProcessCapture.mockReturnValue(pending.promise);
    const useCutout = pressHandler(getByText('capture.bg.useCutout'));
    const retry = pressHandler(getByText('capture.bg.retry'));
    await act(async () => {
      retry();
      useCutout();
      retry();
    });
    expect(mockInsertItem).not.toHaveBeenCalled();
    expect(mockProcessCapture).toHaveBeenCalledTimes(2); // capture + one retry
    await act(async () => {
      pending.resolve({ uri: 'file:///cutout2.png', removed: true });
    });
    // The latch is released: a save now goes through.
    mockResolveReviewChoice.mockReturnValue({ keptUri: 'file:///cutout2.png', discardUri: 'file:///raw.jpg' });
    await fireEvent.press(getByText('capture.bg.useCutout'));
    await waitFor(() => expect(mockInsertItem).toHaveBeenCalledTimes(1));
    expect(mockInsertItem.mock.calls[0][0].imagePath).toBe('file:///cutout2.png');
  });
});
