# `@imgly/background-removal` runtime assets — SRI & provenance

Security issue [#125](https://github.com/beckandwhite/VirtualWardrobe/issues/125).

## Why this matters

`@imgly/background-removal@1.7.0` (declared in `package.json`) fetches its ONNX
neural-network weights **and** the `onnxruntime-web` WASM binaries **at runtime,
from a third-party CDN**:

```
https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/
```

If that CDN is compromised, MITM'd, or resolves to a malicious payload, the app
would **silently execute untrusted WASM** and/or run a poisoned model — with no
integrity check and no vendor copy. This document enumerates the exact URLs (AC1)
and records the integrity controls that close the gap (AC2).

> Note on current state: the web target is a **passthrough** today
> (`src/capture/removeBackground.web.ts`, decision D57.3) — the imgly engine is
> deferred to #78 because `onnxruntime-web` is not installed and its `package`-
> `exports` subpaths break the Metro web bundle. The finding is therefore
> **latent**: the asset-delivery path is untrusted *and will be activated* by #78.
> This issue hardens the delivery path now, so #78 inherits a trusted, verified
> source.

## AC1 — the exact runtime URLs

imgly resolves a base path from `config.publicPath`, defaulting to the CDN above
(`dist/src/schema.d.ts`: `publicPath` default
`https://staticimgly.com/@imgly/background-removal-data/${PACKAGE_VERSION}/dist/`,
with `PACKAGE_VERSION = 1.7.0`). From that base it fetches, in order:

1. **`resources.json`** — the manifest listing every runtime chunk.
   `https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/resources.json`
2. **Per-resource chunks** — for each resource key, `resources.json` lists 4 MB
   chunks, each addressed by a URL whose **last path segment is the SHA-256 of
   that chunk's bytes** (content-addressed):
   `https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/<sha256>`
3. **The onnxruntime-web WASM + glue** — loaded via the same `publicPath`
   (`ort-wasm-simd-threaded.{wasm,mjs}` and the `.jsep` WebGPU variants).

### Resource manifest (`@imgly/background-removal@1.7.0`)

| Resource key | Size (bytes) | Chunks | MIME |
|---|---:|---:|---|
| `/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm` | 23 013 109 | 6 | application/wasm |
| `/onnxruntime-web/ort-wasm-simd-threaded.wasm` | 11 819 815 | 3 | application/wasm |
| `/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs` | 49 241 | 1 | text/javascript |
| `/onnxruntime-web/ort-wasm-simd-threaded.mjs` | 25 539 | 1 | text/javascript |
| `/models/isnet_quint8` | 44 348 940 | 11 | application/octet-stream |
| `/models/isnet_fp16` | 88 152 708 | 22 | application/octet-stream (default) |
| `/models/isnet` | 176 149 806 | 42 | application/octet-stream |

Total of 86 content-addressed chunk files. At runtime imgly loads the onnxruntime
glue (`*.wasm`/`*.mjs`) plus **one** model — `isnet_fp16` by default (~80 MB), or
`isnet_quint8` (~44 MB, smallest functional) / `isnet` (~176 MB, full) per
`config.model`.

### Examples

- Manifest: `https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/resources.json`
- A WASM chunk: `…/dist/3dae4038fc722ce4ce041fbc9c63fd5c2d9864bc732a01994518f96e9ec2f357`
  (the first 4 MB of `ort-wasm-simd-threaded.wasm`; the 64-hex name **is** its SHA-256).
- The smallest-model first chunk: `…/dist/f27ae13d9f59f61a6a1b5d9a91c203f2c613346083f02072c27c91672ccda8cf`
  (first 4 MB of `isnet_quint8`).

The **complete** per-chunk list — every source URL and its SHA-256 — is the
committed manifest [`public/bg-removal/SHA256SUMS`](../public/bg-removal/SHA256SUMS)
and the manifest copy [`public/bg-removal/resources.json`](../public/bg-removal/resources.json).

## AC2 — the fix: local serve **+** Subresource Integrity

Both controls from the issue are implemented (the SRI gate is the issue's
fallback; we apply it *in addition* to local serving for defence in depth):

### 1. Local serving (preferred)

`npm run fetch:imgly` (`scripts/fetch-bg-removal.mjs`) downloads the onnxruntime
glue + a chosen model from the CDN into `public/bg-removal/`, and
`createImglyConfig()` in `src/capture/imglyAssets.ts` points `config.publicPath`
at the **same-origin** `/bg-removal/` instead of the CDN — so the bytes are under
the app's own control, not a third party's.

The heavy WASM/model bytes are **gitignored** (consistent with the existing
`public/pose/` model and ADR-004: "the ~MB weights are gitignored &
regenerable"). Committing ~80–300 MB of model weights is impractical and against
repo policy, so the repo commits only the **integrity pins** —
`public/bg-removal/resources.json` + `public/bg-removal/SHA256SUMS` — and the
fetch script re-materialises the bytes on demand. This is the "vendor … and
configure the library to load from a local path" control, adapted to the repo's
own weight-management pattern.

### 2. Subresource Integrity gate (fallback, applied regardless)

`installImglySri()` in `src/capture/imglyAssets.ts` wraps `globalThis.fetch`.
imgly fetches via the global `fetch` (it only passes `fetchArgs` as the init dict,
never a custom fetch), so a fetch interceptor is the mechanism that guarantees
verification. The gate is **fail-closed** and precise:

- **`resources.json`** must hash to the pinned keystone
  `RESOURCES_JSON_SHA256 = 4e2a359d0436f1e55cb0e4e29a1c943f5d86d639ba4f4b5ea874a699b1f742d3`.
  A tampered manifest is rejected before any chunk is trusted.
- **Every chunk** must satisfy `sha256(bytes) === url's last path segment` (the
  content-addressed name). A tampered chunk is rejected.
- Any other URL passes through untouched, so the gate is safe to install at module
  load (`src/capture/removeBackground.web.ts`).

Because the layout is content-addressed, these two pins protect **every byte**: a
poisoned manifest fails the keystone, and a poisoned chunk fails its own name.

### Provenance

| Asset | Source URL | SHA-256 |
|---|---|---|
| `resources.json` (keystone) | `…/1.7.0/dist/resources.json` | `4e2a359d0436f1e55cb0e4e29a1c943f5d86d639ba4f4b5ea874a699b1f742d3` |
| All 86 chunks | `…/1.7.0/dist/<sha256>` | each chunk's name (see `public/bg-removal/SHA256SUMS`) |

Package integrity: `@imgly/background-removal@1.7.0` tgz
`sha512-/1ZryrMYg2ckIvJKoTu5Np50JfYMVffDMlVmppw/BdbN3pBTN7e6stI5/7E/LVh9DDzz6J588s7sWqul3fy5wA==`
(`package-lock.json`). The assets above are the *runtime* downloads the package
pulls from the CDN; the tgz integrity is enforced by `npm ci` / the lockfile.

## AC3 — verification

- **`npm run verify:imgly`** (`scripts/verify-bg-removal.mjs`) attempts to verify
  the live CDN manifest and one live content-addressed chunk, then verifies the
  local manifest and every locally present chunk. CDN fetch failures are logged
  and fall back to local checks; missing local assets are also logged rather than
  failed. A successful exit therefore does not prove that all runtime assets are
  available. To explicitly avoid network access, run:
  ```bash
  npm run verify:imgly -- --offline
  ```
  This checks the local manifest and present chunks only, not model completeness
  or actual background removal.
- **`npm test`** runs `tests/capture/imglyAssets.test.ts` — the SRI matcher,
  keystone/content-addressed pins, the fail-closed verify, and the fetch
  interceptor (poisoned chunk blocked, matching chunk allowed, non-imgly fetches
  untouched, idempotent install).
- **Full in-browser removal is not implemented in this verifier.**
  `npm run verify:imgly -- --removal` checks whether `onnxruntime-web` and
  Playwright can be imported. When absent it skips; when present it reports that
  the path is exercisable, but does not launch Chromium, remove a background, or
  assert transparent output. Do not use that result as evidence of successful
  in-browser removal. The app's web removal implementation remains a passthrough.

## Keeping the pins fresh

When `@imgly/background-removal` is upgraded, the `resources.json` keystone
changes. Regenerate the provenance with:

```bash
shasum -a 256 public/bg-removal/resources.json   # new RESOURCES_JSON_SHA256
npm run fetch:imgly                               # re-vendor + verify
# update RESOURCES_JSON_SHA256 in src/capture/imglyAssets.ts,
# scripts/fetch-bg-removal.mjs, scripts/verify-bg-removal.mjs, and this doc.
```
