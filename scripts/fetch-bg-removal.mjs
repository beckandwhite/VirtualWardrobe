// Vendor @imgly/background-removal@1.7.0 runtime assets into public/bg-removal/
// with per-asset Subresource Integrity (SRI) — security issue #125.
//
// The library fetches its ONNX model + onnxruntime-web WASM at runtime from a
// third-party CDN (https://staticimgly.com/...). This script downloads them ONCE
// into a local, same-origin path the app serves instead, and verifies EVERY file's
// SHA-256 (fail-closed) so a compromised or MITM'd CDN cannot poison the app.
//
// The layout is content-addressed: each chunk file is named by the SHA-256 of its
// own bytes, enumerated in `resources.json`. So integrity is just two pins:
//   - the SHA-256 of `resources.json` itself (the keystone, RESOURCES_JSON_SHA256), and
//   - for each chunk, that sha256(bytes) === the chunk's name.
//
// Heavy bytes are gitignored (see .gitignore); only the committed integrity
// manifest (SHA256SUMS) + the manifest copy (resources.json) are tracked.
//
// Idempotent. Usage:
//   npm run fetch:imgly                # onnxruntime glue + smallest model (isnet_quint8)
//   npm run fetch:imgly -- --model=isnet_fp16
//   npm run fetch:imgly -- --model=isnet
// --model also accepts the fully-qualified manifest keys (/models/<variant>) as a
// backward-compatible alias for the bare names above.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '1.7.0';
const CDN = `https://staticimgly.com/@imgly/background-removal-data/${VERSION}/dist/`;
const DEST = path.join(ROOT, 'public', 'bg-removal');

// Keystone: SHA-256 of the authoritative `resources.json`. If the CDN serves a
// different manifest the gate fails closed — we refuse to vendor untrusted bytes.
// Keep in sync with src/capture/imglyAssets.ts and public/bg-removal/SHA256SUMS.
const RESOURCES_JSON_SHA256 = '4e2a359d0436f1e55cb0e4e29a1c943f5d86d639ba4f4b5ea874a699b1f742d3';

// The onnxruntime-web glue is always required to run any model; the model variant
// is chosen (smallest functional first) to keep the download bounded.
const ALWAYS = [
    '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
    '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
    '/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm',
    '/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs',
];
const MODELS = ['/models/isnet_quint8', '/models/isnet_fp16', '/models/isnet'];
// --model accepts the bare variant name (isnet_quint8 | isnet_fp16 | isnet) or the
// fully-qualified manifest key (/models/<variant>, kept as a backward-compatible
// alias). Normalize to the manifest key once, then validate against the three-key
// allowlist: validation stays ahead of any filesystem/network work, and no
// path-like or arbitrary value can reach the fetch/manifest stage (#290).
const modelFlag = process.argv.find((a) => a.startsWith('--model='));
const rawModel = modelFlag ? modelFlag.slice('--model='.length) : 'isnet_quint8';
const model = `/models/${rawModel.startsWith('/models/') ? rawModel.slice('/models/'.length) : rawModel}`;
if (!MODELS.includes(model)) {
    console.error(
        `[fetch:imgly] unknown --model ${rawModel}; choose one of: ` +
            `${MODELS.map((k) => k.slice('/models/'.length)).join(', ')} (or their manifest keys)`,
    );
    process.exit(2);
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function get(url) {
    const fetchImpl = globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
        throw new Error('global fetch is unavailable (Node < 18); cannot vendor assets');
    }
    const res = await fetchImpl(url, { headers: { 'User-Agent': 'virtual-wardrobe-fetch-bg-removal/1.0' } });
    if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}

async function main() {
    fs.mkdirSync(DEST, { recursive: true });

    // 1. Fetch + verify the manifest first: nothing else is trusted until its
    //    keystone matches the pinned value.
    console.log(`[fetch:imgly] resources.json from ${CDN}`);
    const manifestBuf = await get(CDN + 'resources.json');
    const manifestHash = sha256(manifestBuf);
    if (manifestHash !== RESOURCES_JSON_SHA256) {
        throw new Error(
            `resources.json SRI mismatch: expected ${RESOURCES_JSON_SHA256}, got ${manifestHash}. ` +
                'Refusing to vendor an untrusted manifest.',
        );
    }
    fs.writeFileSync(path.join(DEST, 'resources.json'), manifestBuf);
    const manifest = JSON.parse(manifestBuf.toString('utf8'));
    console.log(`[fetch:imgly] manifest OK (sha256 ${manifestHash.slice(0, 12)}…)`);

    // 2. Vendor the onnxruntime glue + the chosen model, verifying each chunk.
    const toFetch = new Set([...ALWAYS, model]);
    let total = 0;
    let chunks = 0;
    for (const key of toFetch) {
        const info = manifest[key];
        if (!info) throw new Error(`manifest has no entry for ${key}`);
        for (const chunk of info.chunks) {
            const buf = await get(CDN + chunk.name);
            const got = sha256(buf);
            if (got !== chunk.hash) {
                throw new Error(
                    `chunk ${chunk.name} SRI mismatch: expected ${chunk.hash}, got ${got} (from ${key})`,
                );
            }
            fs.writeFileSync(path.join(DEST, chunk.name), buf);
            total += buf.length;
            chunks += 1;
        }
        console.log(
            `[fetch:imgly] ${key}: ${info.chunks.length} chunks verified (${(info.size / 1e6).toFixed(1)} MB)`,
        );
    }

    // 3. Write the integrity manifest for the vendored subset. The committed
    //    public/bg-removal/SHA256SUMS is the full, complete provenance reference;
    //    this records exactly what was fetched this run.
    const seen = new Set();
    const lines = [
        `# @imgly/background-removal@${VERSION} — vendored this run (model=${model})`,
        `# Re-verify with: cd public/bg-removal && sha256sum -c FETCHED.sha256sum`,
        '',
    ];
    for (const key of toFetch) {
        for (const c of manifest[key].chunks) {
            if (seen.has(c.name)) continue;
            seen.add(c.name);
            lines.push(`${c.hash}  ${c.name}`);
        }
    }
    fs.writeFileSync(path.join(DEST, 'FETCHED.sha256sum'), lines.join('\n') + '\n');

    console.log(
        `[fetch:imgly] vendored ${chunks} chunks (${(total / 1e6).toFixed(1)} MB) into ` +
            `public/bg-removal/ (model=${model}); SRI verified`,
    );
}

main().catch((e) => {
    console.error('[fetch:imgly] FAILED:', e.message);
    process.exit(1);
});
