# Decisions & Decision Log

All VirtualWardrobe decisions in one chronological stream, oldest at top — **append newest at the bottom**. Two tiers share the timeline:

- **Architecture decisions (ADRs)** — the big, durable, locked choices. Referenced by number (`ADR-001` … `ADR-010`) across the codebase. They were locked at the planning phase (the first dated section below).
- **Build decisions (`D1`, `D2`, …)** — the smaller, in-flight, implementation-level calls made while building each milestone, each with its rationale.

---

## 2026-09-18 — Planning phase: architecture decisions locked (ADRs)

VirtualWardrobe — a virtual-wardrobe + try-on web/app.
Status of this document: locked as of planning phase (2026-09-18).

### ADR-001: Core try-on mechanism = Compositing / AR overlay
- **Decision:** For the MVP, the garment is composited onto a body photo with pose-aware
  auto-scaling and manual fine-tuning. No generative model, no true 3D.
- **Why:** Fastest path to a "wow" that's understandable and demonstrable. Generative VTO
  (CatVTON/IDM-VTON) and real 3D are explicitly deferred to post-MVP.
- **Consequences:** UI must expose manual position/scale/rotation/opacity controls as a
  first-class feature, not an afterthought.

### ADR-002: Clothing source = "Both" (user wardrobe + bundled catalog)
- **Decision:** Support user-captured items and a bundled store catalog.
- **Why:** Makes the product feel complete and gives the studio something to try even on day one.
- **Consequences:** Data model has both `Item` (user) and `StoreItem` (catalog). Catalog is
  **bundled** (local JSON + images), not a live API, to honor "fully local".

### ADR-003: Front-end = Expo (React Native), ships Web + iOS + Android
- **Decision:** One codebase via Expo Router; all three targets in scope.
- **Why:** User chose "real app" long-term; Expo covers web + native from one tree.
- **Consequences:** Hardest part is native on-device ML (see ADR-005). Web is the safe
  onboarding path.

### ADR-004: Data boundary = "Fully local + optional sync"
- **Decision:** Body photos and wardrobe stay on-device; cloud sync is opt-in and deferred.
- **Why:** Privacy-first; avoids GDPR personal-data processing in MVP. Portfolio quality.
- **Consequences:**
  - No server in MVP. No personal-data upload.
  - Catalog stays bundled/local.
  - "Guest now, account later" (ADR-007) is the only near-term auth-ish thing, and it is
    also deferred.

### ADR-005: Pose-aware drape on Web first; native pose is a spike
- **Decision:** Ship pose-aware drape on Web via TensorFlow.js MoveNet/MediaPipe for the
  demo. Native uses **manual overlay** in MVP; on-device MediaPipe is a non-blocking spike (M3).
- **Why:** Web pose is zero-native-pain and still gives the screenshot-worthy demo. Native
  on-device ML needs an EAS prebuilt build + a learning curve and would block everything else.
- **Consequences:**
  - Must have a clean `PoseProvider` abstraction so web (ML) and native (manual fallback)
    share the same composer UI.
  - A manual-overlay fallback is required so the app is fully usable on device without ML.
  - EAS prebuilt + MediaPipe remains the #1 risk item; tracked as `M3-1 [spike]`.

### ADR-006: Local DB = expo-sqlite now; WatermelonDB only when sync lands
- **Decision:** Start with `expo-sqlite` for simplicity.
- **Why:** Side-project velocity; sync is not in MVP.
- **Consequences:** Migration to a sync-aware store is a future task, not now.

### ADR-007: Auth = Guest now, account later
- **Decision:** No server auth in MVP. Onboarding is permission-granting, not sign-up.
- **Why:** With ADR-004 (local data), server auth adds cost and a backend for no MVP value.
- **Consequences:** "Onboarding + permissions" replaces "auth first". Account/sync is a
  separate, later milestone (M3-4 [optional]).

### ADR-008: MVP scope = M0 (Foundations) + M1 (Wardrobe) + M2 (Try-On)
- **Decision:** First shippable milestones are foundations, wardrobe vertical slice, and the
  try-on studio. Native ML polish is M3.
- **Why:** Delivers a usable app end-to-end while deferring the riskiest work.
- **Consequences:** See `02-product-backlog.md` for the full issue list.

### ADR-009: Target remote = personal github.com (beckandwhite@gmail.com)
- **Decision:** GitHub project/issues live on the **personal** github.com account, not the
  corporate `github.tools.sap`.
- **Why:** Portfolio/side project; should not land on a corporate repo/identity.
- **Consequences:**
  - The machine's `gh` is authed only to github.tools.sap. A `github.com` token must be
    added (see `04-gh-setup.md`). Until then, the project/issues are only local.
    See 03-execution-plan.md / 04-gh-setup.md.

### ADR-010: Node runtime = LTS (Node 22) for toolchain
- **Decision:** Run the Expo toolchain under Node 22 LTS via nvm, even though the machine has
  Node 26.
- **Why:** Expo SDKs target Node 18/20/22 LTS; Node 26 is bleeding-edge and may break the
  Expo CLI / Metro.
- **Consequences:** `nvm use 22` (install first) before `npx create-expo-app`.

### Open questions
- (none at planning phase — see execution plan).

## 2026-09-18 — Build execution begins

- **D1: Skip GitHub entirely; local repo only.**
  User instruction: "skip the GH auth, just initialise the repo, do the initial
  commit then start implementation." No `gh`/push this phase. The
   `scripts/gh-bootstrap.mjs` + `04-gh-setup.md` remain for a later phase.
- **D2: Build on Node 22 LTS via nvm, not Node 26.**
  `node -v` is 26.9.0 globally, but nvm has **v22.23.2**. Expo/Metro target LTS.
  I prepend `source nvm.sh && nvm use 22` in every shell that runs Expo/npm.
   (Supersedes the "nvm use 22" note in ADR-010; now actually done.)
- **D3: Target a stable Expo SDK, not canary/preview.**
  dist-tags at build time show many versions incl. canary-sdk-55/56 and a 58
  canary. I pin to the **stable "latest" tag only** and verify the resulting
   `expo` version in `package.json` after scaffold; no canary.
- **D4: M0 built sequentially, not via parallel subagents.**
  package.json / tsconfig / store / PoseProvider are coupled; parallel writes
   would collide. Independent work (elaborating M1–M3 issue specs) is delegated
   to a background subagent instead.
- **D5: `computeGarmentBox` uses a simple, deterministic anchor-point model.**
  MVP pose→box: for a garment type, pick 1–2 keypoint anchors
   e.g. `top` → (shoulder_mid, shoulder_mid + length) and derive an
   axis-aligned box + scale from shoulder width. Deterministic and unit-testable.
   Real garment-mesh fitting is out of scope. (Detail in M0-2 issue.)
- **D6: Storage via `expo-sqlite` with a single migration + seeded demo rows.**
  No ORM; thin repo layer per entity. Confirms ADR-006. Sync deferred.
- **D7: Onboarding uses the Expo permission APIs** (`expo-camera` camera,
    `expo-image-picker`/media-library photos, `expo-file-system` storage).
    First-run flag persisted in the store. Confirms M0-4 / ADR-007.

## 2026-09-18 — M0 build decisions

- **D8: expo-sqlite uses a `schema_version` row + `IF NOT EXISTS` migration.**
    SDK 57's `openDatabaseAsync(name, options?, dir?)` dropped the old
    `onUpgrade`/version signature. Instead `db.ts` maintains an
    `app_settings('schema_version','0')` row and wraps its own upgrader.
- **D9: `babel.config.js` gates the `react-native-reanimated/plugin` out for M0.**
    No M0 code uses Reanimated — it lands with M2 (drag/scale in the studio).
    The Reanimated 4.5.1 ↔ worklets 0.10.1 babel plugin currently errors out in
    web Metro (`Unknown option: .name`), so we enable it only for M2 when it's
    actually needed. Logged as M0-1 finding, will be revisited.
- **D10: expo-sqlite wasm artifact fails `expo export --platform web`.**
 SDK 57 ships the expo-sqlite web worker with a `wa-sqlite.wasm` import that
 Metro `expo export` (production) can't resolve — the `.wasm` isn't auto-added
 to asset extensions. **Mitigation:** `tsc --noEmit`, `eslint`, and `jest` all
 pass; the app boots in `expo start --web` dev mode where Metro resolves `.wasm`
 from node_modules at runtime. Web-production export is a later task; native
 builds (iOS/Android) have no such issue via a prebuilt dev client.
- **D11: Pin `jest@~29.7` + `@types/jest@~29.5`** to match SDK 57's expected
 versions (doctor flagged jest 30). Keeps jest passing + doctor happy.
- **D12: `react-native-worklets` installed via `npx expo install`** — it's a
 required peer of `react-native-reanimated` and doctor flagged its absence.
