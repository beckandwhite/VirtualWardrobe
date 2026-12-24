// Offline subprocess tests for scripts/fetch-bg-removal.mjs (#290).
//
// These exercise the REAL, unchanged production script from a disposable
// fixture layout: the script derives its repo root from its own file location,
// so a copy under <fixture>/scripts/ provisions into <fixture>/public/bg-removal
// and never touches the repository's own asset files. A Node --import preload
// replaces global fetch with a fake that serves the committed real
// resources.json (so the pinned keystone is genuinely exercised) plus synthetic
// chunk payloads; for the "selection proof" runs the preload additionally
// patches crypto.createHash INSIDE that isolated subprocess only, so
// multi-MB real chunk bytes are never needed. Integrity rejection is asserted
// separately with the unmocked hash implementation. No real CDN downloads.
//
// Run with: node --test tests/devops/fetch-bg-removal.test.mjs

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const SCRIPT_SRC = path.join(REPO_ROOT, 'scripts', 'fetch-bg-removal.mjs');
const MANIFEST_SRC = path.join(REPO_ROOT, 'public', 'bg-removal', 'resources.json');

// Mirrors the production script's always-required glue + the three model keys.
const ALWAYS_KEYS = [
    '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
    '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
    '/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm',
    '/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs',
];
const BARE_NAMES = ['isnet_quint8', 'isnet_fp16', 'isnet'];

// The committed real manifest: its keystone matches the production script's
// pinned RESOURCES_JSON_SHA256, and every chunk is content-addressed
// (hash === name) and unique across all keys.
const manifest = JSON.parse(fs.readFileSync(MANIFEST_SRC, 'utf8'));

// ── Test-only preload (written into each fixture, never used in production) ──
const PRELOAD_SOURCE = `
import fs from 'node:fs';
import crypto from 'node:crypto';

const manifestPath = process.env.FAKE_IMGLY_MANIFEST;
const logPath = process.env.FAKE_IMGLY_LOG;
const mockCrypto = process.env.FAKE_IMGLY_MOCK_CRYPTO === '1';
const tamperManifest = process.env.FAKE_IMGLY_TAMPER_MANIFEST === '1';

const manifestBuf = fs.readFileSync(manifestPath);
const manifest = JSON.parse(manifestBuf.toString('utf8'));
const chunkNames = new Set();
for (const info of Object.values(manifest)) {
  for (const chunk of info.chunks) chunkNames.add(chunk.name);
}

// Synthetic chunk payload: marker + the content-addressed name it should hash
// to. Under mockCrypto the patched createHash returns that embedded name, so
// the selection proof never needs multi-MB real chunk bytes.
const MARKER = 'IMGLY-FAKE-CHUNK::';

if (mockCrypto) {
  const realCreateHash = crypto.createHash.bind(crypto);
  crypto.createHash = (algo) => {
    const real = realCreateHash(algo);
    const parts = [];
    return {
      update(data) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        parts.push(buf);
        real.update(buf);
        return this;
      },
      digest(encoding) {
        const buf = Buffer.concat(parts);
        if (buf.subarray(0, MARKER.length).toString('utf8') === MARKER) {
          const name = buf.subarray(MARKER.length, MARKER.length + 64).toString('utf8');
          if (/^[0-9a-f]{64}$/.test(name)) {
            return encoding === 'hex' ? name : Buffer.from(name, 'utf8');
          }
        }
        // Fall through to the real hash (e.g. the resources.json keystone).
        return real.digest(encoding);
      },
    };
  };
}

function respond(buf) {
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => {
      const ab = new ArrayBuffer(buf.length);
      new Uint8Array(ab).set(buf);
      return ab;
    },
  };
}

globalThis.fetch = async (url) => {
  const u = String(url);
  fs.appendFileSync(logPath, u + '\\n');
  if (u.endsWith('/resources.json')) {
    if (tamperManifest) {
      // Flip the first byte ('{' -> '[') so the keystone hash cannot match.
      const tampered = Buffer.from(manifestBuf);
      tampered[0] = tampered[0] === 0x7b ? 0x5b : 0x7b;
      return respond(tampered);
    }
    return respond(manifestBuf);
  }
  const name = u.slice(u.lastIndexOf('/') + 1);
  if (!chunkNames.has(name)) {
    // The script may only request chunks the real manifest enumerates.
    return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
  }
  return respond(Buffer.from(MARKER + name + '\\n', 'utf8'));
};
`;

