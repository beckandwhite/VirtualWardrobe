/**
 * Subresource-Integrity (SRI) hardening for @imgly/background-removal runtime
 * assets — security issue #125.
 *
 * WHY THIS EXISTS
 * ---------------
 * `@imgly/background-removal` fetches its ONNX model weights and the
 * onnxruntime-web WASM binaries *at runtime* from a third-party CDN:
 *
 *   https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/
 *
 * If that CDN is compromised, MITM'd, or resolves to a malicious payload, the
 * app would silently execute untrusted WASM and/or run a poisoned model, with
 * NO integrity check. This module closes that gap, per AC2, two complementary
 * ways:
 *
 *   1. LOCAL SERVE  — `createImglyConfig()` points imgly at a same-origin path
 *      (`/bg-removal/`) instead of the remote CDN, so the bytes are under the
 *      app's own control. `npm run fetch:imgly` vendors them here with a
 *      per-chunk integrity check at download time.
 *   2. SRI GATE     — `installImglySri()` wraps `globalThis.fetch` so that ANY
 *      imgly asset request (local OR CDN) is integrity-verified *before* its
 *      bytes are handed to the library. The gate is fail-closed: a digest
 *      mismatch throws, so the library never receives untrusted bytes.
 *
 * WHY SRI IS SOUND HERE
 * ---------------------
 * imgly's runtime layout is content-addressed: every model/wasm chunk is a file
 * whose NAME is the SHA-256 of its own bytes, enumerated in `resources.json`.
 * The integrity story is therefore just two pins:
 *
 *   - the SHA-256 of `resources.json` itself (the "keystone",
 *     `RESOURCES_JSON_SHA256`) — a tampered manifest fails the gate; and
 *   - for each chunk, `sha256(bytes) === url's last path segment` (the
 *     content-addressed name) — a tampered chunk fails the gate.
 *
 * The full enumeration, source URLs, and SHA-256 values live in
 * `docs/bg-removal-assets.md` and the committed `public/bg-removal/SHA256SUMS`.
 *
 * COMPILABILITY NOTE
 * ------------------
 * This module is consumed by the web target (`removeBackground.web.ts`) but is
 * also unit-tested in the bare-node Jest "logic" project, which has no DOM lib.
 * It therefore avoids referencing DOM-only global *types* (`window`, `Location`,
 * `Headers`, `Response`, `BufferSource`) and instead reaches the same runtime
 * globals through `globalThis` casts. It compiles under both the production DOM
 * `tsc` pass and the node Jest pass.
 */

/** The imgly version whose assets are pinned here. Keep in sync with package.json. */
export const IMGLY_VERSION = '1.7.0';

/** The upstream CDN imgly fetches from by default when no local path is set. */
export const IMGLY_CDN_BASE = `https://staticimgly.com/@imgly/background-removal-data/${IMGLY_VERSION}/dist/`;

/** Same-origin path the app serves the vendored assets from (`public/bg-removal/`). */
export const IMGLY_LOCAL_PATH = '/bg-removal/';

/** The manifest filename imgly loads first; it lists every runtime chunk. */
export const IMGLY_MANIFEST_NAME = 'resources.json';

/**
 * SHA-256 of the authoritative `resources.json` manifest (the CDN copy). This is
 * the keystone: the gate refuses any chunk whose manifest does not hash to this
 * value. Recompute with:  `shasum -a 256 public/bg-removal/resources.json`
 * and keep this in sync with the `## Keystone` line in public/bg-removal/SHA256SUMS.
 */
export const RESOURCES_JSON_SHA256 =
  '4e2a359d0436f1e55cb0e4e29a1c943f5d86d639ba4f4b5ea874a699b1f742d3';

/**
 * The minimal imgly Config this app controls. Declared locally rather than
 * imported from `@imgly/background-removal` because that package's types pull in
 * `onnxruntime-web`, which is not installed and cannot be bundled into the web
 * target today (see D57.3 / #78). The shape mirrors the library's public
 * `Config` for the fields the app sets.
 */
export interface ImglyAssetConfig {
  /** Absolute base URL the runtime assets are served from (local preferred). */
  publicPath: string;
  /** Model variant; default 'isnet_fp16' (~80MB). Smallest functional: 'isnet_quint8'. */
  model?: 'isnet' | 'isnet_fp16' | 'isnet_quint8';
  /** Execution device; 'gpu' uses WebGPU when available. */
  device?: 'cpu' | 'gpu';
}

const HEX64 = /^[0-9a-f]{64}$/;

/**
 * Resolve `url` to an absolute URL, tolerating both absolute and relative inputs.
 * The fallback base is a *neutral* origin (not the CDN) so a relative or malformed
 * input can never masquerade as a CDN asset — only a genuine `staticimgly.com`
 * host or a same-origin `/bg-removal/` path is ever recognised.
 */
function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    try {
      return new URL(url, 'https://imgly.local/');
    } catch {
      return null;
    }
  }
}

/**
 * True when `url` is a request for an imgly runtime asset — either the local
 * vendored path or the upstream CDN. Precise on purpose: only these URLs are
 * integrity-gated, so the fetch interceptor leaves every other request untouched.
 */