- **D13: `tsconfig` excludes `tests/` from the main `tsc --noEmit`.**
 The test files use `describe/it/expect` globals (jest). The project-level
 `tsc` is app-only; jest runs its own tsc via ts-jest. This is the correct
 separation (don't pollute app type-checking with test-runtime deps).
- **D14: `eslint-config-expo` flat config + ignore list.**
 ESLint 10 is incompatible with the `eslint-plugin-react` rule `display-name`
   (`contextOrFilename.getFilename is not a function`) — a known bug that was
 fixed in ESLint 9. Pinned `eslint@~9` and used the flat config from
 `eslint-config-expo/flat.js`.
- **D15: `react-hooks/set-state-in-effect` disabled.**
 The SDK 57 eslint config includes this new React-19 rule that flags the
 standard `useEffect → async load() → setState` pattern used for initial loads
 in `catalog.tsx`, `looks.tsx`, and `wardrobe.tsx`. For MVP scaffolding this
 is a known false positive. Disabling in `eslint.config.js` with a comment;
  revisit when a proper async-loading hook lands.

## 2026-10-03 — Issue triage: #48 navigation regression

- **D59: Treat #48 as a router-state regression, not a data-layer bug.**
  The report contains only an unsymbolicated `InvalidStateError` from `expo-router` and no
  reproduction steps, so duplicate or overlapping route transitions remain a hypothesis, not a
  confirmed cause. The issue is ready for a bounded reproduction/diagnosis followed by a narrow fix.
- **Why:** The app has an existing `src/navigation` layer and focused test coverage opportunities;
  inspect these as starting points, but change only the confirmed failure path.
- **Consequences:** Do not add a same-target debounce/dedupe guard unless reproduction supports it.
  Preserve deterministic deep-link exits and record the evidence and checks in the PR.

## 2026-09-18 — M0-5 grilling + design lock

- **D16: M0-5 design locked via the `grilling` workflow** (7 Q&A, all settled):
   - **Purpose:** minimal end-to-end proof gate; "ugly-but-proves-it", polish deferred to M2.
   - **Garment imagery:** *both* — bundled sample set (Q5 = generate placeholder PNGs) **+ user
    upload**. M0-5 seeds a bundled sample; the capture/typing of a user's own garment is M1-1.
   - **Body photo:** default to a **bundled sample body photo**, allow "pick your own" via
    `expo-image-picker`. Always viewable, zero-permission, reproducible.
   - **Auto-box demo:** inject a hardcoded `SAMPLE_KEYPPOINTS` fixture via a
    `SamplePoseProvider` so the `computeGarmentBox` auto-placement branch runs *visibly* now;
    `MoveNetPoseProvider` lands in M2-1 (same interface, drop-in).
   - **Rendering:** garment overlays a body photo as a real image, positioned by the `Transform`.
   - **Editor:** position via drag, plus scale/rotation/opacity + Reset, all state-driven;
    no Reanimated (Reanimated stays gated per D9 until M2-2).
   - **Pose fixture:** standing, straight-on, arms slightly out (shoulder/hip/ankle).
- **D17: M0-5 status → BUILT** in the same session the design was locked, after the user's go.
   `createPoseProvider()` returns `SamplePoseProvider` (web/M0-5) / `ManualPoseProvider` (native);
   the web TFJS branch is a documented future swap. `app/studio.tsx` added; `wardrobe`/`looks`
   deep-link in; `SamplePoseProvider` + fixture unit-tested.
- **D18: `grill-me`/`grilling` skills installed from the public ecosystem**
    (`npx skills add mattpocock/skills@grill-me` + `@grilling` → `~/.agents/skills/`). The
    `skill` tool's registration list is cached from session start, so `grilling` was executed
    by reading its `SKILL.md` directly this session; it will appear in the tool list in future
    sessions. The `grill-me` global install printed a harmless
    "PromptScript does not support global skill installation" note — the universal variant
    (OpenCode/agent-agnostic) is the one that matters and it installed.

## 2026-09-19 — M1/M2 grilling (D19)

Grilled the M1-1…M2-4 issues against the *built* M0 code; several written plans contradicted
what M0 shipped. Locked outcomes below; the issue docs are amended to match.

- **D19.1 — deep-link param canonical = `?id=`.** The built studio (`app/studio.tsx`) reads
  `useLocalSearchParams<{id}>` and `wardrobe.tsx` pushes `/studio?id=<id>`, but M1-3/M0-5 text
  said `?item=`. Mismatch = silent "first wardrobe item" fallback with no crash. **Standardize on
  `?id=`**; amend M1-3 to match the built code. (One source of truth: the code.)
- **D19.2 — M1-before-M2.** M2's "wow" needs a *believable* garment+body image, which only M1-1/M1-2
  produce (M0-5 ships flat placeholder PNGs). **Land M1 (image work) before M2.** M2-1 (web pose) is
  the exception — it's independent (depends only on M0-2) and can proceed in parallel.
- **D19.3 — M2-1 vs ADR-004: *vendor* the model, stay local.** `@tensorflow-models/pose-detection`
  fetches the model by URL and `@tensorflow/tfjs` may JIT — a direct conflict with ADR-004
  ("fully local / no network"). **Resolution: vendor `model.json`+weights via `expo-asset` (a
  one-time local cache, no runtime network) and point `modelUrl` at the local asset.** Accept the
  higher effort vs "npm i two packages"; amend M2-1 to add the vendor+cache task.
- **D19.4 — adopt a tab layout; routing restructure.** M1/M2 issues assume a `(wardroute)` group but
  the app is flat. **Decision: tab-based layout** — 3 tabs [Wardrobe `(wardrobe)/index`, `catalog`,
  `looks`]; studio stays **flat** `app/studio.tsx` (a modal, not a tab — M2-2's `app/studio/StudioScreen.tsx`
  is amended to flat). Catalog/looks become real tabs (not "More"). This is a refactor touching
  `_layout.tsx` + every deep-link; it is part of M1-1's scope as the routing baseline.
- **D19.5 — M1-1 draft = `type='other'` + default color, no migration.** The `items` table has no
  draft/status column (`type`/`color` are NOT NULL). A draft is an `Item` row with
  `type='other'` and a placeholder color until typed in M1-2. M1-1 documents this; no schema change.
- **D19.6 — M1-4 replaces the in-code seed.** M0-4's `onboarding.ts` calls `r.seedCatalog()`, which
  upserts a hardcoded `CATALOG` array with empty `imagePaths` (gated by `catalog_ingested`). M1-4
  supersedes this: manifest `assets/store.json` + `src/catalog/ingest.ts`, still gated by the same
  flag. The in-code seed is removed when M1-4 lands.
- **D19.7 — M2-2 re-enables Reanimated.** `babel.config.js` omits
  `react-native-reanimated/plugin` because it broke web Metro while unused (M2-1 handoff note, D9).
  For M2-2 the plugin is re-enabled and **web + native builds are re-verified** (known regression
  risk, accepted).
- **D19.8 — M2-3 adds `expo-sharing` + `export.ts`.** `exportTryOn` flattens body+garment at the
  final transform: web = `<canvas>` `toBlob`; native = `expo-image-manipulator` composite. Result
  path → `TryOn.outputPath` (existing column, no migration). `expo-sharing` added as a dependency.
- **D19.9 — M2-4 polishes the fallback banner.** M0-5 ships plain "adjusting manually" text; M2-4
  makes it a **dismissible, polished** affordance (native shipping path, not a throwaway — ADR-005).
- **D19.10 — build order:** `M1-1 → M1-2 → M1-3 → M1-4`, then `M2-1 (vendor) ∥ M2-2`, then `M2-4`,
  then `M2-3`. Topologically sound (M1-3→M1-4, M1-2→M2-2, M2-2→M2-3/M2-4).

## 2026-09-20 — M2-1 (web MoveNet) lands

- **D20.1 — platform-split `providers` keeps `@tensorflow*` out of the native bundle.** The
   factory is three files: `providers.ts` (generic, native default = `ManualPoseProvider`, no
   TF import), `providers.web.ts` (web factory, default = `MoveNetPoseProvider`), and
  `providers.native.ts` (re-exports `providers.ts`). Expo Metro resolves the `.web`/`.native`
   variant by platform, so the native bundle never resolves the web file and can tree-shake the
  TF packages. This is the structural guarantee for M2-1 AC4 ("no `@tensorflow*` in native").
   (A `.native`-only file isn't universally resolved by every Metro version, which is why
   `providers.ts` remains the always-resolvable fallback.)
- **D20.2 — lazy + cached + dynamic `import()` in `poseLoader.ts`.** `loadPoseDetector()` is a
   single-flight promise: it `await import()`s `@tensorflow/tfjs-backend-webgl` (self-registers
  on import), sets backend `webgl` (falls back to CPU on headless/jsdom), then
  `createDetector(SupportedModels.MoveNet, { modelType: movenet.modelType.SINGLEPOSE_LIGHTNING,
  modelUrl })`. `pose-detection` 2.x uses `createDetector(MoveNet, …)` — NOT the 1.x
  `movenet.create()` — so the loader is written against the installed 2.1.3 API.
- **D20.3 — model bytes gitignored + `modelUrl.ts` committed-pointer.** Per user instruction the
   ~MB weights are **gitignored** (`public/pose/**`, keep `.gitkeep`) with a `docs/dev-setup.md`
   + `npm run fetch:pose` to populate a fresh clone, because committing ~40 MB to git is a real
   repo decision the user deferred. `src/pose/modelUrl.ts` is the *committed* `MOVENET_MODEL_URL`
   export (default `undefined`); the fetch script overwrites it via `--emit-url-only`. When
   `undefined`, the model load fails at runtime → `PoseUnavailable` → `safeEstimate` degrades to
  manual (documented "skip" path in dev-setup §3).
- **D20.4 — tfhub.dev is dead.** `tfhub.dev/google/tfjs-model/movenet/*` 302-redirects to Kaggle
  and the old `tfhub-public` GCS bucket is gone, so `fetch:pose` may fail. Documented three
  fallbacks in `docs/dev-setup.md` (mirror via `MOVENET_URL`, hand-place + `--emit-url-only`, or
   skip → manual fallback). The model source is a known external dependency; tracking it as dev-env
  debt in **M3-5**.
- **D20.5 — `ml` DoD (screenshot) waived this session; raised as M3-5.** The sandbox renders no
  browser, so the `ml` DoD's "attach a screenshot + demo note" can't be satisfied here. **New
  backlog item M3-5** (`Plans/issues/M3-5.md`, labels `debt, tooling, M3`) proposes a
  **Playwright** headless harness (`npm run e2e:pose`) that renders the web studio on a fixture
  body photo, runs MoveNet, and captures a PNG — closing the loop. M3-5 depends on M2-2
  (auto-box) so there's real auto-place to assert on. The `tooling` label was added to the backlog
   scheme.
- **D20.6 — skeleton overlay as a React-Native layer, not `react-native-svg`.** M2-1 asks for a
   "faint keypoint/skeleton overlay (`react-native-svg` or a transformed overlay layer)". Since
  `react-native-svg` isn't an install (like `@expo/vector-icons`, text-labels-only for MVP), the
   studio renders keypoints as absolutely-positioned `View`s — segments via a rotated `View`
  (angle from `atan2`) and dots as round `View`s — toggleable by a "Skeleton" button. This is the
   `transformed overlay layer` option in the issue; it's a no-dep, web- + native-compatible
  stand-in.

## 2026-09-20 — M2-2/M2-3/M2-4 land (Reanimated + export/share + fallback polish)

- **D21.1 — D19.7 resolved: the Reanimated plugin re-enabled without the historical web-metro break.**
   Re-enabling `react-native-reanimated/plugin` (D19.7) was the accepted regression risk; it did
   **not** re-break web metro. The historical `babel.config.js` note ("Unknown option: .name")
   was from an *older* Reanimated/worklets split — on the installed `react-native-reanimated@4.5.1`
   (+ `react-native-worklets@0.10.1`) the plugin transforms a worklet fixture cleanly (verified with
   `babel.transformFileSync` over a temp worklet: no throw). `babel.config.js` now enables it as the
   last plugin. (If a future web-metro break recurs, the fallback is to gate the plugin behind
   `platform` — not done now, no symptom.)
- **D21.2 — one numeric shared value per transform field, not a single object shared value.**
  Reanimated 4's `withTiming` is typed `AnimatableValue` (a number / color / a known
   `AnimatableValueObject`), *not* an arbitrary `Transform`, and `SharedValue.value` (not
   `.current`) is the access API in v4. The studio therefore keeps five numeric `useSharedValue`s
   (`sx/sy/ss/srot/sop`) plus a `size` shared value, composed in one `useAnimatedStyle`, and mirrored
   back into a single `Transform` via `useAnimatedReaction` + `runOnJS(setMirror)`. Every write goes
   through `applyTransform` which clamps the assembled transform via the pure `clampTransform` (D21.3)
   before pushing each field through `withTiming`. This keeps the editor on the UI thread (the M2-2
   "no main-thread jank" goal) while giving one canonical `Transform` for serialization.
   `react-hooks/immutability` flags the `.value =` writes as "modifying an immutable" — a known false
   positive for Reanimated; disabled via a file-level `/* eslint-disable */` with a comment.
- **D21.3 — native "two-image composite" is unavailable; export degrades to the garment image.**
   M2-3 asks for `expo-image-manipulator` to composite body+garment. The installed
   `expo-image-manipulator@57.0.19` only exposes single-image actions (`resize/rotate/flip/crop/
   extent` + a web-only `extent`); there is no two-image compose op. Rather than pull a new dependency
   (ADR: minimal deps), `exportTryOn` splits: **web** composites body+garment on a real
   `<canvas>` (the `compose` core, unit-tested in `tests/composer/export.test.ts`); **native**
   degrades to exporting the garment image itself via `manipulateAsync(gUri, [], { JPEG })` — the
   garment is what the user is trying on, so it's the honest output. `expo-media-library` is not an
   install, so "Save to Photos" = the `expo-sharing` share sheet (iOS/Android save to the media
   library) on native and `downloadDataUri` on web. Pure `compose` lives in `src/composer/compose.ts`
   (expo-free, jest-runnable); `src/composer/export.ts` adds the platform bits and is imported
   directly by the app (not the barrel, so jest never resolves the expo modules).
- **D21.4 — `compose` is an injectable pure core; the platform layer wraps it.** `compose(input,w,h,
   makeCanvas)` takes a `makeCanvas` factory so the M3-5 Playwright harness and the jest stub can
   both feed a 2D context and assert the layers were drawn into the expected rects (body full-canvas,
   garment at `x*w,y*h` + rotation + `max(w,h)*scale` side). On web the caller supplies
   `document.createElement('canvas')`; in tests a recorded stub. This is the seam M3-5 closes.
- **D21.5 — M2-4 is satisfied by the same studio, no UI branch.** The manual fallback is a *data*
   difference (`keypoints.length === 0` → `autoPlaced=false`), not a UI branch: `autoTransformFor([])`
   returns the identity `Transform`, the sliders/drag operate identically, and only `autoPlaced`
   drives the dismissible "adjusting manually" banner. The sole `Platform.OS` use in the studio is the
   export/save path (D21.3), which is a data/behavior difference, not an editor branch — matching M2-4's
   "reviewer can see the only platform difference is provider selection, not UI branching".
- **D21.6 — in-sandbox verification ceiling.** No simulator/browser in the sandbox, so M2-2's "smooth /
   no jank", M2-3's live share sheet + native export, and M2-4's "produces a saved look on native"
   are code-complete and unit-tested (`clampTransform`, `autoTransformFor`, serialize round-trip,
   `compose` layer geometry) but **not runtime-exercised**. This is the `ml`/`spike` DoD tracked by
    M3-5 (headless Playwright `e2e:pose`); the manual-fallback path *is* exercised (manual provider
    returns `[]`, banner shows). Same precedent as M2-1 D20.5.
