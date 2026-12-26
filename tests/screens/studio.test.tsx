/**
 * StudioScreen integration tests.
 *
 * Covers: manual-mode banner (shown + dismiss), status text, error notice
 * surface after a failed save, notice dismiss, and the save/share button.
 *
 * The screen is the most complex in the app (Reanimated shared values,
 * PanResponder, async pose estimation, export pipeline), so tests focus on
 * observable UI state rather than implementation details.
 *
 * Reanimated: fully manual mock in tests/screens/__mocks__/react-native-reanimated.js —
 * avoids the worklet runner that the official /mock entry requires.
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

// ── module-level mocks ────────────────────────────────────────────────────────

jest.mock('expo-router', () => ({
  useLocalSearchParams: jest.fn().mockReturnValue({}),
  router: { replace: jest.fn() },
}));

jest.mock('@/store', () => ({
  r: {
    getSetting: jest.fn(),
    getItem: jest.fn(),
    listItems: jest.fn(),
    listStoreItems: jest.fn(),
  },
}));

jest.mock('@/store/onboarding', () => ({
  PERSON_PHOTO_KEY: 'person_photo_uri',
  usePersonPhoto: jest.fn().mockReturnValue(null),
  usePersonPhotoPresence: jest.fn().mockReturnValue(false),
  useSeenWelcome: jest.fn().mockReturnValue(true),
  useOnboarding: jest.fn().mockReturnValue(false),
}));

jest.mock('@/navigation/routes', () => ({
  parseItemId: jest.fn().mockReturnValue(null),
  studioHref: jest.fn().mockReturnValue('/studio'),
  exitTo: jest.fn().mockReturnValue('/wardrobe'),
  WARDROBE_HREF: '/wardrobe',
  CAPTURE_HREF: '/capture',
}));

jest.mock('@/pose', () => ({
  createPoseProvider: jest.fn().mockReturnValue({}),
  safeEstimate: jest.fn().mockResolvedValue([]),
  autoTransformFor: jest.fn().mockReturnValue({
    x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1,
  }),
  IDENTITY_TRANSFORM: { x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 },
}));

jest.mock('@/composer/share', () => ({
  persistLook: jest.fn(),
  shareLook: jest.fn(),
  deleteLook: jest.fn(),
}));

jest.mock('@/composer/notice', () => ({
  noticeForShare: jest.fn().mockReturnValue({ kind: 'info', text: 'Look saved.' }),
  EXPORT_ERROR_NOTICE: { kind: 'error', text: 'Export failed — try again.' },
}));

jest.mock('@/composer', () => ({
  autoTransformFor: jest.fn().mockReturnValue({
    x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1,
  }),
  clampTransform: (t: unknown) => t,
  IDENTITY_TRANSFORM: { x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 },
  SCALE_MIN: 0.1,
  SCALE_MAX: 2.0,
  ROTATION_MIN: -180,
  ROTATION_MAX: 180,
}));

jest.mock('@/studio/bodySource', () => ({
  resolveBodySource: (_uri: unknown, sample: unknown) => sample,
}));

// Intrinsic garment size is resolved through one seam; default to a usable 2:1.
jest.mock('@/studio/garmentSize', () => ({
  resolveGarmentSize: jest.fn(),
}));

// Slider: named export — shape must match `export function Slider`.
jest.mock('@/studio/Slider', () => ({
  Slider: ({ label }: { label: string }) => {
    const { View } = require('react-native');
    return <View testID={`slider-${label}`} />;
  },
  sliderStyles: {},
}));

// FilePickerButton: named export — shape must match `export function FilePickerButton`.
jest.mock('@/capture/FilePickerButton', () => ({
  FilePickerButton: ({ children, onPick }: any) => {
    const { TouchableOpacity, Text } = require('react-native');
    return (
      <TouchableOpacity onPress={() => onPick && onPick('file:///body.jpg')}>
        <Text>{children}</Text>
      </TouchableOpacity>
    );
  },
}));

jest.mock('@/i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

// ── imports: references via mocked modules ────────────────────────────────────
import { r } from '@/store';
import * as poseModule from '@/pose';
import * as shareModule from '@/composer/share';
import { resolveGarmentSize } from '@/studio/garmentSize';
import StudioScreen from '../../app/(tabs)/studio';

const mockR = r as jest.Mocked<typeof r>;
const mockSafeEstimate = poseModule.safeEstimate as jest.Mock;
const mockPersistLook = shareModule.persistLook as jest.Mock;
const mockResolveSize = resolveGarmentSize as jest.Mock;

const STUB_GARMENT_ITEM = {
  id: 1,
  type: 'top' as const,
  name: 'Test Shirt',
  imagePath: 'file:///shirt.jpg',
};

// Five named joints: four named edges are present (shoulder bar, two side
// bars, hip bar); elbows/wrists/knees/ankles/eyes/ears are missing and only
// omit their incident edges.
const NAMED_KEYPOINTS = [
  { name: 'left_shoulder', x: 0.25, y: 0.5 },
  { name: 'right_shoulder', x: 0.75, y: 0.5 },
  { name: 'left_hip', x: 0.3, y: 0.7 },
  { name: 'right_hip', x: 0.7, y: 0.7 },
  { name: 'nose', x: 0.5, y: 0.2 },
];

// Loads a garment, lands named keypoints, and measures the 400×800 stage so
// the projector can emit pixel geometry.
async function renderWithPose() {
  (mockR.listItems as jest.Mock).mockResolvedValue({
    ok: true,
    value: [STUB_GARMENT_ITEM],
  });
  mockSafeEstimate.mockResolvedValue(NAMED_KEYPOINTS);
  const utils = await render(<StudioScreen />);
  // Keypoints applied → the manual banner closes.
  await waitFor(() =>
    expect(utils.queryByText('studio.banner.manual')).toBeNull(),
  );
  await fireEvent(utils.getByTestId('studio-stage'), 'layout', {
    nativeEvent: { layout: { width: 400, height: 800 } },
  });
  return utils;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('StudioScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockR.getSetting as jest.Mock).mockResolvedValue({ ok: true, value: null });
    (mockR.getItem as jest.Mock).mockResolvedValue({ ok: true, value: undefined });
    (mockR.listItems as jest.Mock).mockResolvedValue({ ok: true, value: [] });
    (mockR.listStoreItems as jest.Mock).mockResolvedValue({ ok: true, value: [] });
    mockSafeEstimate.mockResolvedValue([]);
    mockPersistLook.mockResolvedValue({ id: 99 });
    mockResolveSize.mockResolvedValue({ w: 200, h: 100 });
  });

  it('shows the manual-mode banner on mount when no keypoints are detected', async () => {
    // Banner initial state is open=true, dismissed=false — visible before any async work.
    const { getByText } = await render(<StudioScreen />);
    expect(getByText('studio.banner.manual')).toBeTruthy();
  });

  it('dismisses the manual banner when the dismiss button is pressed', async () => {
    const { getByText, queryByText } = await render(<StudioScreen />);
    expect(getByText('studio.banner.manual')).toBeTruthy();
    await fireEvent.press(getByText('common.dismiss'));
    expect(queryByText('studio.banner.manual')).toBeNull();
  });

  it('shows the manual status text when autoPlaced is false', async () => {
    // autoPlaced starts false (no keypoints yet) → manual status shown immediately.
    const { getByText } = await render(<StudioScreen />);
    expect(getByText('studio.status.manual')).toBeTruthy();
  });

  it('shows the save/share button', async () => {
    const { getByText } = await render(<StudioScreen />);
    expect(getByText('studio.saveShare')).toBeTruthy();
  });

  it('shows an error notice when export/save fails', async () => {
    // Need a garment so persist() doesn't early-return null.
    (mockR.listItems as jest.Mock).mockResolvedValue({ ok: true, value: [STUB_GARMENT_ITEM] });
    mockPersistLook.mockRejectedValue(new Error('disk full'));
    const { getByText } = await render(<StudioScreen />);
    // Wait until the pose effect fires (proxy for garment being loaded).
    await waitFor(() => expect(mockSafeEstimate).toHaveBeenCalled());
    await fireEvent.press(getByText('studio.saveShare'));
    await waitFor(() => {
      expect(getByText('Export failed — try again.')).toBeTruthy();
    });
  });

  it('dismisses the error notice when × is pressed', async () => {
    (mockR.listItems as jest.Mock).mockResolvedValue({ ok: true, value: [STUB_GARMENT_ITEM] });
    mockPersistLook.mockRejectedValue(new Error('fail'));
    const { getByText, queryByText } = await render(<StudioScreen />);
    await waitFor(() => expect(mockSafeEstimate).toHaveBeenCalled());
    await fireEvent.press(getByText('studio.saveShare'));
    await waitFor(() => expect(getByText('Export failed — try again.')).toBeTruthy());
    await fireEvent.press(getByText('×'));
    expect(queryByText('Export failed — try again.')).toBeNull();
  });

  it('projects named keypoints into stage-pixel segments and dots when toggled on', async () => {
    const { getByText, getAllByTestId } = await renderWithPose();
    await fireEvent.press(getByText('studio.skeleton.off'));

    await waitFor(() => expect(getAllByTestId('skeleton-segment')).toHaveLength(4));
    expect(getAllByTestId('skeleton-dot')).toHaveLength(5);

    const segmentStyles = getAllByTestId('skeleton-segment').map((node) =>
      StyleSheet.flatten(node.props.style),
    );
    // left_shoulder (0.25, 0.5) – right_shoulder (0.75, 0.5) on a 400×800
    // stage: endpoints (100, 400)–(300, 400) → a 200px bar centred at (200, 400).
    expect(segmentStyles).toContainEqual(
      expect.objectContaining({ left: 100, top: 399, width: 200, height: 2 }),
    );
    const dotStyles = getAllByTestId('skeleton-dot').map((node) =>
      StyleSheet.flatten(node.props.style),
    );
    // nose (0.5, 0.2) → (200, 160) minus the 3px dot radius.
    expect(dotStyles).toContainEqual(
      expect.objectContaining({ left: 197, top: 157 }),
    );
  });

  it('toggles the skeleton overlay on and off without changing other behavior', async () => {
    const { getByText, getAllByTestId, queryAllByTestId } = await renderWithPose();

    // Off by default: no overlay in the tree, label offers "on".
    expect(getByText('studio.skeleton.off')).toBeTruthy();
    expect(queryAllByTestId('skeleton-overlay')).toHaveLength(0);

    await fireEvent.press(getByText('studio.skeleton.off'));
    expect(getByText('studio.skeleton.on')).toBeTruthy();
    await waitFor(() => expect(getAllByTestId('skeleton-segment')).toHaveLength(4));

    await fireEvent.press(getByText('studio.skeleton.on'));
    expect(getByText('studio.skeleton.off')).toBeTruthy();
    expect(queryAllByTestId('skeleton-overlay')).toHaveLength(0);
  });

  it('keeps the skeleton overlay hidden when no keypoints are detected', async () => {
    (mockR.listItems as jest.Mock).mockResolvedValue({ ok: true, value: [STUB_GARMENT_ITEM] });
    mockSafeEstimate.mockResolvedValue([]);
    const { getByTestId, getByText, queryAllByTestId } = await render(<StudioScreen />);
    await waitFor(() => expect(mockSafeEstimate).toHaveBeenCalled());
    await fireEvent(getByTestId('studio-stage'), 'layout', {
      nativeEvent: { layout: { width: 400, height: 800 } },
    });
    await fireEvent.press(getByText('studio.skeleton.off'));
    expect(getByText('studio.skeleton.on')).toBeTruthy();
    expect(queryAllByTestId('skeleton-overlay')).toHaveLength(0);
  });

  describe('shared garment geometry (#263)', () => {
    const stageLayout = {
      nativeEvent: { layout: { width: 300, height: 600 } },
    };

    it('places the garment layer at the contain-fit rectangle of the stage', async () => {
      (mockR.listItems as jest.Mock).mockResolvedValue({ ok: true, value: [STUB_GARMENT_ITEM] });
      mockResolveSize.mockResolvedValue({ w: 200, h: 100 });
      const { getByTestId } = await render(<StudioScreen />);
      await fireEvent(getByTestId('studio-stage'), 'layout', stageLayout);
      await waitFor(() => {
        const layer = StyleSheet.flatten(getByTestId('studio-garment-layer').props.style);
        expect(layer).toMatchObject({ position: 'absolute', left: 0, top: 225, width: 300, height: 150 });
      });
    });

    it('disables save/share until the garment size is known, then enables it', async () => {
      (mockR.listItems as jest.Mock).mockResolvedValue({ ok: true, value: [STUB_GARMENT_ITEM] });
      let resolveSize: (size: { w: number; h: number }) => void = () => {};
      mockResolveSize.mockReturnValue(
        new Promise((resolve) => {
          resolveSize = resolve;
        }),
      );
      const { getByText } = await render(<StudioScreen />);
      await waitFor(() => expect(mockSafeEstimate).toHaveBeenCalled());
      await fireEvent.press(getByText('studio.saveShare'));
      expect(mockPersistLook).not.toHaveBeenCalled();

      resolveSize({ w: 200, h: 100 });
      await waitFor(async () => {
        await fireEvent.press(getByText('studio.saveShare'));
        expect(mockPersistLook).toHaveBeenCalledTimes(1);
      });
    });

    it('still saves via the exporter body-only fallback when the garment image is unreadable', async () => {
      (mockR.listItems as jest.Mock).mockResolvedValue({ ok: true, value: [STUB_GARMENT_ITEM] });
      mockResolveSize.mockResolvedValue(null);
      const { getByText, getByTestId } = await render(<StudioScreen />);
      await waitFor(() => expect(mockSafeEstimate).toHaveBeenCalled());
      await fireEvent(getByTestId('studio-stage'), 'layout', stageLayout);
      // Preview stays hidden (zero-sized), never NaN.
      expect(StyleSheet.flatten(getByTestId('studio-garment-layer').props.style)).toMatchObject({
        width: 0,
        height: 0,
      });
      await waitFor(async () => {
        await fireEvent.press(getByText('studio.saveShare'));
        expect(mockPersistLook).toHaveBeenCalledTimes(1);
      });
    });
  });
});
