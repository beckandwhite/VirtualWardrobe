import { renderHook, waitFor, act } from '@testing-library/react-native';
import { useStudio } from '@/studio/useStudio';
import { r } from '@/store';
import * as pose from '@/pose';
import { persistLook, shareLook } from '@/composer/share';
import { noticeForShare } from '@/composer/notice';
import { resolveGarmentSize } from '@/studio/garmentSize';

jest.mock('@/store', () => ({
  r: {
    getSetting: jest.fn(),
    getItem: jest.fn(),
    listItems: jest.fn(),
    listStoreItems: jest.fn(),
  },
}));

jest.mock('@/pose', () => ({
  createPoseProvider: jest.fn().mockReturnValue({}),
  safeEstimate: jest.fn().mockResolvedValue([
    { name: 'nose', x: 0.5, y: 0.2 },
  ]),
}));

jest.mock('@/composer', () => ({
  autoTransformFor: jest.fn().mockReturnValue({
    x: 0.5,
    y: 0.5,
    scale: 0.7,
    rotation: 10,
    opacity: 1,
  }),
  clampTransform: (transform: unknown) => transform,
  IDENTITY_TRANSFORM: {
    x: 0.5,
    y: 0.5,
    scale: 0.5,
    rotation: 0,
    opacity: 1,
  },
}));

jest.mock('@/composer/share', () => ({
  persistLook: jest.fn(),
  shareLook: jest.fn(),
}));

jest.mock('@/composer/notice', () => ({
  noticeForShare: jest.fn(),
  EXPORT_ERROR_NOTICE: { kind: 'error', text: 'Export failed.' },
}));