// ── Fixture + subprocess helpers ─────────────────────────────────────────────
const fixtures = [];
after(() => {
    for (const dir of fixtures) fs.rmSync(dir, { recursive: true, force: true });
});

function makeFixture() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-fetch-bg-removal-'));
    fixtures.push(dir);
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    // The production script, byte-for-byte, under the fixture's scripts/ so its
    // computed ROOT/DEST point inside the disposable tree.
    fs.copyFileSync(SCRIPT_SRC, path.join(dir, 'scripts', 'fetch-bg-removal.mjs'));
    fs.writeFileSync(path.join(dir, 'preload.mjs'), PRELOAD_SOURCE);
    return dir;
}

function expectedNames(modelKey) {
    const names = [];
    for (const key of [...ALWAYS_KEYS, modelKey]) {
        const info = manifest[key];
        assert.ok(info, `committed manifest has no entry for ${key}`);
        for (const chunk of info.chunks) names.push(chunk.name);
    }
    return names;
}

function provision(args = [], opts = {}) {
    const fixture = makeFixture();
    const logPath = path.join(fixture, 'fetches.log');
    const env = {
        ...process.env,
        FAKE_IMGLY_MANIFEST: MANIFEST_SRC,
        FAKE_IMGLY_LOG: logPath,
    };
    if (opts.mockCrypto) env.FAKE_IMGLY_MOCK_CRYPTO = '1';
    if (opts.tamperManifest) env.FAKE_IMGLY_TAMPER_MANIFEST = '1';
    const result = spawnSync(
        process.execPath,
        [
            '--import',
            path.join(fixture, 'preload.mjs'),
            path.join(fixture, 'scripts', 'fetch-bg-removal.mjs'),
            ...args,
        ],
        { encoding: 'utf8', env },
    );
    return {
        fixture,
        dest: path.join(fixture, 'public', 'bg-removal'),
        logPath,
        status: result.status,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
    };
}