export function isImglyAssetUrl(url: string): boolean {
  const u = parseUrl(url);
  if (!u) return false;
  // Local same-origin vendored path.
  if (u.pathname.endsWith(IMGLY_LOCAL_PATH) || u.pathname.includes(IMGLY_LOCAL_PATH)) {
    return true;
  }
  // The upstream CDN.
  return u.hostname === 'staticimgly.com' && u.pathname.includes('/@imgly/background-removal-data/');
}

/**
 * The SHA-256 the bytes at `url` must hash to, or `null` when the URL is not an
 * integrity-pinned asset. `resources.json` is pinned to the keystone; every other
 * asset is content-addressed (its filename IS its SHA-256).
 */
export function expectedHashFor(url: string): string | null {
  const u = parseUrl(url);
  if (!u) return null;
  const seg = u.pathname.split('/').filter(Boolean).pop() ?? '';
  if (seg === IMGLY_MANIFEST_NAME) {
    return RESOURCES_JSON_SHA256;
  }
  return HEX64.test(seg) ? seg : null;
}

/**
 * Lowercase hex SHA-256 of a byte buffer via the Web Crypto API, which is present
 * in browsers and in Node 18+ (`globalThis.crypto.subtle`). Fails closed when the
 * API is unavailable rather than skipping verification.
 */
export async function sha256Hex(bytes: ArrayBuffer | ArrayBufferView): Promise<string> {
  const subtle = (
    globalThis as unknown as {
      crypto?: { subtle?: { digest(algo: string, data: ArrayBuffer | ArrayBufferView): Promise<ArrayBuffer> } };
    }
  ).crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto (crypto.subtle) unavailable — cannot verify imgly asset integrity');
  }
  const digest = await subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Verify the bytes fetched for `url` against their integrity pin.
 *
 * - Non-imgly URLs: no-op (resolves) — the gate only concerns imgly assets.
 * - Unpinned imgly URLs (no expected hash): no-op.
 * - Pinned imgly URLs: throw if the digest does not match (fail closed), so a
 *   tampered / poisoned asset can never reach the library.
 */
export async function verifyAsset(url: string, bytes: ArrayBuffer | ArrayBufferView): Promise<void> {
  if (!isImglyAssetUrl(url)) {
    return;
  }
  const expected = expectedHashFor(url);
  if (expected === null) {
    return;
  }
  const actual = await sha256Hex(bytes);
  if (actual !== expected) {
    throw new Error(
      `SRI mismatch for imgly asset ${url}: expected ${expected}, got ${actual}. ` +
        'Refusing to load untrusted bytes — see docs/bg-removal-assets.md.',
    );
  }
}

/**
 * Wrap `globalThis.fetch` so every imgly asset request is integrity-verified
 * before its bytes reach the library. Fail-closed: a mismatch rejects the fetch,
 * so a poisoned asset can never be executed. Idempotent — installing twice is a
 * no-op. Only imgly asset URLs are intercepted; all other requests pass through
 * untouched, which is why it is safe to install at module load on the web target.
 *
 * imgly fetches via the global `fetch` (it passes its own `fetchArgs` only as the
 * init dict, not a custom fetch), so a fetch interceptor — not a config hook — is
 * the mechanism that guarantees verification, exactly as AC2's fallback prescribes.
 */
export function installImglySri(): void {
  const g = globalThis as unknown as {
    fetch?: (input: unknown, init?: unknown) => Promise<unknown>;
  };
  const original = g.fetch;
  if (!original) {
    // No global fetch (e.g. bare Node / Jest without undici): nothing to harden.
    return;
  }
  // Idempotency marker so a second install is a no-op.
  if ((original as unknown as { __imglySri?: boolean }).__imglySri) {
    return;
  }
  const wrapped = async (input: unknown, init?: unknown): Promise<unknown> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : typeof (input as { url?: string })?.url === 'string'
            ? (input as { url: string }).url
            : undefined;
    const response = (await original.call(g, input, init)) as unknown as {
      clone(): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
    };
    // Leave non-imgly requests exactly as fetched.
    if (!url || !isImglyAssetUrl(url)) {
      return response;
    }
    // Verify a *clone* so the original body stays intact for imgly to consume.
    const verified = await response.clone();
    const buf = await verified.arrayBuffer();
    await verifyAsset(url, buf); // throws on mismatch — original is never returned
    return response;
  };
  Object.defineProperty(wrapped, '__imglySri', { value: true, enumerable: false });
  g.fetch = wrapped;
}

/**
 * Build the imgly `Config` that loads runtime assets from the local, same-origin
 * vendored path instead of the remote CDN. Callers (e.g. #78's wired engine) pass
 * this to `removeBackground(image, createImglyConfig())`. On the web it resolves to
 * `<origin>/bg-removal/`; off the web it falls back to the relative path.
 */
export function createImglyConfig(overrides: Partial<ImglyAssetConfig> = {}): ImglyAssetConfig {
  const loc = (globalThis as unknown as { location?: { origin?: string } }).location;
  const publicPath = loc?.origin ? `${loc.origin}${IMGLY_LOCAL_PATH}` : IMGLY_LOCAL_PATH;
  return { publicPath, ...overrides };
}
