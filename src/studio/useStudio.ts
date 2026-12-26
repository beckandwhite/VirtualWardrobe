/* eslint-disable react-hooks/immutability */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  type ImageSourcePropType,
  type LayoutChangeEvent,
} from 'react-native';
import {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { r, type Item, type StoreItem, type TryOn } from '@/store';
import { PERSON_PHOTO_KEY } from '@/store/onboarding';
import { createPoseProvider, safeEstimate, type Keypoint, type Transform } from '@/pose';
import {
  autoTransformFor,
  clampTransform,
  IDENTITY_TRANSFORM,
  ROTATION_MAX,
  ROTATION_MIN,
  SCALE_MAX,
  SCALE_MIN,
} from '@/composer';
import {
  persistLook,
  shareLook,
  type ShareResult,
} from '@/composer/share';
import { EXPORT_ERROR_NOTICE, noticeForShare } from '@/composer/notice';
import { containFit, isUsableSize, outputSize, type Size } from '@/composer/geometry';
import { useI18n } from '@/i18n/useI18n';
import { resolveBodySource } from '@/studio/bodySource';
import { projectSkeleton } from '@/studio/skeleton';
import { resolveGarmentSize } from '@/studio/garmentSize';
import { parseItemId } from '@/navigation/routes';
import sampleBody from '../../assets/sample/body.png';
import sampleGarment from '../../assets/sample/garment.png';
import { log } from '@/log';

const CATALOG_PLACEHOLDER = 'catalog://placeholder';

export interface StudioRouteParams {
  id?: string | string[];
  source?: string | string[];
}

export interface StudioGarment {
  id: number;
  type: Item['type'];
  name: string;
  imagePath: string;
  inWardrobe: boolean;
}

function toGarment(item: Item): StudioGarment {
  return {
    id: item.id,
    type: item.type,
    name: item.name,
    imagePath: item.imagePath,
    inWardrobe: true,
  };
}

function toCatalogGarment(item: StoreItem): StudioGarment {
  return {
    id: item.id,
    type: item.category,
    name: item.name,
    imagePath: item.imagePaths[0] ?? CATALOG_PLACEHOLDER,
    inWardrobe: false,
  };
}

function resolveGarmentSource(imagePath: string): ImageSourcePropType {
  return imagePath && !imagePath.startsWith(CATALOG_PLACEHOLDER)
    ? { uri: imagePath }
    : sampleGarment;
}

function routeSource(
  source: StudioRouteParams['source'],
): 'wardrobe' | 'catalog' {
  return source === 'catalog' ? 'catalog' : 'wardrobe';
}

export function useStudio(params: StudioRouteParams) {
  const { t } = useI18n();
  const itemId = parseItemId(params.id);
  const source = routeSource(params.source);
  const [garment, setGarment] = useState<StudioGarment | null>(null);
  const [bodySource, setBodySource] =
    useState<ImageSourcePropType>(sampleBody);
  const [bodyPath, setBodyPath] = useState<string | null>(null);
  const [keypoints, setKeypoints] = useState<Keypoint[]>([]);
  const [autoPlaced, setAutoPlaced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  // Intrinsic garment size, tagged with the source it was measured for so a
  // changed garment invalidates the old size immediately (no stale geometry).
  const [measured, setMeasured] = useState<{
    source: ImageSourcePropType;
    size: Size | null;
  } | null>(null);
  const [manualBanner, setManualBanner] = useState({
    open: true,
    dismissed: false,
  });
  const [notice, setNotice] = useState<{
    kind: 'info' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const result = await r.getSetting(PERSON_PHOTO_KEY);
        if (!result.ok) {
          log.error('studio', 'person photo load failed', result.error);
        } else {
          const uri = result.value || null;
          if (!alive) return;
          setBodySource(resolveBodySource(uri, sampleBody));
          setBodyPath(uri || null);
        }
      } catch (error) {
        log.error('studio', 'person photo load failed', error);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const imagePath = garment?.imagePath ?? CATALOG_PLACEHOLDER;
  const garmentSource = useMemo(
    () => resolveGarmentSource(imagePath),
    [imagePath],
  );
  // `settled` = the measurement for the CURRENT source has finished (size may
  // still be null when the image is missing/unreadable); a stale or in-flight
  // measurement is not settled, so old geometry is never reused.
  const settled = measured !== null && measured.source === garmentSource;
  const garmentSize = settled ? measured.size : null;

  useEffect(() => {
    let alive = true;
    resolveGarmentSize(garmentSource)
      .then((size) => {
        if (alive) {
          setMeasured({
            source: garmentSource,
            size: isUsableSize(size) ? size : null,
          });
        }
      })
      .catch((error) => {
        log.error('studio', 'garment size resolve failed', error);
        if (alive) setMeasured({ source: garmentSource, size: null });
      });
    return () => {
      alive = false;
    };
  }, [garmentSource]);

  const sx = useSharedValue(IDENTITY_TRANSFORM.x);
  const sy = useSharedValue(IDENTITY_TRANSFORM.y);
  const scale = useSharedValue(IDENTITY_TRANSFORM.scale);
  const rotation = useSharedValue(IDENTITY_TRANSFORM.rotation);
  const opacity = useSharedValue(IDENTITY_TRANSFORM.opacity);
  const size = useSharedValue({ w: 0, h: 0 });
  const [transform, setTransform] = useState<Transform>({
    ...IDENTITY_TRANSFORM,
  });

  useAnimatedReaction(
    () => ({
      x: sx.value,
      y: sy.value,
      scale: scale.value,
      rotation: rotation.value,
      opacity: opacity.value,
    }),
    (current) => {
      runOnJS(setTransform)(current);
    },
    [sx, sy, scale, rotation, opacity],
  );

  const applyTransform = useCallback(
    (patch: Partial<Transform>, animate = true) => {
      const next = clampTransform({
        x: sx.value,
        y: sy.value,
        scale: scale.value,
        rotation: rotation.value,
        opacity: opacity.value,
        ...patch,
      });
      const update = animate ? withTiming : (value: number) => value;
      sx.value = update(next.x, { duration: 150 });
      sy.value = update(next.y, { duration: 150 });
      scale.value = update(next.scale, { duration: 150 });
      rotation.value = update(next.rotation, { duration: 150 });
      opacity.value = update(next.opacity, { duration: 150 });
    },
    [sx, sy, scale, rotation, opacity],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (source === 'catalog') {
          const catalogResult = await r.listStoreItems();
          if (!catalogResult.ok) {
            log.error('studio', 'catalog load failed', catalogResult.error);
          } else {
            const catalog = catalogResult.value || [];
            const selected =
              catalog.find((candidate) => candidate.id === itemId) ?? catalog[0];
            if (selected && alive) setGarment(toCatalogGarment(selected));
          }
          return;
        }

        const chosenResult =
          itemId != null ? await r.getItem(itemId) : null;
        const chosen =
          chosenResult && chosenResult.ok ? chosenResult.value : undefined;
        if (chosenResult && !chosenResult.ok) {
          log.error('studio', 'item resolve failed', chosenResult.error);
        } else if (chosen && alive) {
          setGarment(toGarment(chosen));
          return;
        }

        const wardrobeResult = await r.listItems();
        const wardrobe = wardrobeResult.ok ? wardrobeResult.value : [];
        if (!wardrobeResult.ok) {
          log.error('studio', 'wardrobe load failed', wardrobeResult.error);
        } else if (wardrobe.length) {
          if (alive) setGarment(toGarment(wardrobe[0]));
          return;
        }

        const catalogResult = await r.listStoreItems();
        const catalog = catalogResult.ok ? catalogResult.value : [];
        if (!catalogResult.ok) {
          log.error('studio', 'catalog load failed (fallback)', catalogResult.error);
        } else if (catalog.length && alive) {
          setGarment(toCatalogGarment(catalog[0]));
        }
      } catch (error) {
        log.error('studio', 'garment resolve failed', error);
      }
    })();
    return () => {
      alive = false;
    };
  }, [itemId, source]);

  useEffect(() => {
    if (!garment) return;
    let alive = true;
    (async () => {
      const provider = createPoseProvider();
      const points = await safeEstimate(provider, bodyPath ?? '');
      if (!alive) return;
      setKeypoints(points);
      const placed = points.length > 0;
      setAutoPlaced(placed);
      applyTransform(autoTransformFor(points, garment.type), true);
      setManualBanner((banner) =>
        banner.dismissed
          ? banner
          : { open: !placed, dismissed: banner.dismissed },
      );
    })();
    return () => {
      alive = false;
    };
  }, [garment, bodyPath, applyTransform]);

  const startRef = useRef({ x: 0.5, y: 0.5 });
  /* eslint-disable react-hooks/refs */
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startRef.current = { x: sx.value, y: sy.value };
        },
        onPanResponderMove: (_event, gesture) => {
          const width = size.value.w || 1;
          const height = size.value.h || 1;
          sx.value = Math.max(
            0,
            Math.min(1, startRef.current.x + gesture.dx / width),
          );
          sy.value = Math.max(
            0,
            Math.min(1, startRef.current.y + gesture.dy / height),
          );
        },
      }),
    [sx, sy, size],
  );
  /* eslint-enable react-hooks/refs */

  // Static layer: the garment's centred contain-fit rectangle in the stage —
  // the same containFit the web exporter uses. Zero-sized (invisible) until both
  // the stage and the garment's intrinsic size are known, so no NaN styles.
  const garmentLayer = useMemo(() => {
    const fit = containFit(garmentSize, { w: dims.w, h: dims.h });
    return {
      position: 'absolute' as const,
      left: fit?.x ?? 0,
      top: fit?.y ?? 0,
      width: fit?.w ?? 0,
      height: fit?.h ?? 0,
    };
  }, [garmentSize, dims.w, dims.h]);

  // Animated part: opacity + translate / scale / rotate about the layer centre,
  // which is the stage centre, so scale and rotation apply exactly once.
  const garmentStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [
      { translateX: (sx.value - 0.5) * size.value.w },
      { translateY: (sy.value - 0.5) * size.value.h },
      { scale: scale.value },
      { rotate: `${rotation.value}deg` },
    ],
  }));

  // Saving waits for the garment's measurement to settle. A settled-but-unusable
  // size means the garment image itself is missing/unreadable: the preview layer
  // stays hidden (no NaN styles) and the exporter applies its existing body-only
  // fallback for an image that fails to load — it never places a garment of
  // unknown size.
  const canSave = garment !== null && settled;

  const onSave = useCallback(async (): Promise<{ look: TryOn; garmentSkipped: boolean } | null> => {
    if (!garment || !settled) return null;
    setSaving(true);
    try {
      return await persistLook({
        garment,
        bodyPath: bodyPath ?? 'sample://body',
        transform,
        dims: outputSize(dims),
      });
    } catch (error) {
      log.error('studio', 'export/save failed', error);
      setNotice(EXPORT_ERROR_NOTICE);
      return null;
    } finally {
      setSaving(false);
    }
  }, [garment, settled, bodyPath, transform, dims]);

  const onShare = useCallback(async () => {
    const saved = await onSave();
    if (!saved) return;
    const result: ShareResult = await shareLook(saved.look);
    // #302: when the garment layer was skipped, surface an informational notice
    // instead of the plain "Look saved" copy — the look IS saved, just without
    // the garment (its image could not be loaded). i18n key so every locale gets
    // the honest copy; Save itself stays enabled and the persisted look is
    // unchanged.
    const nextNotice = saved.garmentSkipped
      ? { kind: 'info' as const, text: t('studio.notice.garmentSkipped') }
      : noticeForShare(result);
    setNotice(nextNotice);
  }, [onSave, t]);

  const onResetTransform = useCallback(() => {
    applyTransform(
      garment
        ? autoTransformFor(keypoints, garment.type)
        : { ...IDENTITY_TRANSFORM },
      true,
    );
  }, [garment, keypoints, applyTransform]);

  const onPickBody = useCallback((uri: string) => {
    setBodySource(resolveBodySource(uri, sampleBody));
    setBodyPath(uri);
  }, []);

  const onPickGarment = useCallback((uri: string) => {
    setGarment((current) => ({
      id: current?.id ?? 0,
      type: current?.type ?? 'top',
      name: current?.name ?? 'Selected garment',
      imagePath: uri,
      inWardrobe: false,
    }));
  }, []);

  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      size.value = { w: width, h: height };
      setDims({ w: width, h: height });
    },
    [size],
  );

  const onDismissBanner = useCallback(() => {
    setManualBanner((banner) => ({ ...banner, dismissed: true }));
  }, []);
  const onDismissNotice = useCallback(() => setNotice(null), []);
  const onToggleSkeleton = useCallback(
    () => setShowSkeleton((visible) => !visible),
    [],
  );
  const onScaleChange = useCallback(
    (value: number) => applyTransform({ scale: value }, true),
    [applyTransform],
  );
  const onRotationChange = useCallback(
    (value: number) => applyTransform({ rotation: value }, true),
    [applyTransform],
  );
  const onOpacityChange = useCallback(
    (value: number) => applyTransform({ opacity: value }, true),
    [applyTransform],
  );

  const showSkeletonOverlay =
    showSkeleton && keypoints.length > 0 && garment !== null;
  // The projector joins joints by name and emits stage-pixel geometry; the
  // screen places those values directly (center-origin segment rotation).
  const skeleton = useMemo(() => {
    if (!showSkeletonOverlay) return { segments: [], dots: [] };
    return projectSkeleton(keypoints, dims);
  }, [showSkeletonOverlay, keypoints, dims]);

  return {
    garment,
    garmentSource,
    bodySource,
    transform,
    pose: {
      autoPlaced,
      statusText: autoPlaced
        ? t('studio.status.autoPlaced')
        : t('studio.status.manual'),
      manualBannerVisible:
        manualBanner.open && !manualBanner.dismissed,
    },
    controls: {
      showSkeleton,
      saving,
      canSave,
      notice,
      transform,
      sliders: [
        {
          key: 'scale',
          label: t('studio.slider.scale'),
          min: SCALE_MIN,
          max: SCALE_MAX,
          value: transform.scale,
          display: transform.scale.toFixed(2),
          onChange: onScaleChange,
        },
        {
          key: 'rotation',
          label: t('studio.slider.rotate'),
          min: ROTATION_MIN,
          max: ROTATION_MAX,
          value: transform.rotation,
          display: `${Math.round(transform.rotation)}°`,
          onChange: onRotationChange,
        },
        {
          key: 'opacity',
          label: t('studio.slider.opacity'),
          min: 0,
          max: 1,
          value: Math.max(0, Math.min(1, transform.opacity)),
          display: transform.opacity.toFixed(1),
          onChange: onOpacityChange,
        },
      ],
    },
    overlay: {
      garmentLayer,
      garmentStyle,
      panHandlers: panResponder.panHandlers,
      skeletonVisible: showSkeletonOverlay,
      skeletonSegments: skeleton.segments,
      skeletonDots: skeleton.dots,
    },
    text: {
      manualBanner: t('studio.banner.manual'),
      dismiss: t('common.dismiss'),
      skeletonOn: t('studio.skeleton.on'),
      skeletonOff: t('studio.skeleton.off'),
      reset: t('studio.reset'),
      pickPhoto: t('studio.pickPhoto'),
      saveShare: t('studio.saveShare'),
      saving: t('common.saving'),
    },
    onLayout,
    onDismissBanner,
    onDismissNotice,
    onToggleSkeleton,
    onResetTransform,
    onPickBody,
    onPickGarment,
    onSave,
    onShare,
  };
}
