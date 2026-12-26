import { renderHook, waitFor, act } from '@testing-library/react-native';
import { useStudio } from '@/studio/useStudio';
import { r } from '@/store';
import * as pose from '@/pose';
import { persistLook, shareLook } from '@/composer/share';
import { noticeForShare } from '@/composer/notice';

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

const mockRepo = r as jest.Mocked<typeof r>;
const mockSafeEstimate = pose.safeEstimate as jest.Mock;

describe('useStudio', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
});
