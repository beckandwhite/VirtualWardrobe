import {
  Image,
  Text,
  View,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import Animated from 'react-native-reanimated';
import { Slider } from '@/studio/Slider';
import { FilePickerButton } from '@/capture/FilePickerButton';
import { useStudio } from '@/studio/useStudio';

export default function StudioScreen() {
  const params = useLocalSearchParams<{ id?: string; source?: string }>();
  const studio = useStudio(params);

  return (
    <View style={styles.screen}>
      <View style={styles.stage} testID="studio-stage" onLayout={studio.onLayout}>
        <Image
          source={studio.bodySource}
          style={StyleSheet.absoluteFill}
          resizeMode="contain"
        />
        <Animated.View
          testID="studio-garment-layer"
          {...studio.overlay.panHandlers}
          style={[studio.overlay.garmentLayer, studio.overlay.garmentStyle]}
        >
          <Image
            source={studio.garmentSource}
            style={styles.garmentImg}
            resizeMode="contain"
          />
        </Animated.View>
        {studio.overlay.skeletonVisible && (
          <View
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            testID="skeleton-overlay"
          >
            {studio.overlay.skeletonSegments.map((segment) => (
              <View
                key={segment.key}
                testID="skeleton-segment"
                style={{
                  position: 'absolute',
                  left: segment.left,
                  top: segment.top,
                  width: segment.width,
                  height: 2,
                  backgroundColor: 'rgba(88,166,255,0.35)',
                  transform: [{ rotate: `${segment.angle}rad` }],
                }}
              />
            ))}
            {studio.overlay.skeletonDots.map((dot) => (
              <View
                key={dot.key}
                testID="skeleton-dot"
                style={[
                  styles.skeletonDot,
                  { left: dot.left, top: dot.top },
                ]}
              />
            ))}
          </View>
        )}
      </View>

      {studio.pose.manualBannerVisible && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{studio.text.manualBanner}</Text>
          <TouchableOpacity onPress={studio.onDismissBanner}>
            <Text style={styles.bannerDismiss}>{studio.text.dismiss}</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.controls}>
        <Text style={styles.status}>{studio.pose.statusText}</Text>

        {studio.controls.notice && (
          <View
            style={[
              styles.notice,
              studio.controls.notice.kind === 'error'
                ? styles.noticeError
                : null,
            ]}
          >
            <Text
              style={[
                styles.noticeText,
                studio.controls.notice.kind === 'error'
                  ? styles.noticeErrorText
                  : null,
              ]}
            >
              {studio.controls.notice.text}
            </Text>
            <TouchableOpacity
              onPress={studio.onDismissNotice}
              style={styles.noticeDismissButton}
            >
              <Text style={styles.noticeDismiss}>×</Text>
            </TouchableOpacity>
          </View>
        )}

        {studio.controls.sliders.map(({ key, ...slider }) => (
          <Slider key={key} {...slider} />
        ))}

        <View style={styles.buttonRow}>
          <TouchableOpacity
            style={styles.button}
            activeOpacity={0.8}
            onPress={studio.onToggleSkeleton}
          >
            <Text style={styles.buttonText}>
              {studio.controls.showSkeleton
                ? studio.text.skeletonOn
                : studio.text.skeletonOff}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.button}
            activeOpacity={0.8}
            onPress={studio.onResetTransform}
          >
            <Text style={styles.buttonText}>{studio.text.reset}</Text>
          </TouchableOpacity>
        </View>

        <FilePickerButton
          style={styles.button}
          labelStyle={styles.buttonText}
          onPick={studio.onPickBody}
        >
          {studio.text.pickPhoto}
        </FilePickerButton>
        <TouchableOpacity
          style={[
            styles.button,
            styles.primary,
            studio.controls.saving || !studio.controls.canSave ? styles.busy : null,
          ]}
          disabled={studio.controls.saving || !studio.controls.canSave}
          activeOpacity={0.8}
          onPress={studio.onShare}
        >
          <Text style={styles.primaryText}>
            {studio.controls.saving
              ? studio.text.saving
              : studio.text.saveShare}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0d1117',
  },
  stage: {
    flex: 1,
  },
  garmentImg: {
    width: '100%',
    height: '100%',
  },
  skeletonDot: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(88,166,255,0.9)',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1b2330',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  bannerText: {
    color: '#f0b429',
    fontSize: 13,
    flex: 1,
  },
  bannerDismiss: {
    color: '#8b949e',
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 12,
  },
  controls: {
    backgroundColor: '#161b22',
    padding: 16,
    gap: 10,
  },
  status: {
    fontSize: 13,
    color: '#58a6ff',
    fontWeight: '600',
  },
  button: {
    flex: 1,
    backgroundColor: '#21262d',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
  },
  buttonText: {
    fontSize: 15,
    color: '#c9d1d9',
    fontWeight: '600',
  },
  primary: {
    backgroundColor: '#238636',
  },
  busy: {
    opacity: 0.6,
  },
  primaryText: {
    fontSize: 15,
    color: '#fff',
    fontWeight: '700',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1b2330',
    borderRadius: 8,
    padding: 10,
  },
  noticeError: {
    backgroundColor: '#3a1f1f',
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    color: '#8b949e',
  },
  noticeErrorText: {
    color: '#f85149',
  },
  noticeDismissButton: {
    marginLeft: 8,
  },
  noticeDismiss: {
    color: '#c9d1d9',
    fontSize: 18,
    paddingHorizontal: 6,
  },
});