- **D21.7 — M3-1 is NO-GO in-sandbox; M2-4 remains the native path.** No device/emulator/
   camera/EAS account in the sandbox, so on-device pose cannot be built, run, or timed. Per the
   spike's non-blocking design, the manual fallback (M2-4 / ADR-005) is the shipping native path
   and the UI is untouched. A `MediaPipePoseProvider` scaffold is deferred behind a "device
   available" trigger; a one-day revisit flips this to GO. No ADR change (ADR-005 already encodes
   "native pose is a spike; manual is the shipping path"). Full evidence, the drop-in path, and
   the re-open trigger are on the M3-1 issue (#14).
## 2026-09-20 — M3-2 lands + backlog reconciliation

- **D22.1 — unified share sheet (`src/composer/share.ts`) is the single share path.** Both the
   studio (M2-3 "save & share") and the Looks gallery (`app/(tabs)/looks.tsx`, M3-2) call
   `shareLook`/`persistLook`; zero duplicated share code (M3-2 AC3). A `Looks` tab now sits in
   `app/(tabs)/_layout.tsx` so the gallery is discoverable (M3-2 AC5). M3-2 is **BUILT** (all ACs
   checked in `Plans/issues/M3-2.md`).
- **D22.2 — `import/no-unresolved` off for `scripts/**/*.mjs`.** The M3-5 harness
   (`scripts/pose-smoke.mjs`) does an *optional dynamic* `import('@playwright/test')` that is
   only present when the browser pass is enabled, and is explicitly skipped (exit 0) when absent.
   A static resolver false-positives "unresolved" on a clean checkout, so the rule is disabled for
   the `vw/node-scripts` config block (mirroring the existing node-globals treatment there). This
   keeps `npx eslint . --max-warnings 0` green so the gate reflects "work is ready" instead of a
   tooling artifact.
- **D22.3 — M3-5 status is BUILT-with-waived-browser-pass, not DONE.** `pose-smoke-path.mjs`
  (pure skip-decision + self-test, `e2e:pose:check`) and `pose-smoke.mjs` (`e2e:pose`, skippable,
  exits 0 with a demo note when neither a browser nor the model is present) are wired. The
  Chromium screenshot (AC1) is only produced on a machine with `@playwright/test` + the model —
   the same in-sandbox ceiling as D20.5/D21.6.
## 2026-09-20 — M3-3 lands (i18n + branded splash) + backlog reconciliation

- **D23.1 — i18n is a zero-dependency in-house catalog, not i18next.** M3-3 suggests
   `i18next` + `react-i18next`, but the project's standing philosophy is minimal deps
  (D21.3 refused a new dep for the composer; D7 favors in-house where the surface is
   small). The onboarding flow that needed i18n most is the smallest surface, and a
   2-locale catalog is a `Record<Locale, Record<string,string>>` + one pure `translate`
   function — strictly more legible than `i18next.init()`, with zero runtime cost. So:
    `src/i18n/strings.ts` (pure core, jest-runnable, like `compose`/`autoBox`) +
   `src/i18n/useI18n.tsx` (React provider, language persisted via `r.setSetting('language', …)`)
   + `src/i18n/LanguageSwitcher.tsx`. **2 locales: en + es.** If a 3rd locale or plural/
   interpolation needs appear, that's the trigger to adopt i18next — not before.
- **D23.2 — language switch re-renders via context state, not a native reload.** `setLocale`
   updates React context state (instant re-render of the consuming tree) and persists to
    `app_settings`. No `expo-localization`, no `reloadAsync` — so a switch provably cannot
   reload-crash the app (M3-3 AC2). A `language` seed is added to `app_settings` in
   `initStore` next to `has_onboarded`/`catalog_ingested`.
- **D23.3 — branded splash via core `app.json` `splash` (no `expo-splash-screen`).** The
   `splash` key is a core Expo config, so a branded splash needs no plugin dep. `app.json`
   now points `splash.image` at the existing `assets/splash-icon.png` with bg `#E6F4FE`
   (matching the adaptive-icon background). Icons themselves already existed from M0-1.
   AC1 ("builds + launches on both platforms") and the AC3 screenshot kit are **not**
    verifiable in-sandbox (no iOS/Android build / no rendered run — same ceiling as D20.5 /
     D21.6 / M3-1 NO-GO), so M3-3 is recorded **PARTIAL**, not DONE.
## 2026-09-21 — Dead MoveNet source: two autonomous work items (D24)

Ran `npm run fetch:pose` to vendor the web pose model (M2-1 / M3-5). It failed: `tfhub.dev`
returns a Kaggle **HTML page** (5.7 KB), which the script then wrote as `model.json` and tried
to `JSON.parse` ("Unexpected token '<'"). Probed the landscape: `tfhub.dev`→Kaggle HTML,
`tfhub-public`/`modelzoo-asia` GCS 404, jsDelivr/githack/statically `tfjs-models` 404 (the
repo ships **source**, not weights). The only live byte for this model is an **ONNX** graph
on HuggingFace (`Xenova/movenet-singlepose-lightning`, `onnx/model.onnx` ≈9.4 MB, HTTP 200) —
the **wrong format**, since `@tensorflow-models/pose-detection@2.1.3` (hardcoded dead
`tfhub.dev` URL) needs a **TFJS graph** (`model.json` + `weightsManifest` shards).

- **D24.1 — deleted the corrupt `model.json`.** The failed `fetch:pose` left a 5.7 KB Kaggle
  HTML page at `assets/pose/movenet-singlepose-lite/model.json` (not a graph). Removed it so it
  can't masquerade as a valid model; `public/pose/` was already empty.
- **D24.2 — two autonomous work items, mutually substitutable.** Created **M3-6** and **M3-7**
  as **autonomous subagent briefs** (no human in the loop; each logs its own decisions here and in
  its issue file, finishes DONE/NO-GO/PARTIAL). Both vendor into the same
   `public/pose/movenet-singlepose-lite/` drop-in slot + `--emit-url-only`, so whichever lands
  first with a *verified* graph wins and the other closes as superseded:
     - **M3-6 (START FIRST, fast):** synthesize the TFJS graph by converting the live ONNX with
       `tensorflowjs_converter --input_format=onnx --output_format=tfjs_graph`. Highest
       uncertainty (converter op-coverage — `NonMaxSuppressionV3`/`SpaceToDepth` etc.); bails to
       NO-GO fast. User's "start first" gut call — quickest route to a real model.
     - **M3-7 (long-term, reliable):** source a *known-good* TFJS graph (teammate cache / a repo
       that vendors `model.json` + shards), verify API-compat against
       `node_modules/@tensorflow-models/pose-detection/dist/movenet/`, record provenance (URL +
       sha256). The durable path if M3-6's converter can't reproduce the op set.
- **D24.3 — keep it local per ADR-004.** The HuggingFace fetch is a one-time **build-time**
  vendoring step; at runtime the model loads by URL to a bundled asset, no network.

## 2026-09-21 — §7 limitations → six autonomous env work items (D25)

`docs/dev-setup.md` §7 names two unmet dev-env prerequisites the user bumped into: **§7.1**
*"can't render a web UI"* (`@playwright/test` not installed — M3-5's browser pass is waived,
deferring AC1 / M2-1's `ml` DoD) and **§7.2** *"can't run the iOS/Android simulator"*
(native E2E out of scope). The user asked to raise work items to stand these up — **both the
docs and the actual setup on this MacBook** — and (where easier) to split them 2 per platform.
Checked first for duplicates: M3-5 is the *harness script* (explicitly defers the browser
pass), M3-1 is the *on-device pose* spike (NO-GO) — **neither** is about standing up a test
environment, so all six are net-new.

- **D25.1 — three doc + setup pairs, six items, all autonomous briefs.** Symmetry with the user's
  "2 each" ask and the M3-6/M3-7 pattern:
    - **Playwright:** M3-8 (docs) / M3-9 (setup on this mac) — unblocks M3-5 AC1 + M2-1 `ml` DoD.
    - **Android:** M3-10 (docs) / M3-11 (setup) — unblocks M1-1 AC1's camera→Item-draft on-device.
    - **iOS:** M3-12 (docs) / M3-13 (setup) — same on iOS; the host **is** macOS, so iOS is the
      pair most likely to actually pass in-sandbox (unlike headless Chromium / Android emulator).
  Each `issue` file is a self-contained autonomous brief (no human in loop; self-logs to this
  file; finishes DONE/NO-GO/PARTIAL). `docs` = the repeatable prose; `setup` = the *execution*
  half that proves it on this machine.
- **D25.2 — scope is the *environment*, never on-device ML.** All six are tooling/docs/qa; the
  on-device *pose* capability stays M3-1's NO-GO domain. The native test envs verify the **manual**
  `PoseProvider` path (`providers.native.ts` / M2-4, dev-setup §3), not MoveNet.
- **D25.3 — a setup item that can't run here is still valuable.** Like D24's "NO-GO is expected
  and useful," a `setup` item blocked by the known in-sandbox ceiling (D20.5 / D21.6 / M3-1)
  records a **NO-GO/PARTIAL with the exact blocker** — a precise record of what a capable
  machine must do, not a dead end. No half-broken toolchain config is left behind (roll back).
- **D25.4 — `dev-setup.md` §7 now cross-references the pairs.** §7.1 → M3-8/9, §7.2 → M3-10/11/
   12/13, so each limitation entry points straight at its unblock.

## 2026-09-21 — M4 QA sprint begins (M4-1 repository regressions)

- **D26.1 — M4-1 covers the repo with a faithful in-memory fake DB, not a device/wasm harness.**
  The persistence contract in `src/store/repo.ts` is pure data logic, so the suite
  (`tests/store/repo.test.ts`, 28 tests / 5 describe blocks) drives the *real* `r` object
  against a hand-rolled fake of the four expo-sqlite surface methods
   (`getFirstAsync`/`getAllAsync`/`runAsync`/`withTransactionAsync`) + a `jest.mock` of `db.ts`'s
  `getDb` that hands the repo the active fake. No `@testing-library/react-native`, no native
   runtime, no `.wasm` — the same structural-fake style as `tests/catalog/ingest.test.ts`.
- **D26.2 — assert the *actual* `rowToPaths`/`rowToTags` asymmetry, record a latent finding.**
  `rowToTags` trims + drops empties; `rowToPaths` only drops *empty-string* fragments, so a
  `' '` (whitespace-only) fragment **survives**. The test asserts the real behavior (don't change
   production code to make a test pass) and flags the asymmetry as a non-blocking robustness note:
   paths aren't trimmed the way tags are. No clean-data caller is affected.
- **D26.3 — deterministic fault-injection for the missing-row error path.** `insertItem` /
   `insertStoreItem` throw `'<entity>: row missing after insert'` when the post-insert read
   returns null; the fake exposes `setFailAfterInsert(true)` so that branch is asserted without a
   real DB.
- **D26.4 — `jest` baseline moves 48→76 tests (7→8 suites).** The new `store/repo` suite is the
   first persistence-layer coverage; gates (tsc + eslint + jest) stay green.
## 2026-09-21 — M3-6 conversion attempt

- **D27: M3-6 is PARTIAL on this Windows host.** The Hugging Face MoveNet ONNX source downloaded
  successfully (9,413,268 bytes). Python 3.12.10 and `tensorflowjs` 3.18.0 with TensorFlow 2.21.0
  installed, but importing the converter failed before conversion because Windows Application
  Control blocked TensorFlow's `_pywrap_record_io` native DLL. No model bytes were emitted or
  added to the repository. Continue in an approved WSL/Linux or CI environment; M3-7 remains the
  fallback for a known-good TFJS graph.

## 2026-09-21 — M3-6 follow-up

- **D28: M3-6 produced a TFJS graph, but remains PARTIAL pending inference proof.** The graph and
  three weight shards are present in `public/pose/movenet-singlepose-lite/` and mirrored under
  `assets/pose/movenet-singlepose-lite/`. TypeScript, ESLint, Jest (76 tests), and the pose-path
  self-test pass. The browser harness could not run because Playwright/Chromium is not installed;
  `estimatePoses` and op coverage therefore remain unverified. The earlier Windows TensorFlow DLL
  import block is retained below as historical context. M3-7 remains the fallback for a known-good
  graph if inference fails in an approved browser-enabled environment.

## 2026-09-22 — M4 QA sprint lands (M4-2 / M4-3 / M4-4)

M4-1 was already committed (76/76). M4-2, M4-3, M4-4 finished this sprint; full suite
now **129/129 across 15 suites**, with `tsc`, `eslint --max-warnings 0`, `e2e:web:check`,
and the skippable `e2e:web` all green.

- **D28.1 — orchestrator reconciliation: number the QA decisions D29–D31, contiguous after
  the committed D28.** The three QA agents ran in parallel and independently picked numbers
  that collided / skipped: M4-2 wrote `D27.x` (collided with M3-6's uncommitted `D27`) and
  M4-3/M4-4 wrote `D30.x`/`D32.x`. Reconciled to a single contiguous block — **M4-2 → D29.x,
  M4-3 → D30.x, M4-4 → D31.x** — and the stale `D27.x`/`D32.x` cross-refs in the issue files
  *and* the new source/test comments were renumbered to match. M4-3's agent timed out before
  returning its log block; D30.x here is reconstructed from its on-disk work (`tests/pose/`
  + `M4-3.md` status), which was complete (tests + AC + status verified green). The unrelated
  `Research/bookmarks.md` edits a QA agent made are out of scope and were left uncommitted.

- **D29.1 — onboarding camera-feedback is one source of truth, not two.** `app/onboarding.tsx`
  carried an *inline* copy of `onboardingCameraState`/`OnboardingCameraState` that could drift
  from `src/onboarding/cameraState.ts` (created mid-M4-2). Deleted the inline copy; the screen
  imports the pure branch and keeps `PermissionResponse` at its call site, while
  `cameraState.ts` keeps a structural `CameraPermissionStatus` to stay node/jest-importable.

- **D29.2 — extract the *decision*, leave a thin view — no device or rendering harness.** Per
  repo policy (no `@testing-library/react-native`, no simulator), each screen's decision was
  pulled into a node-safe `src/` module the screen imports and the test drives: entry redirect
  → `src/onboarding/entryRedirect.ts` (`'loading'|'/onboarding'|'/wardrobe'`); capture draft/nav
  → `src/capture/draft.ts` (`buildDraftFromCapture` + `captureNextStep`); wardrobe empty-state →
   `src/wardrobe/emptyState.ts` (`emptyStateVariant` + `hasActiveCriteria`); studio save/share
  notice → `src/composer/notice.ts`. Tests assert the pure logic with no router/store/UI — the
   `tests/catalog/ingest.test.ts` fake style.

- **D29.3 — `captureNextStep` is a typed discriminated union, not a loose flag.** The screen's
   `router.replace` needs a typed `Href`; the helper returns
   `{ navigate:true, route:'/wardrobe' } | { navigate:false, route:null }` so a null draft
   (cancel/denial/error) resets busy and never navigates. The "on error, don't navigate" safety
  property is the null-draft case; `busy` itself stays a UI side-effect in the view.

- **D29.4 — empty-state is a pure selector over the *snapshot*.** The wardrobe screen already
  derives `visible = applyFilters(...)` (covered by `tests/wardrobe/filter.test.ts`); M4-2 adds
  the screen-owned selection `emptyStateVariant` (`none`|`filtered`|`has-items`, snapshot-empty
  takes priority) + `hasActiveCriteria`, reusing not duplicating the filter test.

- **D29.5 — studio sliders + export already covered; M4-2 adds the *notice* gap.** The critical
  controls (`clampTransform`, `autoTransformFor` incl. empty-keypoint identity fallback,
   `serialize`/`deserialize`, `compose` geometry) are regression-tested by
   `tests/composer/transform.test.ts` + `tests/composer/export.test.ts` (cited, not duplicated).
   `src/composer/notice.ts` covers the one untested branch: the save/share error-rendering
   surface. Native `expo-sharing` / browser canvas export are not runtime-exercised (same
  in-sandbox ceiling as D20.5 / D21.6; M3-5/M3-9 is the path to a real e2e share screenshot).

- **D30.1 — exercise the *real* loader/providers, mock only the `@tensorflow*` boundary.** The
  pose flow's logic is real code worth covering; only the heavy model boundary is unrunnable in a
  node/jsdom-less env. The suite mocks `tfjs-backend-webgl`, `tfjs-core`, and
  `@tensorflow-models/pose-detection` and drives the actual `loadPoseDetector` /
   `createPoseProvider` / `safeEstimate` — no model bytes, WebGL, or network.
- **D30.2 — assert call *counts*, not reference identity (single-flight).** `loadPoseDetector` is
  `async` and wraps the cached promise in a fresh `Promise` per call, so single-flight is asserted
   via `createDetector` called exactly once across N concurrent callers, and `resetPoseDetector`
  re-opening init (called twice).
- **D30.3 — model-absence / invalid-URL guard = "thread the bundled URL, don't fetch".** The
   loader test pins `createDetector` receives `modelUrl: MOVENET_MODEL_URL` +
  `modelType: 'lite'`, so a wiring regression is caught; a missing/undecodable model surfaces as
   `PoseUnavailable` (the fallback signal).
- **D30.4 — the manual fallback is an end-to-end property.** AC1+AC2 covered by the full chain:
  throwing provider → `safeEstimate` `[]` → `autoTransformFor([])` → `IDENTITY_TRANSFORM`,
   proving estimation failure lands on the manual-overlay path (the native shipping path, D21.5),
  not just that `safeEstimate` returns `[]`.
- **D30.5 — per-line eslint disables are scoped, not blanket.** `import/no-duplicates` (Expo
  resolver collapses `providers` + `providers.web`) and `import/first` (the loader's
  `jest.mock`-before-`import`) are false positives, disabled per-line with rationale so
   `--max-warnings 0` stays green without weakening other rules.

- **D31.1 — skippable browser smoke harness, mirroring M3-5's `e2e:pose`.** `scripts/
  web-smoke.mjs` (`e2e:web`) does an optional dynamic `import('@playwright/test')` and skips
   (exit 0 + demo note + artifact) when Playwright/Chromium is absent — the same in-sandbox
  ceiling as D22.3. `scripts/web-smoke-path.mjs` (`e2e:web:check`, `--selftest`) holds the pure
  skip-decision + report builders so CI can gate without a browser. `@playwright/test` is **not**
   added (ADR-004); `import/no-unresolved` stays off for `scripts/**/*.mjs` (D22.2).
- **D31.2 — no-fatal-error vs expected-warn is a classification, not a blanket ban.** The happy
  path asserts **zero fatal** `pageerror`/`console.error`, but the pose-fallback `console.warn`
   (`safeEstimate`) is **expected** on the model-absent manual path. `classifyConsole` sorts
   entries into `fatal`/`expected`/`info`; a manual run passes only when `expectedWarns>0` —
    *asserting the fallback fired*, not that the console is silent.
- **D31.3 — the manual-fallback path is the in-sandbox default, asserted cleanly (AC3).** With the
  MoveNet model absent, web `createPoseProvider('movenet')` → `safeEstimate` `[]` →
  `autoTransformFor([])` → identity, and the studio renders the M2-4 banner; the harness asserts
   that banner when `decidePath('manual')`, so a model-less run still completes with a PNG + report.
- **D31.4 — in-sandbox browser ceiling: BUILT-with-waived-browser-pass, not DONE.** No Chromium/
  Playwright and no model bytes in the sandbox (D20.5 / D21.6 / D22.3), so the browser pass is
   written for a capable machine and *waived* here: `e2e:web` exits 0 with a SKIP note +
    `docs/screenshots/web-last-run.{md,json}`, and `e2e:web:check` proves the skip-decision +
   classification without a browser. No CI workflow was wired (left to the orchestrator; the
   harness is CI-friendly via exit codes + the JSON artifact).

## 2026-09-22 — backlog grilling decisions

- **D32: M3-3 is split by ownership.** M3-3 owns branding/release configuration, M3-15 owns the
  portfolio screenshot kit, and M6-1 owns the i18n foundation; no issue may silently absorb the
  others' work.
- **D33: M3-6 and M3-7 compete for one MoveNet graph.** The first independently verified,
  network-free graph wins; the other issue is closed as superseded and its evidence is retained.
- **D34: host-specific setup is honest.** M3-9, M3-11, and M3-13 are future Mac-host briefs;
  Windows execution records PARTIAL/NO-GO rather than claiming Mac success. M1-1 requires camera
  permission, capture, import, persistence, draft creation, and screenshot/video evidence on each
  target.
- **D35: Playwright is a repository devDependency and required in CI.** The model-absent manual
  fallback remains valid, but missing Playwright is not a permitted CI skip after setup lands.
- **D36: CI ownership is separated.** M5-1 owns workflow/install/typecheck/lint/security; M5-2
  owns Jest, coverage, artifacts, diagnostics, and required-check guidance; M5-3 is an optional
  private-runner path and never a prerequisite for hosted CI.
- **D37: M6 supports nine locales.** The set is `en`, `hu`, `de`, `es`, `it`, `fr`, `vi`, `zh-CN`,
  and `zh-TW`. Translation agents may complete work when automated gates pass; native review is
  not a separate blocking criterion. Material choices still go in this log.
- **D38: M3-4 stays parked.** Account/sync implementation is not authorized; the next allowed
  step is a separately scoped privacy/backend architecture spike.

## 2026-09-22 — welcome and navigation work items

- **D39: welcome and navigation are separate autonomous slices.** M3-16 owns first-run product
  orientation, persistence, and welcome copy; M3-17 owns route ownership, return paths, and
  navigation behavior. Both use M3-14 as the journey source of truth and log material decisions
  here rather than waiting for approval.

## 2026-09-22 — M6-1 / M6-3 i18n foundation and Hungarian catalog

- **D39.1 — M6 keeps the zero-dependency catalog.** The existing pure TypeScript i18n core was
  extended rather than replaced: `LOCALES` is the typed nine-locale selection order, English is
  canonical, and `catalogCoverage()` reports missing and unexpected keys for each locale.
- **D39.2 — Locale resolution accepts BCP-47 variants.** Exact supported tags such as `zh-CN`
  and `zh-TW` are preserved; regional variants such as `es-MX` fall back to their supported base
  locale, while unknown languages fall back to English. Switching remains React state plus the
  existing persisted setting, with no reload.
- **D39.3 — M6-3 is partial by design.** Hungarian covers every key in the current canonical
  catalog and has automated completeness/nonblank checks. The work item remains open until the
  English catalog covers all user-facing surfaces and the Hungarian core journey is reviewed.
## 2026-09-22 - M5-3 private runner path

- **D40: use an ephemeral, non-root Docker runner.** M5-3 adds a pinned Ubuntu
  24.04 image with GitHub Actions runner `2.328.0`, explicit labels, a
  read-only root filesystem, dropped capabilities, `no-new-privileges`, no
  Docker socket, and a named work volume. The runner token is runtime-only;
  the container configures one `--ephemeral` runner and removes its
  registration on exit.
- **D40.1: keep hosted CI independent.** The labeled smoke workflow is
  `workflow_dispatch`-only and targets `virtualwardrobe-private`; M5-1/M5-2
  remain the default GitHub-hosted path.
- **D40.2: PARTIAL on this Windows host.** The offline Compose preflight,
  PowerShell syntax check, shell syntax check, Compose rendering, and
  whitespace validation pass. Docker image build and the disposable labeled
  job remain unverified because the Docker Desktop Linux engine is not running;
  no GitHub runner was registered and no token was stored.

---

## 2026-09-22 - M5-1 and M5-2 hosted CI

- **D41: split CI ownership by job.** `.github/workflows/ci.yml` keeps M5-1
  responsible for checkout, Node 22 setup, `npm ci`, typecheck, lint, npm
  audit at the `high` threshold, CodeQL, and pull-request dependency review.
  M5-2 owns an independent Jest job so test diagnostics are still produced
  when the quality job fails.
- **D41.1: use native Jest outputs instead of a new reporter dependency.** The
  test job runs `npm test -- --coverage --runInBand --json`, writes
  `artifacts/jest-results.json`, and uploads it with `coverage/`. A short
  summary is appended to the Actions run summary and artifact upload runs on
  failure.
- **D41.2: security-setting limits are documented, not bypassed.** Secret
  scanning and push protection require repository administration and are
  documented in `docs/ci.md`; the workflow does not pretend it can enable or
  verify those settings.

---

## 2026-09-22 — M3-7 known-good MoveNet graph lands (D42)

- **D42: M3-7 is DONE; the known-good graph supersedes M3-6's converter output.** Sourced the
  canonical TFJS MoveNet-singlepose-lite graph from `vladmandic/human-models`
  (`models/movenet-lightning.json` + `movenet-lightning.bin`, `main`), whose `generatedBy` is the
  canonical tfhub origin `tfhub.dev/google/movenet/singlepose/lightning/4` — i.e. a *vendored
  canonical* graph, not a local ONNX→TFJS synthesis (that distinction is the whole point of M3-7 vs
  M3-6). It was placed into `assets/pose/movenet-singlepose-lite/` (replacing M3-6's 3 converter
  shards + unverified `model.json`) and mirrored to `public/pose/` (gitignored per ADR-004). Provenance:
   `model.json` sha256 `df8cbde44d00f533ccc4916a7c6ebc17316532fb3fadad114ec667fef22872e9`
   (161,813 B), `movenet-lightning.bin` sha256 `bf97bc10d9c8a11200b0190ed64ce039b6252f1aff7cb552aca99b3d191c2f34`
   (4,650,216 B).
- **D42.1 — real network-free inference proved, closing M3-6's open inference AC.** New harness
  `scripts/pose-m37-verify.mjs` (Node 22, CPU backend, `fetch` intercepted so a runtime network is
  impossible) asserts: pointer `→ /pose/movenet-singlepose-lite/model.json`; `generatedBy` canonical;
  `tf.loadGraphModel` succeeds network-free; input `[1,192,192,3]` int32 and runtime output
  `[1,1,17,3]` float32 (exactly the `@tensorflow-models/pose-detection` MoveNet contract); and a
  forward pass on the bundled `assets/sample/body.png` yields 17 finite COCO keypoints. One-run demo
  note at `docs/screenshots/last-run.md`.
- **D42.2 — why not the browser e2e.** `@playwright/test`/Chromium is not installed on this host
  (D20.5 / D31.4), so M3-7's "minimal TFJS load + `estimatePoses`" path is the allowed substitute;
  the Node forward pass exercises the same `execute → [1,1,17,3] → 17 keypoints` contract the detector
  uses, so API-compatibility is proven even without a browser.
- **D42.3 — M3-6 is superseded and closed.** Per the competition rule, the first independently
  verified, network-free graph wins the shared `public/pose/` slot. M3-7 lands that graph *and* the
  inference proof M3-6 lacked; M3-6 is closed as superseded (its unverified converter output is
  removed from `assets/pose/`). No two production graphs are maintained.
- **D42.4 — a third-party vendored graph is flagged for human trust review.** The bytes come from
   `vladmandic/human-models`; source URL + sha256 are recorded (D42) but the trust attestation is out
  of scope (M3-7 out-of-scope). `public/pose/` stays gitignored (ADR-004); `assets/pose/` holds the
  committed canonical copy so a fresh clone is reproducible via the recorded hashes.
- **D42.5 — Board Status "Done" move is blocked by token scope; recorded on the workitem instead.**
  The user asked to close M3-7 and move it to Done on the project board. Issue #20 was closed with
   reason `completed` and issue #19 (M3-6) closed as superseded, and the full run/decision record was
   posted as a comment on #20 — all within the `repo` scope the token has. The project **Board
   Status** field, however, is mutated only via `gh project item-edit`, which requires
   `read:project`/`write:project` scopes the GitHub token lacks, and the classic REST `projection`
   endpoint 404s (ProjectV2-only). So the card could not be flipped to `Done` non-interactively. This
   is a precise record of what a token with project scope must do: run
   `gh project item-edit` to set item #20's Board Status to `Done` (and #19 to its terminal column).
   No half-broken board state was left.

## M6 Language & i18n (translation catalog expansion)

- **D43.1 — canonical catalog split into per-locale files.** The monolithic
  `CATALOG` in `src/i18n/strings.ts` was refactored so English lives in
  `src/i18n/locales/en.ts` (source of truth) and each other locale in its own
  `src/i18n/locales/<locale>.ts`. Rationale: the M6-3..M6-10 translation work
  items are independent and were executed in parallel; one file per locale means
  translators never collide on the same file. `strings.ts` now assembles the
  files into `CATALOG` and keeps the pure helpers. Zero new dependencies.
- **D43.2 — minimal `{token}` interpolation added.** Expanding the English
  catalog (M6-2) introduced dynamic strings (`Look #{id}`, `{visible} of {total}`,
  `Share failed: {error}`, `Reopened look #{id}`, `Look #{id} · {date}`).
  `translate(locale, key, params?)` now substitutes `{token}` placeholders;
  unknown tokens are left in place so a missing param is visible in QA. A new
  `placeholderMismatches(locale)` gate fails the build if a translation drops or
  renames a token. This closes the previously-deferred M6-1 interpolation ACs.
- **D43.3 — English canonical catalog expanded to all screens (M6-2).** Every
  user-visible inline string across index, onboarding, tabs, wardrobe, catalog,
  capture, item, studio, and looks was moved into `en.ts` and the screens rewired
  to `t()`. Bounded enums (garment `category.*`, `color.*`) are translated too,
  including swatch `accessibilityLabel`s. Deferred, documented follow-up: the
  pure `src/composer/notice.ts` export/share notice copy stays English-sourced —
  it is consumed outside the React tree and asserted verbatim by the M4-2 notice
  tests, so translating it there would need a larger refactor of the notice
  contract. Tracked as a known limitation, not a regression.
- **D43.4 — translator workflow documented.** `Plans/translation-workflow.md`
  describes the file layout, the key/placeholder rules, terminology, how to add a
  new locale, and the verification commands. Linked from the product backlog.
- **D43.5 — coverage/placeholder gates run across all nine locales.**
   `tests/i18n/strings.test.ts` iterates every non-English locale for full
  non-blank coverage and token preservation, instead of spot-checking one locale.

## M3-16 — first-run welcome orientation

- **D44.1 — a separate `has_seen_welcome` flag, not a reuse of `has_onboarded`.**
  The welcome is gated on its own persisted setting (`has_seen_welcome`, bootstrapped
   in `db.ts` alongside `has_onboarded`) so a user who bypasses M0-4 onboarding still
  sees the orientation at most once, and a bypass of the welcome cannot reopen onboarding.
  A shared `useBoolSetting(key, onError)` helper backs both `useOnboarding` and the new
   `useSeenWelcome`, so the two read one shared loader rather than duplicating the async
   init pattern.
- **D44.2 — the welcome is a flat modal-less stack screen, reached before onboarding.**
  `app/welcome.tsx` is registered in `app/_layout.tsx` between `onboarding` and `(tabs)`.
  The entry routing decision moved from `entryRedirect(onboarded)` to
   `welcomeGate(onboarded, seenWelcome)`, a pure function (mirrors `entryRedirect.ts` /
   D29.2) so the four branches — `loading` / `/welcome` / `/onboarding` / `/wardrobe` —
   assert without a router. The welcome shows only when **both** flags are false; the
   `!onboarded` guard means a settled user is never re-shown it. `welcomeGate` supersedes
   `entryRedirect` (the latter stays for the M4-2 entry-branch assertions; no caller
   imports it except its test).
- **D44.3 — Continue and Skip collapse to one continuation.** The welcome is a single
   screen, so both actions persist `has_seen_welcome = '1'` and replace into the same next
   step — `/onboarding` for a not-yet-onboarded user, else `/wardrobe` (the M0-4 flow,
    then the main app). `continueWelcomeTransition` is the pure event the test asserts;
   the screen differs only by button emphasis. This keeps the first-run deterministic and
   avoids inventing a multi-step flow.
- **D44.4 — honest manual-fallback copy, no native-pose promise; all copy in the i18n
   catalog.** The four-step model and a fallback note are the whole message; the copy
   concedes automatic placement "may be unavailable on some devices" and names the manual
   move/scale/rotate path, never promising native pose (M3-1 stays NO-GO). Every visible
   string (`welcome.*`, 14 keys) lives in `en.ts` and all eight non-English locales — no
   new locale is added. `tests/onboarding/welcomeGate.test.ts` gates: every route branch,
   the continue/skip transition, the canonical flag key/value, non-blank coverage of all
   `welcome.*` keys in every locale, and a forbidden-phrase guard (`native`/`ML`/
    `automatic pose`/`pose detection`) over the fallback string. `setSeenWelcome` is
   covered by `tests/store/repo.test.ts`. 165 tests / 16 suites pass; typecheck and lint
   are clean.

- **D45.1 — M7 UX Refinement milestone opened for grooming.** Created GitHub milestone
   [#8 "M7 UX Refinement"](https://github.com/beckandwhite/VirtualWardrobe/milestone/8) and the
   `M7` label, and dropped in six issues (#53–#58) as a grooming batch — not yet scoped for build;
   a grill/stress-test pass is planned before acceptance criteria are locked. Items: M7-1 welcome
   `Continue` → Me tab (#53), M7-2 fold catalog into the Wardrobe tab and drop the catalog tab (#54),
   M7-3 studio defaults to body photo #1 and signals when >1 exists (#55), M7-4 center the garment
   overlay on load (#56), M7-5 remove the studio recent-looks strip and hide the skeleton toggle +
   reset until auto-fit is trustworthy (#57), M7-6 improve the auto-fit/auto-drape experience (#58).
   Two durable relationships to resolve in grooming: (a) M7-1 + M7-3 both assume multiple body
   photos, but storage is a single `person_photo_uri` today (`src/store/onboarding.ts`) — decide
   whether multi-photo body storage is a separate foundational item; (b) M7-5 hides the skeleton/
   reset controls that M7-6 later reintroduces. Full acceptance criteria and open questions live in
   each issue body (GitHub is the work-item source of truth per AGENTS.md). Project-board cards were
   not added — token lacks project scope (cf. D42.5).

- **D45.2 — M7 body photo stays single.** Confirmed the body photo remains a single
   `person_photo_uri` setting; no multi-photo model. M7-3 (#55) narrowed to "load the saved body
   photo by default" (dropped the ">1 photo" switcher and the multi-photo storage question); M7-1
   (#53) dropped its multi-photo dependency note. The D45.1 shared-dependency between M7-1 and M7-3
   is closed.

- **D46.1 — Me tab is the sole body-capture surface; the M0-4 `/onboarding` camera flow is
   retired.** M7-1 (#53) now drops the welcome **Skip** button (reversing D44.3's Continue/Skip
   collapse — welcome has a single Continue) and routes first-run users to the **Me** tab
   **only when `person_photo_uri` is unset** (else Wardrobe), keeping the route a pure function of
   photo-presence. The two-surface model (M0-4 `/onboarding` camera + Me tab) collapses to one:
   `/onboarding` is removed from navigation and `has_onboarded` retired if unreferenced. Me is where
   `person_photo_uri` is written (`app/(tabs)/me.tsx:39`), so it is the natural single capture point.

- **D46.2 — M7-6 auto-fit split into a spike (#58) + implementation (M7-7, #59).** The exploratory
   auto-fit work is timeboxed as a spike that catalogues failures by garment type, settles
   web(MoveNet)-vs-native scope (M3-1 native pose stays NO-GO), and locks a measurable quality bar +
   committed test fixtures. The spike's output gates M7-7, which does the per-type anchor/scaling
   mapping and reintroduces the Skeleton/Reset controls hidden by the Studio UX pass. Rationale:
   don't commit to an implementation shape before the failure modes and the "good enough" bar are
   measured.

- **D46.3 — M7 items reshaped for small-model (~27B) autonomous agents: one-file-per-agent.**
   Acting on the 2026-09-26 backlog note. (a) The three studio items (former M7-3/M7-4/M7-5, all
   editing the ~743-line `app/(tabs)/studio.tsx`) are **merged** into one **M7-5 "Studio UX pass"**
   (#57) with ordered parts A cleanup → B center-on-load → C body-photo verification; #55 and #56 are
   closed as merged. This lets one agent load the file once and removes the self-conflict risk of
   three agents editing it serially. (b) **M7-2 is split** into **M7-2a** (#54, extract a shared
   `src/catalog/CatalogSection.tsx`) and **M7-2b** (#60, restructure Wardrobe into two sections + drop
   the catalog tab/route), so neither exceeds the small-model context budget. Also fixed a real bug
   found during grooming: `garmentStyle` translates a full-stage-sized layer by `sx*w`/`sy*h`, so the
   `0.5 = center` convention lands garments in the bottom-right quadrant; M7-5 Part B reconciles the
   convention globally (`(sx-0.5)*w`) and verifies the auto-placed path doesn't regress.

## 2026-09-27 — M7-6 auto-fit spike: quality bar + fixtures (gates M7-7)

- **D47.1 — auto-fit is WEB-ONLY; M7-7 targets the MoveNet path, native is unchanged.** MoveNet
  only runs in `providers.web.ts`; native (`providers.native.ts` → `ManualPoseProvider`) returns
  `[]`, so `autoTransformFor([])` → `IDENTITY_TRANSFORM` + the M2-4 manual banner (D21.5). M3-1
  on-device pose stays NO-GO (D21.7). Therefore the M7-7 placement improvements only affect the web
  auto-place path; native keeps the centered identity start and the manual controls. The fixtures are
  keypoint inputs (what MoveNet emits), so they exercise the platform-agnostic pure functions
  (`computeBoxForKeypoints`/`autoTransformFor`) directly, independent of platform wiring.

- **D47.2 — locked, measurable quality bar (tolerance per dimension).** Placement is scored against
  an aspect-aware expected box (center + separate width/height) per fixture. A placement "meets the
  bar" when every dimension is within tolerance: horizontal center |Δcx| ≤ 0.03, vertical center
  |Δcy| ≤ 0.04 (absolute frame fractions); width |Δw|/w_exp ≤ 0.20 and height |Δh|/h_exp ≤ 0.20
  (relative to the garment's own size); rotation |Δ°| ≤ 5. Numbers + the pure `failingDimensions`
  scorer live in `tests/fixtures/autofit/fixtures.ts` (`AUTOFIT_TOLERANCE`).

- **D47.3 — committed fixtures + fixture-consuming scaffold.** `tests/fixtures/autofit/fixtures.ts`
  is the typed, jest-runnable source of truth: 8 cases (5 straight-on garment types top/bottom/dress/
  outerwear/shoes, plus a horizontally-shifted top, an ~11° leaning top for rotation, and an
  ankle-less shoes degradation case). `tests/studio/autofit.fixtures.test.ts` runs them: a LIVE suite
  (green) locks the measured current gap and proves the two properties the current model already meets
  (horizontal alignment on the strong axis; graceful null degradation), and a `describe.skip('M7-7
  quality bar')` suite that M7-7 unskips as its red→green target. Full suite stays green (18 suites,
  191 passed / 7 skipped); `tsc --noEmit` + `eslint --max-warnings 0` clean.

- **D47.4 — measured failures, catalogued by dimension × garment type (against #57's corrected
  `0.5=center` baseline).** Systemic root cause: `boxToTransform` collapses the box to one square
  `scale = max(width, height)`, so any non-square garment is over-scaled on its narrow axis (worst for
  bottoms and dresses — trousers render ~2× too wide). By type: **top** — center anchored at the
  shoulder line (floats above shoulders) and height collapses to 0 (bottom==top); **bottom** — height
  derived from hip width ×1.8 not hip→ankle span, so legs stop mid-thigh and render too wide; **dress**
  — ends at hips, too short/high; **outerwear** — too narrow for an open jacket; **shoes** — box from
  ankle spread ×0.8, far too small. By dimension: **horizontal** is the strong axis (tracks the
  shoulder/hip/ankle midpoint, within tolerance under translation); **vertical** fails on most
  torso/leg garments; **scale (width/height)** fails on every type because of the square collapse and
  wrong length anchors; **rotation** is always 0, so any lean is uncorrected.

- **D47.5 — recommended M7-7 approach: place against the box, per-type anchors + aspect-aware scale.**
  (1) Add a per-garment-type anchor spec (torso midpoint for tops, hip→ankle span for bottoms,
  shoulder→thigh for dresses, feet for shoes) so vertical centers and lengths are correct. (2) Replace
  the single-square `scale` with aspect-aware sizing — carry separate width/height (or scaleX/scaleY)
  through the Transform + `compose.ts`/`garmentStyle`, keeping the `0.5=center` convention #57 landed.
  (3) Derive rotation from the shoulder-line (and hip-line) angle, clamped to ±45°. (4) Keep the
  null→identity degradation. Reintroduce the Skeleton/Reset controls hidden by M7-5 once placement is
  trustworthy. This is a self-conflicting change to `boxToTransform`/the Transform shape, so M7-7
  should touch `src/composer/autoBox.ts` + `transform.ts` + `compose.ts` + `studio.tsx` together.

- **D48.1 — M7-7 aspect-awareness lives in the box geometry, not the `Transform` shape.** Implementing
  M7-6's recommendation (D47.5), we did **not** add `scaleX`/`scaleY` to `Transform`. Instead
  `computeBoxForKeypoints` (`src/composer/autoBox.ts`) now returns independent width/height per garment
  type and the quality bar scores that aspect-aware `Box` directly. Rendering keeps a single
  `scale = max(width, height)` and contain-fits the garment image into the square layer, so the source
  image supplies its own aspect ratio inside the box. **Why:** this satisfies the aspect-aware bar at
  the geometry layer while leaving `compose.ts` and the `0.5=center` export contract (D46 / #57)
  untouched, so `tests/composer/export.test.ts` stays green with no export-pipeline risk.

- **D48.2 — per-type anchors + body-line rotation carried through `boxToTransform`.**
  `computeBoxForKeypoints` places per-type vertical anchors (top shoulders→hips/mid-torso; bottom
  hips→ankles; dress shoulders→knees; outerwear shoulders→below-hips; shoes at/below the ankle line)
  and derives rotation from the shoulder line (tops/dress/outerwear), hip line (bottoms), or ankle line
  (shoes), clamped ±45°; `boxToTransform` now carries that rotation through instead of hardcoding 0.
  The top-placement characterization test (`tests/autoBox.test.ts`) was updated (top center moved from
  the shoulder line y≈0.30 to mid-torso y≈0.425) to match the corrected anchor. All 7 non-degenerate
  M7-6 fixtures now meet the bar (`failingDimensions === []`); no-ankle shoes still degrade to
  null→identity; auto-fit stays web-only. Skeleton toggle + Reset controls reintroduced in the studio.

## 2026-09-27 — M3 Native+Polish batch (docs, nav, pose infra, CI, branding)

- **D49.1 — M3-3 (#16) branding config verified, no change needed.** `app.json` already carries a
  custom top-level `icon`, a branded `splash` (image + `#E6F4FE` bg, `resizeMode: contain`), and a full
  `android.adaptiveIcon` set (foreground/background/monochrome); all referenced assets exist under
  `assets/` at correct dimensions with no default-Expo placeholders. Splash kept as a config-only
  `app.json` field rather than adopting the `expo-splash-screen` plugin, honoring the zero-extra-dep
  philosophy (D23.1) — Expo SDK 57 resolves it without warning. Device-build verification remains the
  only open AC (out of scope in-sandbox). No files changed.

- **D49.2 — M3-8/M3-10/M3-12 (#26/#21/#23) test-environment docs.** Added `docs/dev-setup.md` §8
  (Playwright web-test env), §9 (Android test env), §10 (iOS test env), each with toolchain / launch
  (Expo Go baseline + EAS preview referencing M3-1) / perf / test-surface / gotchas, cross-linked from
  §7.1/§7.2. All state the **manual** native pose path (`src/pose/providers.ts`, the `.native`
  resolution slot — the repo has no `providers.native.ts`) and put MoveNet/MediaPipe re-scope explicitly
  out (M3-1 NO-GO). Docs-only; gates green.

- **D49.3 — M3-18 (#49) pose infra reconciled to committed-bytes reality.** After M3-7 (D42) vendored
   the MoveNet graph into `assets/pose/movenet-singlepose-lite/`: (1) `scripts/fetch-movenet.mjs` is now a
   pure local copy (`fs.cpSync(assets/pose → public/pose)`), dropping the dead tfhub.dev curl loop,
   `MOVENET_URL` fallback, and `--emit-url-only` codegen; (2) `src/pose/modelUrl.ts` is a plain committed
   static constant (no "GENERATED" fiction, value unchanged); (3) added `npm run verify:pose`
   (`scripts/pose-m37-verify.mjs`), loads the graph network-free and asserts 17 COCO keypoints (exit 0);
    (4) `docs/dev-setup.md` §2 rewritten to the resolved state. Residual (deferred): §7 still carries a
    stale tfhub.dev / M3-6-M3-7-in-progress reference — left to avoid colliding with the §8–§10 edits
   (resolved in D51.1, #62).

- **D49.4 — M3-19 (#50) native-bundle exclusion mechanically proven + CI gate (closes M2-1 AC4).**
  `expo export --platform ios` succeeds (pure Metro; D10 web-wasm issue does not affect iOS). Grepping
  the default Hermes `.hbc` is a **false-safe** (packed/minified strings, numeric module IDs), so the
  proof + CI gate use `--source-maps external`: the `.map` `sources` array lists real module paths.
  Native iOS graph (1663 modules) contains `src/pose/providers.ts` but NOT `providers.web.ts`,
  `MoveNetPoseProvider.ts`, `poseLoader.ts`, `modelUrl.ts`, or any `@tensorflow*`/`tfjs` — mechanically
  confirming the D20.1 platform split. Added CI step "Native bundle exclusion (M2-1 AC4)" to the
  `quality` job in `.github/workflows/ci.yml` (fails the build on any `@tensorflow` match).

- **D49.5 — M3-17 (#47) navigation & return paths.** Extracted navigation decisions into pure,
  unit-tested `src/navigation/*` modules (mirrors welcomeGate): `parseItemId` (canonical single-int id,
  junk → null → store never hit), `studioHref`/`itemHref` builders, `exitTo(canGoBack, fallback)`
  (modals `router.back()` when history exists else `replace('/wardrobe')` — no cold-start dead-end),
  `shouldPush`/`useGuardedPush` (700ms same-target double-push debounce) + a CatalogSection in-flight
  latch, and a single-owner `TABS` descriptor with per-tab accessibility labels. **D-4 resolved:** modal
  exits use back-or-replace-fallback; studio deep-link relies on the persistent tab bar + reconstructable
  state (no custom back control). **D-8 resolved:** welcome stays a permanent tab (five icons), encoded
  with a regression test. Deep links deliberately not gated on onboarding (passive nudge per D-1); id
  validity is the only enforced state check. +21 nav tests (219 total). Note: M3-14 (#34) storyboard was
  the page-map input but is **deferred** at the user's request — not committed with this batch.

- **D50.1 — M3-9 (#27) Playwright web-test env installed + first real run (macOS/arm64, Node 26.10).**
  Installed `@playwright/test@1.63.0` as a **devDependency** (ADR-004 runtime stance intact) + Chrome for
  Testing 153.0.8010.12 (chromium v1243, incl. the headless-shell build required for a headless
  `chromium.launch()`). `npm run e2e:pose` ran end-to-end and captured a real Studio PNG via the
  **manual** path (model bytes present but `MOVENET_MODEL_URL` unset; auto path needs that env var).
  **Two harness bugs found + fixed** in `scripts/pose-smoke.mjs` on this first real execution: (1) the
  Playwright presence check imported the package *directory* as a `file://` URL
  (`ERR_UNSUPPORTED_DIR_IMPORT`) so the browser pass always skipped even when installed — fixed to a
  bare-specifier `import('@playwright/test')`; (2) `execSync('expo start --web')` blocked forever —
  replaced with non-blocking `spawn` + `waitForServer` poll + `finally` teardown. `npx playwright install
  chromium` timed out on the Playwright CDN (30s socket timeout, no proxy); worked around by curling the
  build from the Chrome-for-Testing public GCS bucket into the ms-playwright cache. Gate green
  (tsc 0 / eslint 0 / 219 tests). `docs/dev-setup.md` §8 corrected (the "harness needs no rewrite" claim
  was false).

- **D50.2 — M3-15 (#44) portfolio screenshot kit.** Added `scripts/screenshot-kit.mjs`
  (`npm run screenshots`) reusing the pose-smoke launch/teardown pattern (spawn expo web + waitForServer
  poll + Playwright Chromium + try/finally). Fixed viewport 390x844, `deviceScaleFactor 1`; deterministic
  via per-route anchor-text waits. Captures the four journey routes /welcome, /wardrobe, /studio, /looks →
  `docs/screenshots/kit-*.png`, documented in `docs/screenshots/README.md` (wardrobe→saved-look journey,
  per-image command/viewport/state). Studio captured on the manual-fallback path (web doesn't bundle the
  pose model; ADR-004). The Expo **web** run does not complete `expo-sqlite` store init, so
  wardrobe/catalog/looks render empty states — recorded as the honest web state. Native/device evidence
  PARTIAL: iOS Simulator blocked (no runtime, see D50.3 once resolved), Android not set up.

- **D50.3 — M3-13 (#24) iOS test env stood up end-to-end.** Real macOS (Darwin 27), Xcode 27.0 + iOS
  27.0 Simulator runtime (found already installed — no `-downloadPlatform` needed). Booted iPhone 17
  (UDID A6D32BA7-…) **headless via `simctl`** — this Xcode is a headless CoreSimulator install with no
  GUI `Simulator.app`, so `open -a Simulator` is unavailable and `idb` is absent (navigated via
  expo-router deep links rather than taps). App launched under Expo Go via `CI=1 npx expo start --ios`
  (bundle 1819 modules); Welcome→Wardrobe→Studio smoke confirmed the **manual** native pose path
  ("Auto-drape unavailable — adjusting manually", ManualPoseProvider via the generic `src/pose/providers.ts`
  fallback — no `providers.native.ts` file — NOT MoveNet; consistent with M3-1 on-device-ML NO-GO).
   Evidence: `docs/screenshots/ios-smoke-20260927T073429Z.png`. Gate green (tsc 0 / eslint 0 / 219 tests).
    `dev-setup.md` §10 device/OS example refreshed (iPhone 17 / iOS 27) + headless-CoreSimulator caveat
   added. **Follow-up flagged (non-blocking):** cold-install `SQLiteErrorException: no such table:
   store_items` on first launch that self-recovers — worth a look at store-migration ordering.

- **D51.1 — M3-18 residual closed: `docs/dev-setup.md` §7 reconciled (#62).** Rewrote §7's third
   bullet to the committed-bytes reality: the canonical known-good TFJS graph is **committed** under
   `assets/pose/movenet-singlepose-lite/` (**M3-7** DONE, **M3-6** superseded), `npm run fetch:pose`
   is a pure local `assets/pose → public/pose` copy (no download, no mirror, no external model URL),
   and the e2e harness stays skippable (model-absent run asserts the manual-fallback path, exit 0).
    Dropped the dead `tfhub.dev`/302→Kaggle reference, the false "`fetch:pose` has a fallback" claim,
   and the "M3-6/M3-7 in-progress" framing; kept `MOVENET_MODEL_URL` *as the harness's local
   auto/manual gate* (D50.1) by wording the removal as "no external model URL", so it stays
   consistent with the §8 skip-behavior + §2. Also reworded the §7 intro ("can't — each now has…")
   since the third row is now a *solved* capability, not an open limitation. Docs-only; all internal
   doc anchors (incl. `#7-dev-environment-limitations-m3-5`) still resolve; typecheck + lint pass.

- **D52 — Automerge + token reality (corrects D42.5).** Audited the two "automation blockers"
   flagged after #62; neither was what we thought:
   1. **Board Status is NOT token-blocked.** The token already carries `project` (+ `repo`,
      `workflow`, `read:org`, `gist`) — D42.5's "token lacks project scope" is **stale**.
      `gh project item-edit 1 --owner beckandwhite --field "Board Status" --value "In Progress"`
      works (#62 moved to In Progress). The earlier "card didn't move" read was a bug in the
      *verification* — the JSON `status` field is the built-in Status, not the custom
      `Board Status` single-select; read it back via `--field "Board Status"` or the GraphQL
      `single_select` field. Owner is the **user** `beckandwhite` (not an org), project id `1`.
   2. **Automerge needed one repo toggle + correct CLI invocation.** `allow_auto_merge` was
      `false`; set it `true` via `PATCH repos/... ` (durable). The `gh` CLI `2.101.0` exposes no
      separate automerge verb — `gh pr merge <n> --auto` is it, and in non-interactive mode it
      **requires a strategy** (`--merge`/`--rebase`/`--squash`): bare `--auto` prints
      "`--merge, --rebase, or --squash required when not running interactively`" and no-ops.
      **Also** it no-ops while `mergeable_state` is `unknown`/`unstable` (CI still settling);
      request it only once state is `clean`, else it just merges immediately and clears
      `auto_merge`. Single-dev project, `main` **unprotected**, so the workflow stays
      "open PR → wait CI green → `gh pr merge --auto --merge` → done".
- **D53 — M4-4 (#31) web smoke browser pass fixed + wired to CI.** The `e2e:web` browser pass
   had never actually run: it predated M3-9/D50.1 and still carried the two bugs those fixed in
   `pose-smoke.mjs` only. Back-ported both to `scripts/web-smoke.mjs` — the presence check now
   uses the bare `import('@playwright/test')` specifier (the `pathToFileURL(node_modules/...)`
   directory import threw `ERR_UNSUPPORTED_DIR_IMPORT` even when installed, so the run always
   took the SKIP branch), and the dev server is launched with non-blocking `spawn` + a
   `waitForServer` poll (the old `execSync('expo start --web')` blocked forever and returned a
   Buffer, so `server.kill()` would also throw). Teardown moved to `finally` with
   `process.exitCode` instead of an in-try `process.exit`. First real green run on macOS/arm64,
   Node 26.10: manual path, 2/2 routes (`/wardrobe`, `/studio`), fallback warn asserted, PNG +
   JSON artifact written.
   - **Console classification (AC3): browser resource-load failures are non-fatal.** A model-absent
     run 500s the `@tensorflow-models/pose-detection` web bundle — that 500 is the *trigger* for
     the manual fallback, so failing on it contradicts AC3 ("model-absent runs assert the manual
     fallback cleanly"). Likewise a benign `assets/store/placeholder-bottom.png` 404 is not an app
     crash. Moved the rule into the unit-tested `classifyConsole`: `pageerror` and app
     `console.error` stay **fatal**; `Failed to load resource` 4xx/5xx classify as **resource**
     (recorded in the report for QA, non-gating); route-level failures remain gated separately by
     the per-route goto/networkidle checks.
   - **CI wiring (per D35).** Added an `e2e-web` job to `.github/workflows/ci.yml`: browser-free
     `e2e:web:check` self-test always, then `npx playwright install --with-deps chromium` +
     `npm run e2e:web`, then `upload-artifact` of `docs/screenshots/web-last-run.{md,json}` + PNGs.
     Node 22.x / ubuntu-24.04 / npm cache, consistent with the other jobs; inherits top-level
     `contents: read`.
   - **Follow-up (out of M4-4 scope):** the `assets/store/placeholder-bottom.png` 404 is a real
     missing catalog placeholder; recorded non-fatally by the smoke, left for a catalog-assets item.
- **D54 — M1-1 (#6) closed as PARTIAL: code complete + web capture evidence, native deferred.**
   The capture implementation (`src/capture/useCapture.ts`, `app/capture.tsx`, tab layout, FAB →
   `/capture`) was already built and green (`tests/capture/draft.test.ts` 8/8). The only open AC is
   native device-capture evidence (camera permission/capture/persistence + screenshot per target),
   which is **not producible on this headless host** — no iOS/Android runtime, and simulators lack
   camera hardware so they could only evidence library import. Added the device-free evidence that
   *is* achievable: a `capture` route in `scripts/screenshot-kit.mjs` (`kit-capture.png`, anchor
   "Add a garment") showing the capture modal with hint chips and the **Photo** (library) action
   only — the Camera action is correctly hidden on web (`cameraAvailable` false), which evidences
   the "camera unavailable → only Library, no crash" AC. Documented the remaining native gap in
   `docs/screenshots/README.md`. Terminal state **PARTIAL** — native device-capture evidence stays
   deferred until a device/emulator runtime lands (consistent with D25.3/D34).
- **D55 — M5-1 (#25) CI/security workflow verified green; closed PARTIAL by owner choice on push
   protection.** Audited `.github/workflows/ci.yml` against #25's ACs: all nine are satisfied — push
   + PR triggers on `main`, `concurrency` cancel-in-progress, top-level least-privilege
   `contents: read` (per-job elevation only for CodeQL/dependency-review), Node 22.x on ubuntu-24.04
   with npm cache, `npm ci` → `typecheck`/`lint`/`npm test`, `npm audit --audit-level=high` (gating),
   CodeQL (javascript-typescript), and dependency-review (`fail-on-severity: high`, PR-only). The
   latest `main` run (36621660009) is **green across all jobs** including CodeQL, so the earlier
   "CodeQL failed" PARTIAL note (M5-1 footnote) was **stale** and is corrected.
   - **Push protection: deliberately NOT enabled.** Secret scanning is `enabled`; push protection is
     `disabled`. Owner opted to leave it off (personal project; occasional direct commits to `main`
     are acceptable). This is a deliberate decision, not a blocker — hence terminal state **PARTIAL**
     per AC#6's literal wording, with no further action planned. Re-enable any time via
     Settings → Code security, or `PATCH /repos/beckandwhite/VirtualWardrobe` with
     `security_and_analysis.secret_scanning_push_protection.status=enabled`.
   - **Environment note:** GitHub Advanced Security is unavailable on this public repo plan, but
     CodeQL and dependency-review run free for public repos, so those ACs hold. Action versions are
     pinned to major tags (`@v4`/`@v3`), which satisfies AC#7's "explicit" wording; SHA-pinning is a
     future hardening option, not required here.
- **D56 — M1-1 (#6) closed as DONE: native runtime evidence captured on the iOS Simulator (supersedes
   D54's PARTIAL).** With an iOS 27 Simulator now available, the app was booted in Expo Go (SDK 57) and
   three native captures were added under `docs/screenshots/` (`ios-welcome-*`, `ios-capture-modal-*`,
   `ios-wardrobe-catalog-*`). These evidence the native-only behavior the web build can't: the capture
   modal renders **both Photo and Camera** actions (`cameraAvailable` true on native), and the SQLite
   store initializes on-device (the seeded Catalog populates where web shows empty states; the
   `virtual_wardrobe.db` `items` schema matches the M1-1 draft shape). Navigation was driven by Expo
   Router deep links; screenshots via `simctl io screenshot`.
   - **Caveats (accepted, DONE with a note):** (1) the iOS Simulator has no camera hardware, so a real
     camera-sensor photo needs a physical device; the permission/availability path is covered in code
     and the Camera action is shown natively. (2) This headless host has no Simulator GUI and no working
     `idb`/`appium`, so tap-driven flows (library-picker selection, permission dialog, restart-survival)
     could not be script-driven here — they remain covered by `tests/capture/draft.test.ts` (green) and
     the web capture e2e. Owner chose "screenshots only, close DONE with caveat" rather than a temporary
     dev-harness to synthesize a draft row.

## 2026-09-30 — #64 Autoremove background on clothes (planning)

- **D57 — Background removal is on-device on both platforms; no cloud.** Grilled #64. Segmentation
   runs client-side to preserve the offline / client-only architecture (ADR-004): **web** uses
   `@imgly/background-removal` (in-browser WASM); **native** uses a **custom Expo module** wrapping
   **iOS Vision `VNGenerateForegroundInstanceMaskRequest`** (iOS 17+) + **Android ML Kit Subject
   Segmentation** (API 24+). Rejected: cloud APIs (remove.bg) — break offline stance, add cost +
   privacy exposure; TF.js-on-native — contradicts the deliberate web-only TF.js split (poseLoader)
   and still needs a dev build; community packages (`nitro-vision-kit` too immature/pluginless,
   `background-remover` uses the wrong iOS-15 person path).
   - **Consequence:** the custom native module forces the app off **Expo Go** onto a first-ever
     custom dev build. That build-system enablement is split into **#75 (M5-4)**, which #64 depends on.
- **D57.1 — Cutout replaces the original (destructive).** Output is a **transparent PNG**; whichever
   image the user keeps at capture (cutout or raw) becomes `Item.imagePath`, the other is discarded.
   Non-destructive reprocessing is explicitly not a goal; reprocessing existing items is a follow-up.
- **D57.2 — Auto-run with a light adjust, graceful degradation.** Runs automatically at capture with
   accept / re-run / revert-to-original (no manual mask brush). On iOS <17 / Simulator / no subject /
   low confidence / ML Kit model not yet downloaded → keep the raw capture, show a subtle note, never
   block the save. **No app-wide min-iOS bump** — the feature degrades, the app does not.
   - **Caveats (accepted):** not verifiable on the iOS Simulator (Vision subject-lift needs a physical
     device); Android ML Kit model is a one-time ~200KB Play-services download, offline thereafter.
- **D57.3 — Web engine (@imgly) deferred; web ships as a passthrough for now.** #64 merged with the
   native path (custom Expo module) and the review UI live, but `src/capture/removeBackground.web.ts`
   returns the original image unchanged. Reason: `@imgly/background-removal` imports `onnxruntime-web`
   via package-`exports` subpaths (`onnxruntime-web/webgpu`) that Metro's default resolver cannot
   bundle; a static import pulled that unresolvable graph into the whole web bundle through `@/capture`
   and broke every route (#76 Web-smoke failure, hotfixed by #77). Wiring the real web engine —
   install `onnxruntime-web`, enable Metro package exports (or a targeted resolver shim), restore the
   `@imgly` impl behind a lazy import, verify in a browser — is tracked as **#78**. Until then web
   captures succeed and the review step falls back to "keep original".

## 2026-12-05 — Dependency bot automation

- **D58 — Automerge favors velocity while CI gates bot merges.** Renovate is the only scheduled
   version-update bot; Dependabot has no version-update config and is retained for security alerts.
   Renovate labels patch/minor/pin/digest updates `automerge`; GitHub native auto-merge handles those and
   Dependabot security PRs only after Quality, Jest, Web smoke, CodeQL, and Dependency review pass.
   Major Renovate updates remain manual. Removed the `pull_request_target` auto-approval workflow:
   it waited on `gh pr checks --watch` from inside its own check, risking a self-deadlock, and
   approvals are unnecessary without branch protection. Repository auto-merge stays enabled; `main`
   branch protection is intentionally removed per owner request. CI still gates automatic merges,
   while explicitly requested manual merges may bypass failed checks.

## 2026-12-19 — GitHub native auto-merge

- **D59 — Replace Mergify with GitHub native auto-merge.** The repository's
  `.github/workflows/automerge.yml` waits for a successful `CI` workflow run for
  the exact PR head, then enables squash auto-merge for `autonomous-pr` PRs,
  Dependabot PRs, and Renovate PRs labelled `automerge`. This preserves D58's
  eligibility and check gates without a third-party merge service.

- **D58 — M5-4 (#75) custom dev-build enablement: prebuild strategy + EAS + native-module wiring.**
   Completes the build-system enablement D57 split out of #64. The app previously ran only in
   **Expo Go**; #64 shipped the real custom native module `modules/vw-background-removal/` but its
   `requireOptionalNativeModule('VwBackgroundRemoval')` returns `null` until a custom dev build
   links it. This entry records the cross-cutting build decisions that make that dev build possible.

   1. **Prebuild strategy: EAS-managed (native dirs not committed).**
      `ios/` and `android/` are gitignored (`/ios/`, `/android/` added); `expo prebuild` regenerates
      them at build time. Rationale: single-dev project, EAS is Expo's first-class build service, and
      not committing native dirs keeps the repo diff tractable across Expo/native-module version
      bumps. The alternative (committed native dirs + bare workflow) would suit a team that edits
      native projects directly in Xcode/Android Studio.

   2. **Build service: EAS cloud; native CI deferred.**
      `eas.json` with three profiles — `development` (`developmentClient: true`,
      `distribution: internal`, `ios.simulator: true`), `preview` (internal), `production`
      (auto-increment). Native CI build artifacts are **deferred**: no macOS GitHub Actions runner
      exists (Linux runners cannot build iOS), and the self-hosted Docker runner (M5-3) is not
      deployed. The existing CI jobs (quality, tests, e2e-web, CodeQL, dependency-review) are
      JS/TS-only and are unaffected.

   3. **expo-dev-client + expo-modules-core as direct deps.**
      `expo-dev-client@~57.0.19` (custom-runtime dev builds) and `expo-modules-core@~57.0.19`
      (already used by `vw-background-removal`'s `index.ts`; now an explicit direct dep). Pinned to
      `~57.0.19` to match Expo SDK 57 — an unpinned install pulled 58.x and produced a duplicate
      nested copy under `expo/`; the pin dedupes to the single version the SDK expects.

   4. **The native-module proof is the real `vw-background-removal` module (not a throwaway).**
      #75's AC "a trivial custom Expo module resolves in the dev build" is satisfied by the real
      module #64 already committed — a dedicated toy module would be pure noise beside it. Expo
      autolinking auto-discovers modules under `modules/` via their `expo-module.config.json`
      (no root `package.json` `file:` entry needed), so `vw-background-removal` links on prebuild.

   5. **Config plugin registered.** `modules/vw-background-removal/app.plugin.js` (iOS Info.plist
      usage strings + Android `minSdkVersion` 24 floor for ML Kit Subject Segmentation) was shipped
      by #64 but not referenced anywhere, so it never ran. Added
      `"./modules/vw-background-removal/app.plugin.js"` to `app.json` `plugins` so `expo prebuild`
      applies it.

   6. **app.json identifiers added.** `ios.bundleIdentifier` and `android.package` =
      `com.beckandwhite.virtualwardrobe` — required by EAS and `expo prebuild`; previously absent.

   **AC status:**
   - `eas.json` present, dev profile configured: ✅
   - Prebuild / native-dir strategy recorded as an ADR (this entry): ✅
   - Custom native module wired to resolve in a dev build (autolink + plugin registered): ✅ (config
     complete; the real `vw-background-removal` module is the proof)
   - Native CI build artifact: **deferred** (no macOS/self-hosted runner; documented, not blocking)
   - Dev client builds and launches on a physical iOS device + Android emulator, module resolves
     on-device: **deferred** — requires an Expo account, `eas login`, and hardware; not automatable
     on this headless host. Verification steps recorded in `docs/dev-setup.md` §11.

## 2026-10-03 — Issue grooming: #65 visible welcome language selector

- **D60: Use a wrapping grid of language names, not flags, a dropdown, or horizontal scrolling.**
  The existing shared `LanguageSwitcher` renders eight non-active locale options in one
  non-wrapping row, clipping later choices on browser widths. The issue now calls for a compact
  multi-row layout at desktop width and additional wrapped rows on narrow screens. Its existing
  Playwright web-smoke harness will verify option selection and no clipping at desktop and narrow
  viewport sizes.
- **Why:** Keep every alternative directly discoverable, preserve recognizable native-language
  labels (including the distinct Chinese variants), and avoid relying on an invisible scroll gesture.
- **Consequences:** Preserve the active-locale exclusion and existing `setLocale` behavior. Keep the
  shared component usable on native; this requires a small web-smoke extension, so the item is sized M.
  The user was unavailable to choose among the offered layout approaches, so the explicit preference
  against invisible scrolling and the visible-options requirement determined this default.

## 2026-10-03 — Issue grooming: #63 in-app feedback links

- **D61: Put About & feedback links at the bottom of the existing Me tab, not in a new tab or route.**
  Provide links to the GitHub repository, dedicated bug and feature-request templates, and the app
  usage guide. Keep feedback submission external; do not add telemetry, uploads, or an in-app form.
- **Why:** Me already owns profile/settings, so it is a discoverable place for help without changing
  primary navigation. Separate templates route reports to the right format; the photo warning
  reinforces the app's local-first privacy model.
- **Consequences:** Add complete copy for all nine locales, update feedback documentation, extend the
  web smoke, and create two Markdown issue templates. Sized M for this bounded UI/docs/templates/test
  change. The user was unavailable to choose page placement, so the existing navigation and settings
  ownership determined the default; the selected scope is recorded in #63.
## 2026-10-04 — #48 expo-router InvalidStateError (M4-5)

- **D62: Fix the reproduced invalid-state condition with an unmount guard in the navigation-decision
  layer, not a new debounce and not scattered route guards.** The reported crash is an
  unsymbolicated `InvalidStateError` from the router bundle with no repro steps; it is NOT
  reproducible in the node jest env (no router/worklets bridge) and the web smoke (`npm run e2e:web`)
  is a happy path that stays green. The deterministic invalid-state condition we *can* model is a
  navigation issued after the originating screen unmounted: every async call site
  (`welcome.advance`, `capture.finalize`, `item.leave`, `catalog.addToWardrobe/tryOn`) issues
  `router.replace`/`router.back` *after an `await`* with no unmount guard, so a slow completion (or a
  transition overlapping another) lands on a dead screen — the classic InvalidStateError trigger.
- **Implementation:** added the pure decision `shouldNavigate(state, target, now, windowMs)` to
  `src/navigation/pushGuard.ts` (drops any navigation when `state.mounted === false`, else defers to
  the #47 `shouldPush` same-target dedup) and wired a live mount flag into the router-bound
  `useGuardedPush` hook (`useEffect` sets it on mount, flips it off on unmount; the NavState object is
  captured once for the cleanup). No new debounce; the deep-link `back()`/`replace()` exit (`exitTo`)
  is untouched and still allowed while mounted.
- **Why unmount, not duplicate:** #48 keeps duplicate/overlapping navigation a *hypothesis*; the
  same-target time-dedup (`shouldPush`, #47) already covers a repeated target, so the only unguarded
  condition left that matches the report is post-unmount navigation.
- **Evidence / regression:** `tests/navigation/guardedNavigation.test.ts` asserts the guard drops a
  post-unmount navigation for any target, preserves the same-target dedup while mounted, and keeps a
  mounted deep-link exit allowed — it FAILS before (missing `shouldNavigate`/`NavState`) and PASSES
  after; full suite 233/233, `tsc --noEmit` clean, `eslint --max-warnings 0` clean.
- **Consequences / remaining uncertainty:** the fix hardens the async-navigation call sites against the
  deterministic dead-screen transition but cannot be shown to clear the *original* symbolicated crash
  from the node env; that confirmation is left to a real device/browser run (on-device work deferred,
  headless host). The issue/PR record the attempted flow and the residual uncertainty rather than
   claiming the original crash is cleared.

## 2026-10-04 — #63 in-app feedback links + issue templates (M7)

- **D63: Render the four feedback actions as `TouchableOpacity` rows, each wrapping an inner
  `View` that carries `testID` + `href`; open via `expo-linking` only on press.** `testID` becomes a
  web `data-testid` and `href` a web `<a href>` so the e2e harness can read each destination URL
  *without clicking* (a click runs expo-linking's web `openURL`, which sets `window.location` and
  navigates the smoke away from `/me`). On native `testID`/`href` are inert and `onPress` opens the
  system browser. The `href` is spread via a `Record<string, string>` cast because it is not a typed
  RN prop; `testID` is, so no cast is needed there.
- **Why no in-app form / no upload:** preserves the D61 / local-first model. A failed open is a
  visible, localized `me.feedback.openFailed` string (not swallowed) and a `console.error`; success is
  silent. Submission stays 100% external — the action only deep-links GitHub's prefilled "new issue"
  screen, which requires a GitHub account (documented, not gated in-app).
- **Templates:** `.github/ISSUE_TEMPLATE/bug_report.md` (front-matter `labels: [bug]`, fields
  summary / steps / expected / actual / environment / redacted logs) and `feature_request.md`
  (`labels: [enhancement]`, problem / outcome / optional alternatives). Both warn users not to attach
  body/wardrobe photos.
- **Evidence / regression:** 7 new `me.feedback.*` keys land non-blank in all nine locales with no
  `{token}` (locked by a new token-free invariant in `tests/i18n/strings.test.ts`); `web-smoke.mjs`
  asserts all four `data-testid` links render and target the canonical URLs (`REPO`, two
  `issues/new?template=…`, and `blob/main/docs/usage.md`) with zero navigation. Full suite 242/242,
  `tsc --noEmit` clean, `eslint --max-warnings 0` clean, `e2e:web` PASS.
- **Consequences:** `docs/feedback.md` is rewritten to describe the shipped actions, template URLs,
  GitHub sign-in requirement, and redacted-photo guidance; the stale "nonexistent template" section is
  removed. No web-hosted service, telemetry, or route was added.


## 2026-12-14 — #98 structured logging

- **Decision (owner, 2026-12-14):** log destination is console echo **plus** an on-device JSON-lines
  file (expo-file-system); no Sentry/remote service. Scope is every previously swallowed
  `console.warn`/`console.error` (catch sites, `Result` failures, ErrorBoundary, boot). User-action
  and perf events are out of scope. The log-reading feedback-loop agent is a separate issue.
- **Shape:** `src/log` exposes `log.{debug,info,warn,error}(scope, message, error?, ctx?)`. The
  core (`logger.ts`) is platform-free and always echoes `[scope] message` to `console`; sinks are
  pluggable. `fileSink.ts` (native) appends entries via `LogFileStore` into
  `<documents>/logs/app.log.jsonl`, rotating to `app.prev.log.jsonl` at 256 KiB (≈512 KiB cap);
  `fileSink.web.ts` is a no-op (web is console-only). `initFileLogging()` runs once from
  `app/_layout.tsx`; `readLogs()` / `clearLogs()` are the read-back API.
- **Failure policy:** logging never throws into callers — a failing sink or disk write degrades to a
  `console.warn`.
- **Consequences:** no bare `console.warn/error` remains in `src/` or `app/`. Console output format
  changed from ad-hoc strings to `[scope] message`. Logs may contain file URIs and stack traces —
  no user photos or settings values are logged; a share-logs UI is not part of #98.

## 2026-12-23 — Architecture audit #262

- **D64: Preserve existing abstractions with targeted boundary corrections, not a framework rewrite.**
  Findings are specified in GitHub and not implemented during the audit:
  - #268: normalize MoveNet pixel coordinates once in the web adapter using intrinsic decoded-image
    dimensions; preserve the normalized PoseProvider contract and reject invalid dimensions.
  - #263: share contain-fit garment geometry between studio and web export, and choose export
    dimensions by uniform scaling of the stage. Keep Transform JSON and native garment-only export.
  - #267: move capture review commit into a narrow operation; successful insertion precedes image
    cleanup, while failed writes retain review and resources. Exclude concurrent finalize/retry actions.
  - #265: share the two catalog CTA copy procedures privately within CatalogSection, keeping source
    catalog IDs separate from inserted wardrobe IDs for feedback and navigation.
  - #269: address skeleton joints by name and project all primitives consistently into stage pixels;
    retain the existing View renderer and leave body letterboxing separate.
- **Evidence:** current `origin/main` app source matches the clean checkout used for the audit.
  The detector's installed implementation returns pixel coordinates; executable probes confirmed
  coordinate mismatch, non-square preview/export divergence, and cleanup on failed capture insert.
  Baseline typecheck/lint and 54 Jest suites / 458 tests pass; no native/browser runtime proof claimed.
- **Deferred observation:** `persistLook` spans multiple independent writes. Recorded on #225 and
  #262 without an autonomous issue because web/native transaction isolation and repository concurrency
  need a complete design first. Existing #235 remains the owner of unused composer helpers; #236's
  canvas-only deduplication is verified resolved, not reopened.

## 2026-12-23 — Security audit #270

- **Security gate decision (#271):** extract the npm advisory gate into one CI-owned ES module
  with process-result/report-schema validation and offline Node tests. Preserve the existing GHSA
  allowlist semantics; an unavailable/malformed scan must fail, not imply no vulnerabilities.
  Empty stdout and npm error JSON both reproduced exit 0 in the current gate. No fix implemented.
- **Dependency triage:** honor duplicate ownership on #124; added parse5 CVE-2026-133245
  reproduction and evidence that plist 3.1.1 lacks the advisory's vulnerable binary parser.
  Leave existing zod acceptance unchanged; do not blindly force toolchain downgrades.
- **Evidence:** clean snapshot of GitHub main `65eabe75089978a0fbe31d8e9f78b06b2ea2beee`;
  Semgrep 0 results/0 errors, Gitleaks no filesystem/recent-history leaks, npm 3 high advisory
  roots (not 18 distinct findings). Stale-local action-tag results are resolved by #243/#254.
  No application test-suite, browser/native penetration test, or full-history proof claimed.

## 2026-12-23 — DevOps audit #289

- **Merge revision binding (#291):** use `gh pr merge --match-head-commit` with the same SHA
  whose CI passed, in both existing merge modes. A reread retains a race; future protection
  settings (#242) do not replace this workflow invariant. Exact main shell executed against
  a local mock requests an unguarded A-to-B merge and exits 0; guard-only substitution exits 1.
  This is an offline simulation, not evidence of a real unauthorized merge.
- **Provisioning CLI (#290):** accept the advertised bare background-removal model names,
  normalize to the existing three manifest keys, and preserve qualified aliases/default quint8.
  Both `--model=isnet_fp16` and `--model=isnet` currently exit 2 before any network/download.
  Keep production SHA-256 checks and assets unchanged; verification uses isolated offline tests.
- **Deduplication:** current main snapshot is `65eabe75089978a0fbe31d8e9f78b06b2ea2beee`.
  Added live CI evidence to #228/#124, protection/ruleset evidence to #242, and resolution
  evidence to #243/#244. PR #257 already owns private-runner smoke changes. No new audit
  parent, reparenting of existing findings, secret escalation, settings mutation, or fixes.
- **Limits:** no container remains in this repo; runner provisioning is maintained in homelab.
  No application environment variables require an env template. No release tags/publish
  workflow exist, but distribution destination and native signing are not assumed by this audit.
  Full local CI/browser/native builds and full-history secret scanning were not performed.
