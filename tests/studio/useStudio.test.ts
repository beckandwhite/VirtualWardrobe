import { renderHook, waitFor } from '@testing-library/react-native';
import { useStudio } from '@/studio/useStudio';
import { r } from '@/store';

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
});
