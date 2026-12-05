import type { BackgroundRemovalResult } from './removeBackground';
import { installImglySri } from './imglyAssets';

// Web on-device background removal — TEMPORARY PASSTHROUGH.
//
// The intended engine is @imgly/background-removal (in-browser WASM), but it
// imports onnxruntime-web through package-"exports" subpaths (e.g.
// "onnxruntime-web/webgpu") that Metro's default resolver can't bundle. A static
// import here pulled that unresolvable graph into the whole web bundle via
// `@/capture` and broke every route (#76 web-smoke failure). Until the engine is
// wired properly — install onnxruntime-web, enable Metro package exports, and
// verify in a browser (tracked as #78) — web keeps the original image so captures
// still succeed and the review step falls back to "keep original".
//
// SECURITY (#125): @imgly/background-removal fetches its ONNX model + onnxruntime
// WASM at runtime from a third-party CDN (staticimgly.com). To stop a compromised
// CDN from delivering untrusted, silently-executed WASM, the fetch interceptor
// below is installed at module load so that ANY imgly asset request — local
// (public/bg-removal/) or CDN — is integrity-verified (SHA-256) before its bytes
// reach the library, fail-closed. When #78 wires the engine, it should load
// assets from the local, same-origin path via `createImglyConfig()` (see
// ./imglyAssets.ts and docs/bg-removal-assets.md); the SRI gate protects that
// local path too. The passthrough is untouched, so this is a no-op until the
// engine is live.
installImglySri();

export async function removeBackground(sourceUri: string): Promise<BackgroundRemovalResult> {
    return { uri: sourceUri, removed: false };
}
