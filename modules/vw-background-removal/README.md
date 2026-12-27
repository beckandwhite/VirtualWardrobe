# vw-background-removal

Local Expo native module for **on-device background removal** (issue #64). Produces a
transparent PNG cut-out of the foreground subject, fully offline.

## Requirements

- **Custom dev build required** — this module contains native Swift/Kotlin code and
  **cannot run in Expo Go**. Prebuild/dev-client support is implemented (#75);
  follow the [custom dev build setup](../../docs/dev-setup.md#11-custom-dev-build-m5-4)
  and rebuild the native binary to link this module.
- **iOS 17+** — uses Vision `VNGenerateForegroundInstanceMaskRequest`. Older iOS
  versions degrade (no-op).
- **Android API 24+** — uses ML Kit Subject Segmentation
  (`com.google.android.gms:play-services-mlkit-subject-segmentation`). The model downloads on first use.

## JS API

For a caller under `src/capture/` (as in the native capture adapter), use the
relative import below. This local module is not installed as a package named
`modules/vw-background-removal`; adjust the relative path for other caller locations.

```ts
import { removeBackgroundAsync, isAvailable } from '../../modules/vw-background-removal';

const { uri, removed } = await removeBackgroundAsync(inputUri);
// removed === true  -> `uri` is a new transparent PNG in the cache dir
// removed === false -> `uri` is the original input, unchanged
```

## Graceful degradation

`removeBackgroundAsync` **never throws** for expected conditions. When the native
module is absent (Expo Go / not yet built), the platform is unsupported (iOS < 17,
Android < 24), or no subject is detected, it resolves to `{ uri, removed: false }`
with the original URI. `isAvailable` reports whether the native module is linked into
the current binary.

Unexpected failures **reject** (#238) so they are distinguishable from passthrough.
The native modules reject with a stable code and a generic message (no input URI,
device path, or underlying error text):

| Code | Meaning |
| --- | --- |
| `ERR_BG_REMOVAL_DECODE` | Input image could not be resolved/decoded |
| `ERR_BG_REMOVAL_SEGMENTATION` | Vision / ML Kit segmentation failed (or an unclassified error) |
| `ERR_BG_REMOVAL_MODEL_UNAVAILABLE` | Android only: ML Kit model not yet downloaded |
| `ERR_BG_REMOVAL_RENDER` | iOS only: cutout mask/PNG could not be rendered |
| `ERR_BG_REMOVAL_WRITE` | Cutout PNG could not be written |

The bridge re-throws these; the app wrapper `src/capture/removeBackground.ts` logs a
single `removeBackground` WARN to the structured log and keeps the original image, so
capture never blocks.

## Security audit

Audited 2026-11-28 (issue #127, M9 Security). Findings: **none — no fix required.**
The module requests no permissions beyond what the main app already declares, its
error paths leak no device-local paths or identifiers to the JS layer, and it makes
no user-controlled network requests. Detail per acceptance criterion:

### AC1 — Permissions

- **iOS:** The config plugin (`app.plugin.js`) adds only `NSCameraUsageDescription`
  and `NSPhotoLibraryUsageDescription`, and **only when not already present**. The
  main app's `ios/VirtualWardrobe/Info.plist` already declares both (along with
  `NSMicrophoneUsageDescription` and `NSLocalNetworkUsageDescription`), so the plugin
  is a no-op for this app and adds **no new permission**. The Swift source
  (`ios/VwBackgroundRemovalModule.swift`) declares no permission itself: it uses only
  Vision, CoreImage, and a `FileManager` write to the caches directory — none of which
  require a permission.
- **Android:** The module ships **no `AndroidManifest.xml` fragment** (the module
  directory contains only `build.gradle` and the Kotlin source), so it declares no
  Android permissions. `build.gradle` sets `minSdkVersion 24` and pulls
  `com.google.android.gms:play-services-mlkit-subject-segmentation:16.0.0-beta1`; any `INTERNET` usage is a
  *library-level* dependency of ML Kit (its model download, see AC3), not a
  permission the module declares.

### AC2 — Error payloads returned to JS

_Updated by #238:_ unexpected failures now reject instead of resolving the fallback,
but the payload is still log-safe. Every native catch discards the caught error and
rejects with a fixed code plus a fixed generic message (see the table above); Android
passes no `cause`. Expected passthrough still resolves `{ uri: <input>, removed: false }`.

Consequently no error payload contains a stack trace, an underlying `error.message`, an
input URI or device path, or a user identifier (no IDFA / `identifierForVendor` / UDID anywhere in the module). The only
path in a fallback is the **original input URI**, which the caller already supplied —
an echo, not a leak. The cache path the module *does* construct
(`vw-bg-removed-<UUID>.png`) is produced and returned only on the **success** path, and
its filename is a random `UUID` (not a user identifier). No fix required.

### AC3 — Network

- **iOS:** fully on-device — Vision `VNGenerateForegroundInstanceMaskRequest` +
  CoreImage + a `FileManager` caches write. No network.
- **Android:** ML Kit Subject Segmentation downloads its model on first use, which is a
  network fetch. It is handled by Google Play Services / the ML Kit runtime using a
  **fixed, vendor-controlled model URL** — the module passes no URL (only
  `SubjectSegmentation.getClient(options)` and `process(image)`), so the destination is
  not user-controlled. This is already noted above ("The model downloads on first use").

A grep of the module confirms no `URLSession`/`NSURL`/`fetch`/`okhttp`/`retrofit`/
socket/WebView usage on either platform. No fix required.

### AC5 — Verification

`npm run typecheck` and `npm run lint` pass on a clean tree; no code change was needed
because the audit found nothing to fix.

## Testing

### Automated — JS bridge (CI)

`tests/capture/backgroundRemoval.test.ts` runs in Node/Jest and covers the full
bridge contract without a device. It mocks `expo-modules-core` to exercise:

| Scenario | Expected result |
|---|---|
| Module not linked (`null`) | `{ uri: input, removed: false }` |
| Valid success result | `{ uri: outputPng, removed: true }` |
| Passthrough result (`removed: false`) | `{ uri: input, removed: false }` |
| Malformed result (no `uri` field, `null`) | falls back to original |
| `removed` type coercion (truthy/falsy non-boolean) | coerced to `boolean` |
| Native call rejects (Error or string) | the rejection is re-thrown unchanged (#238) |

`tests/capture/removeBackground.test.ts` covers the app wrapper: passthrough logs
nothing, while a forced bridge rejection (each `ERR_BG_REMOVAL_*` code) logs exactly
one `removeBackground` WARN and keeps the original URI.

Run with:

```sh
npx jest tests/capture/backgroundRemoval.test.ts tests/capture/removeBackground.test.ts
```

### Manual — native iOS (device or Simulator)

**Prerequisites:** iOS 17+ device or Simulator; custom dev build (prebuild enabled, see #75).

**Build:**
```sh
npx expo prebuild --platform ios
npx expo run:ios          # or open ios/ in Xcode and run on target
```

**Test matrix:**

| Condition | How to reproduce | Expected |
|---|---|---|
| Success path | Capture a photo of a person against a plain background | Result screen shows cutout; `removed: true` in logs |
| No subject found | Capture a photo of a landscape/object with no clear foreground | Falls back to original; `removed: false` |
| iOS < 17 | Run on a Simulator with iOS 16 runtime | Skips segmentation; `removed: false`; capture completes |
| Module missing (Expo Go) | Open the app in Expo Go | `isAvailable === false`; capture completes without cutout |

**Output verification:** when `removed: true`, the cached PNG must be readable and
contain transparent pixels. Verify in the review screen: the cutout preview must show
a transparent background (checkerboard or app background visible around the subject).

### Manual — native Android (device or Emulator)

**Prerequisites:** API 24+ physical device or AVD; custom dev build; Google Play Services
present (ML Kit model download requires Play Services).

**Build:**
```sh
npx expo prebuild --platform android
npx expo run:android
```

**Test matrix:**

| Condition | How to reproduce | Expected |
|---|---|---|
| Success path (model cached) | Capture a photo of a person; model already downloaded | Cutout PNG; `removed: true` |
| Model not yet downloaded | First run with no network access | Keeps original; one `removeBackground` WARN with `ERR_BG_REMOVAL_MODEL_UNAVAILABLE` |
| No subject found | Capture landscape/text only image | Falls back to original; `removed: false` |
| API < 24 | Run on an emulator with API 23 | Build-level minSdk blocks install; document the block |
| Module missing | Run a bare managed-workflow build without the module linked | `isAvailable === false`; capture completes |

**Output verification:** same as iOS — the review screen must display a transparent-background
cutout when `removed: true`. The output file extension must be `.png` (JPEG cannot
represent transparency).

### CI limitations

The iOS and Android native paths require a physical device or platform-specific
emulator/simulator and cannot execute in the standard macOS/Linux Node CI runner.
The JS bridge tests give confidence that the contract and fallback logic are correct;
native paths are verified manually per the matrices above and on each platform
release that touches `VwBackgroundRemovalModule`.