// Basename of every URL the fake fetch served, in order (null = never fetched).
function fetchedBases(logPath) {
    if (!fs.existsSync(logPath)) return null;
    return fs
        .readFileSync(logPath, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((u) => u.slice(u.lastIndexOf('/') + 1));
}

// Assert a successful run provisioned exactly `modelKey`'s chunk set into the
// fixture, with unchanged FETCHED.sha256sum semantics.
function assertProvisioned(run, modelKey) {
    assert.equal(run.status, 0, run.stderr);
    const fetched = fetchedBases(run.logPath);
    assert.ok(Array.isArray(fetched), 'the fake fetch must have been exercised');
    assert.equal(fetched[0], 'resources.json', 'the manifest is fetched first');
    const expected = expectedNames(modelKey);
    assert.deepEqual(fetched.slice(1).sort(), [...expected].sort(), 'wrong chunk set fetched');
    assert.equal(new Set(fetched).size, fetched.length, 'no chunk may be fetched twice');

    const dest = run.dest;
    assert.ok(fs.existsSync(path.join(dest, 'resources.json')), 'manifest is vendored');
    assert.deepEqual(
        fs.readFileSync(path.join(dest, 'resources.json')),
        fs.readFileSync(MANIFEST_SRC),
        'the committed manifest bytes are vendored verbatim',
    );
    const sumPath = path.join(dest, 'FETCHED.sha256sum');
    assert.ok(fs.existsSync(sumPath), 'FETCHED.sha256sum is written');
    const sum = fs.readFileSync(sumPath, 'utf8');
    assert.ok(sum.includes(`(model=${modelKey})`), `FETCHED header records model=${modelKey}`);
    const lines = sum.split('\n').filter((l) => l !== '' && !l.startsWith('#'));
    assert.deepEqual(
        lines.map((l) => l.split('  ')[1]).sort(),
        [...expected].sort(),
        'FETCHED.sha256sum enumerates exactly the fetched chunks',
    );
    for (const name of expected) {
        assert.ok(fs.existsSync(path.join(dest, name)), `chunk file ${name} is vendored`);
    }
    assert.ok(run.stdout.includes(`(model=${modelKey})`), 'summary line records the model');
}

describe('fetch-bg-removal.mjs --model normalization', () => {
    for (const name of BARE_NAMES) {
        test(`--model=${name} provisions /models/${name} and nothing else`, () => {
            const run = provision([`--model=${name}`], { mockCrypto: true });
            assertProvisioned(run, `/models/${name}`);
        });
    }

    for (const name of BARE_NAMES) {
        test(`--model=/models/${name} (qualified alias) provisions /models/${name}`, () => {
            const run = provision([`--model=/models/${name}`], { mockCrypto: true });
            assertProvisioned(run, `/models/${name}`);
        });
    }

    test('no --model flag still selects quint8', () => {
        const run = provision([], { mockCrypto: true });
        assertProvisioned(run, '/models/isnet_quint8');
    });

    test('a bare fp16 request is not silently replaced by the quint8 default', () => {
        const fp16 = provision(['--model=isnet_fp16'], { mockCrypto: true });
        const quint8 = provision([], { mockCrypto: true });
        assert.equal(fp16.status, 0, fp16.stderr);
        assert.equal(quint8.status, 0, quint8.stderr);
        const fp16Names = new Set(fetchedBases(fp16.logPath));
        const quint8Names = new Set(fetchedBases(quint8.logPath));
        for (const n of expectedNames('/models/isnet_fp16')) {
            assert.ok(fp16Names.has(n), `fp16 run is missing its own chunk ${n}`);
        }
        for (const n of expectedNames('/models/isnet_quint8')) {
            assert.ok(quint8Names.has(n), `default run is missing its own chunk ${n}`);
        }
        // The two model chunk sets are disjoint in the real manifest, so any
        // quint8-only chunk leaking into the fp16 run proves a silent default.
        const fp16Set = new Set(expectedNames('/models/isnet_fp16'));
        const quint8Only = expectedNames('/models/isnet_quint8').filter((n) => !fp16Set.has(n));
        assert.ok(quint8Only.length > 0, 'fixture guard: quint8 must have exclusive chunks');
        for (const n of quint8Only) {
            assert.ok(!fp16Names.has(n), `quint8-only chunk ${n} leaked into the fp16 run`);
        }
        assert.notDeepEqual([...fp16Names].sort(), [...quint8Names].sort());
    });

    const INVALID = [
        'bogus',
        '', // --model= (empty)
        'ISNET_FP16', // case-sensitive
        'isnet_fp16 ', // trailing space
        '/models/bogus',
        '/models/',
        '/models/isnet_fp16/', // trailing slash
        'models/isnet', // missing leading slash
        '../isnet_fp16',
        '/models/../isnet_fp16', // path-like escape
        'isnet_fp16/../../etc',
        '/modelss/isnet_fp16',
    ];
    for (const value of INVALID) {
        test(`--model=${JSON.stringify(value)} exits 2 before any fetch or write`, () => {
            const run = provision([`--model=${value}`], { mockCrypto: true });
            assert.equal(run.status, 2, `expected exit 2 for ${JSON.stringify(value)}\n${run.stderr}`);
            assert.match(run.stderr, /unknown --model/);
            assert.equal(fetchedBases(run.logPath), null, 'no fetch may be attempted');
            assert.ok(
                !fs.existsSync(path.join(run.fixture, 'public')),
                'the asset destination must not be created',
            );
        });
    }

    test('chunk SRI mismatch exits nonzero with the unmocked hash', () => {
        // No crypto mock: the synthetic payload hashes to something that is not
        // its content-addressed name, so the real verification must reject it.
        const run = provision(['--model=isnet_fp16']);
        assert.notEqual(run.status, 0);
        assert.match(run.stderr, /SRI mismatch/);
        assert.ok(
            !fs.existsSync(path.join(run.dest, 'FETCHED.sha256sum')),
            'no integrity manifest on failure',
        );
        assert.ok(fs.existsSync(path.join(run.dest, 'resources.json')), 'manifest is vendored first');
    });

    test('a tampered manifest keystone is refused before any chunk fetch', () => {
        // mockCrypto stays on to prove it cannot mask a keystone failure: the
        // patched hash falls through to the real digest for non-synthetic input.
        const run = provision([], { tamperManifest: true, mockCrypto: true });
        assert.notEqual(run.status, 0);
        assert.match(run.stderr, /SRI mismatch/);
        assert.deepEqual(fetchedBases(run.logPath), ['resources.json'], 'only the manifest is fetched');
        assert.ok(
            !fs.existsSync(path.join(run.dest, 'resources.json')),
            'the untrusted manifest is never vendored',
        );
    });
});