jest.mock('@/i18n/useI18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

// Intrinsic garment size is resolved through one seam; the tests drive it.
jest.mock('@/studio/garmentSize', () => ({
  resolveGarmentSize: jest.fn(),
}));

const mockRepo = r as jest.Mocked<typeof r>;
const mockResolveSize = resolveGarmentSize as jest.Mock;
const mockPersistLook = persistLook as jest.Mock;
const mockSafeEstimate = pose.safeEstimate as jest.Mock;

describe('useStudio', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveSize.mockResolvedValue({ w: 200, h: 100 });
    (mockRepo.getSetting as jest.Mock).mockResolvedValue({
      ok: true,
      value: 'file:///body.jpg',
    });
    (mockRepo.getItem as jest.Mock).mockResolvedValue({
      ok: true,
      value: {
        id: 7,
        type: 'top',
        name: 'Blue shirt',
        imagePath: 'file:///shirt.jpg',
      },
    });
    (mockRepo.listItems as jest.Mock).mockResolvedValue({
      ok: true,
      value: [],
    });
    (mockRepo.listStoreItems as jest.Mock).mockResolvedValue({
      ok: true,
      value: [],
    });
  });

  it('returns the loaded studio state and action callbacks', async () => {
    const { result } = await renderHook(() =>
      useStudio({ id: '7', source: 'wardrobe' }),
    );

    await waitFor(() =>
      expect(result.current.garment).toMatchObject({
        id: 7,
        name: 'Blue shirt',
        inWardrobe: true,
      }),
    );

    expect(result.current.bodySource).toEqual({ uri: 'file:///body.jpg' });
    expect(result.current.transform).toEqual({
      x: 0.5,
      y: 0.5,
      scale: 0.5,
      rotation: 0,
      opacity: 1,
    });
    expect(result.current.pose).toMatchObject({
      autoPlaced: true,
      statusText: 'studio.status.autoPlaced',
      manualBannerVisible: false,
    });
    expect(result.current.onShare).toEqual(expect.any(Function));
    expect(result.current.onSave).toEqual(expect.any(Function));
    expect(result.current.onPickBody).toEqual(expect.any(Function));
    expect(result.current.onPickGarment).toEqual(expect.any(Function));
  });

  it('projects named keypoints into stage-pixel skeleton geometry when toggled on', async () => {
    mockSafeEstimate.mockResolvedValue([
      { name: 'left_shoulder', x: 0.25, y: 0.5 },
      { name: 'right_shoulder', x: 0.75, y: 0.5 },
      { name: 'nose', x: 0.5, y: 0.1 },
    ]);
    const { result } = await renderHook(() =>
      useStudio({ id: '7', source: 'wardrobe' }),
    );

    // autoPlaced flips once the pose estimation lands.
    await waitFor(() =>
      expect(result.current.pose.autoPlaced).toBe(true),
    );
    await act(async () => {
      result.current.onLayout({
        nativeEvent: { layout: { width: 400, height: 800 } },
      });
    });
    await act(async () => {
      result.current.onToggleSkeleton();
    });

    expect(result.current.controls.showSkeleton).toBe(true);
    expect(result.current.overlay.skeletonVisible).toBe(true);
    // Only the shoulder edge is present: the nose has no eyes/ears to join.
    expect(result.current.overlay.skeletonSegments).toEqual([
      {
        key: 'seg-left_shoulder-right_shoulder',
        left: 100,
        top: 399,
        width: 200,
        angle: 0,
      },
    ]);
    expect(result.current.overlay.skeletonDots).toHaveLength(3);
    expect(result.current.overlay.skeletonDots).toContainEqual(
      expect.objectContaining({ key: 'dot-nose', left: 197, top: 77 }),
    );
  });

  it('hides skeleton geometry again when toggled back off', async () => {
    mockSafeEstimate.mockResolvedValue([
      { name: 'left_shoulder', x: 0.25, y: 0.5 },
      { name: 'right_shoulder', x: 0.75, y: 0.5 },
    ]);
    const { result } = await renderHook(() =>
      useStudio({ id: '7', source: 'wardrobe' }),
    );
    await waitFor(() =>
      expect(result.current.pose.autoPlaced).toBe(true),
    );
    await act(async () => {
      result.current.onLayout({
        nativeEvent: { layout: { width: 400, height: 800 } },
      });
    });
    await act(async () => {
      result.current.onToggleSkeleton();
    });
    expect(result.current.overlay.skeletonVisible).toBe(true);
    await act(async () => {
      result.current.onToggleSkeleton();
    });
    expect(result.current.controls.showSkeleton).toBe(false);
    expect(result.current.overlay.skeletonVisible).toBe(false);
    expect(result.current.overlay.skeletonSegments).toEqual([]);
    expect(result.current.overlay.skeletonDots).toEqual([]);
  });

  it('keeps the skeleton overlay hidden while no keypoints are detected', async () => {
    mockSafeEstimate.mockResolvedValue([]);
    const { result } = await renderHook(() =>
      useStudio({ id: '7', source: 'wardrobe' }),
    );
    await waitFor(() => expect(result.current.garment).toBeTruthy());
    await act(async () => {
      result.current.onToggleSkeleton();
    });
    expect(result.current.controls.showSkeleton).toBe(true);
    expect(result.current.overlay.skeletonVisible).toBe(false);
    expect(result.current.overlay.skeletonSegments).toEqual([]);
    expect(result.current.overlay.skeletonDots).toEqual([]);
  });

  // #302: the studio's save/share notice. When the export skipped the garment
  // (its image could not be loaded), the look is still saved but the user is
  // told — an info notice, not the plain "Look saved" copy and not an error.
  it('surfaces an info notice naming the skipped garment when the save skipped it', async () => {
    const { result } = await renderHook(() =>
      useStudio({ id: '7', source: 'wardrobe' }),
    );
    await waitFor(() => expect(result.current.garment).toBeTruthy());

    (persistLook as jest.Mock).mockResolvedValue({
      look: { id: 1, outputPath: 'file:///o.jpg' },
      garmentSkipped: true,
    });
    (shareLook as jest.Mock).mockResolvedValue({
      kind: 'shared',
      look: { id: 1, outputPath: 'file:///o.jpg' },
      output: { kind: 'garment', outputPath: 'file:///o.jpg' },
    });

    await act(async () => {
      await result.current.onShare();
    });

    // t() is mocked to echo the key, so the notice text is the i18n key.
    expect(result.current.controls.notice).toEqual({
      kind: 'info',
      text: 'studio.notice.garmentSkipped',
    });
    // The garment-skip path does NOT go through noticeForShare.
    expect(noticeForShare).not.toHaveBeenCalled();
  });

  it('keeps the normal share notice when the garment was NOT skipped', async () => {
    const { result } = await renderHook(() =>
      useStudio({ id: '7', source: 'wardrobe' }),
    );
    await waitFor(() => expect(result.current.garment).toBeTruthy());

    (persistLook as jest.Mock).mockResolvedValue({
      look: { id: 1, outputPath: 'file:///o.jpg' },
      garmentSkipped: false,
    });
    (shareLook as jest.Mock).mockResolvedValue({ kind: 'shared' });
    (noticeForShare as jest.Mock).mockReturnValue({ kind: 'info', text: 'Look saved.' });

    await act(async () => {
      await result.current.onShare();
    });

    expect(result.current.controls.notice).toEqual({ kind: 'info', text: 'Look saved.' });
    expect(noticeForShare).toHaveBeenCalled();
  });

  describe('shared garment geometry (#263)', () => {
    const layout = (width: number, height: number) => ({
      nativeEvent: { layout: { width, height } },
    });

    it('lays the garment layer out as the centred contain-fit rectangle of the stage', async () => {
      mockResolveSize.mockResolvedValue({ w: 2000, h: 1000 });
      const { result } = await renderHook(() =>
        useStudio({ id: '7', source: 'wardrobe' }),
      );
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));

      // No stage measured yet → zero-sized, never NaN.
      expect(result.current.overlay.garmentLayer).toMatchObject({
        position: 'absolute',
        left: 0,
        top: 0,
        width: 0,
        height: 0,
      });

      await act(async () => {
        result.current.onLayout(layout(300, 600));
      });
      expect(result.current.overlay.garmentLayer).toEqual({
        position: 'absolute',
        left: 0,
        top: 225,
        width: 300,
        height: 150,
      });
    });

    it('preserves portrait and square garment aspect ratios in the layer', async () => {
      const { result } = await renderHook(() =>
        useStudio({ id: '7', source: 'wardrobe' }),
      );
      await act(async () => {
        result.current.onLayout(layout(300, 600));
      });
      for (const [size, expected] of [
        [{ w: 100, h: 400 }, { left: 75, top: 0, width: 150, height: 600 }],
        [{ w: 50, h: 50 }, { left: 0, top: 150, width: 300, height: 300 }],
      ] as const) {
        mockResolveSize.mockResolvedValue(size);
        await act(async () => {
          result.current.onPickGarment(`file:///g-${size.w}x${size.h}.png`);
        });
        await waitFor(() =>
          expect(result.current.overlay.garmentLayer).toMatchObject(expected),
        );
      }
    });

    it('invalidates the old size when the garment changes and disables saving until the new one resolves', async () => {
      const { result } = await renderHook(() =>
        useStudio({ id: '7', source: 'wardrobe' }),
      );
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));
      await act(async () => {
        result.current.onLayout(layout(300, 600));
      });
      expect(result.current.overlay.garmentLayer.width).toBe(300);

      let resolveNext: (size: { w: number; h: number }) => void = () => {};
      mockResolveSize.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveNext = resolve;
        }),
      );
      await act(async () => {
        result.current.onPickGarment('file:///other.png');
      });
      // Stale 200x100 geometry is gone; save is blocked.
      expect(result.current.controls.canSave).toBe(false);
      expect(result.current.overlay.garmentLayer).toMatchObject({ width: 0, height: 0 });
      await act(async () => {
        expect(await result.current.onSave()).toBeNull();
      });
      expect(mockPersistLook).not.toHaveBeenCalled();

      await act(async () => {
        resolveNext({ w: 100, h: 400 });
      });
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));
      expect(result.current.overlay.garmentLayer).toMatchObject({ left: 75, width: 150, height: 600 });
    });

    it('ignores a late size for a garment that is no longer current', async () => {
      const { result } = await renderHook(() =>
        useStudio({ id: '7', source: 'wardrobe' }),
      );
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));
      let resolveStale: (size: { w: number; h: number }) => void = () => {};
      mockResolveSize.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveStale = resolve;
        }),
      );
      await act(async () => {
        result.current.onPickGarment('file:///first.png');
      });
      mockResolveSize.mockResolvedValueOnce({ w: 10, h: 40 });
      await act(async () => {
        result.current.onPickGarment('file:///second.png');
      });
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));
      await act(async () => {
        resolveStale({ w: 999, h: 1 });
      });
      await act(async () => {
        result.current.onLayout(layout(300, 600));
      });
      // Geometry still reflects the 10x40 second garment.
      expect(result.current.overlay.garmentLayer).toMatchObject({ left: 75, width: 150, height: 600 });
    });

    it.each([
      ['an unusable size', { w: 0, h: 0 }],
      ['no size', null],
    ])('hides the layer without NaN for %s and leaves the export fallback to the exporter', async (_label, size) => {
      mockResolveSize.mockResolvedValue(size);
      mockPersistLook.mockResolvedValue({ id: 5 });
      const { result } = await renderHook(() =>
        useStudio({ id: '7', source: 'wardrobe' }),
      );
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));
      await act(async () => {
        result.current.onLayout(layout(300, 600));
      });
      expect(result.current.overlay.garmentLayer).toMatchObject({ width: 0, height: 0 });
      expect(JSON.stringify(result.current.overlay.garmentLayer)).not.toMatch(/null|NaN/);
      // An unreadable garment image is the exporter's body-only fallback case.
      await act(async () => {
        await result.current.onSave();
      });
      expect(mockPersistLook).toHaveBeenCalledTimes(1);
    });

    it('treats a rejecting size resolver as unknown size, not a crash', async () => {
      mockResolveSize.mockRejectedValue(new Error('boom'));
      const { result } = await renderHook(() =>
        useStudio({ id: '7', source: 'wardrobe' }),
      );
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));
      expect(result.current.overlay.garmentLayer).toMatchObject({ width: 0, height: 0 });
    });

    it('saves at one uniform output factor that preserves the stage aspect ratio', async () => {
      mockPersistLook.mockResolvedValue({ id: 5 });
      const { result } = await renderHook(() =>
        useStudio({ id: '7', source: 'wardrobe' }),
      );
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));
      await act(async () => {
        result.current.onLayout(layout(300, 600));
      });
      await act(async () => {
        await result.current.onSave();
      });
      expect(mockPersistLook).toHaveBeenLastCalledWith(
        expect.objectContaining({ dims: { w: 720, h: 1440 } }),
      );
    });

    it('falls back to 720x960 when the stage was never measured', async () => {
      mockPersistLook.mockResolvedValue({ id: 5 });
      const { result } = await renderHook(() =>
        useStudio({ id: '7', source: 'wardrobe' }),
      );
      await waitFor(() => expect(result.current.controls.canSave).toBe(true));
      await act(async () => {
        await result.current.onSave();
      });
      expect(mockPersistLook).toHaveBeenLastCalledWith(
        expect.objectContaining({ dims: { w: 720, h: 960 } }),
      );
    });
  });
});
