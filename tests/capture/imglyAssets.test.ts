/**
 * Unit tests for the @imgly/background-removal SRI hardening (issue #125).
 *
 * These run in the bare-node "logic" Jest project. The module under test is
 * web production code, so the tests exercise only its platform-agnostic surface
 * (the URL matcher, the keystone/content-addressed pin, the digest, the
 * fail-closed verify, and the fetch interceptor). No DOM is required: the
 * interceptor is driven by stubbing `globalThis.fetch`.
 */

import {
  isImglyAssetUrl,
  expectedHashFor,
  sha256Hex,
  verifyAsset,
  installImglySri,
  IMGLY_CDN_BASE,
  IMGLY_LOCAL_PATH,
  RESOURCES_JSON_SHA256,
} from '../../src/capture/imglyAssets';

// Well-known SHA-256 vectors (independent reference, no crypto module needed).
const SHA256_EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const SHA256_ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const HEX64 = (c: string): string => c.repeat(64);

// The module consumes a response only via `.clone()` + `.arrayBuffer()`. Build
// the fake response as a plain object so the test does not depend on the global
// `Response`/`BodyInit` typing, which resolves differently across the DOM and
// node lib configs. The original body stays intact after a clone, mirroring the
// real fetch the module wraps.
type BodyResp = {
  arrayBuffer(): Promise<ArrayBuffer>;
  clone(): Promise<BodyResp>;
};
type FetchFn = (input: unknown, init?: unknown) => Promise<BodyResp>;

function makeResponse(bytes: Uint8Array): BodyResp {
  const buffer = bytes.buffer as ArrayBuffer;
  const twin = (): BodyResp => ({
    arrayBuffer: async () => buffer,
    clone: async () => twin(),
  });
  return twin();
}

function setFetch(fn: FetchFn | undefined): void {
  (globalThis as unknown as { fetch?: FetchFn }).fetch = fn;
}

describe('imglyAssets SRI hardening (issue #125)', () => {
  // ─── URL matcher ────────────────────────────────────────────────────────────

  describe('isImglyAssetUrl', () => {
    it('matches the local vendored path', () => {
      expect(isImglyAssetUrl(`https://app.example.com${IMGLY_LOCAL_PATH}resources.json`)).toBe(true);
      expect(isImglyAssetUrl(`https://app.example.com${IMGLY_LOCAL_PATH}deadbeef`)).toBe(true);
    });

    it('matches the upstream CDN', () => {
      expect(isImglyAssetUrl(`${IMGLY_CDN_BASE}resources.json`)).toBe(true);
      expect(isImglyAssetUrl(`${IMGLY_CDN_BASE}${HEX64('a')}`)).toBe(true);
    });

    it('ignores unrelated URLs', () => {
      expect(isImglyAssetUrl('https://app.example.com/pose/movenet-singlepose-lite/model.json')).toBe(false);
      expect(isImglyAssetUrl('https://api.example.com/data')).toBe(false);
      expect(isImglyAssetUrl('file:///local/photos/photo.jpg')).toBe(false);
      expect(isImglyAssetUrl('not a url')).toBe(false);
    });
  });

  // ─── integrity pins ─────────────────────────────────────────────────────────

  describe('expectedHashFor', () => {
    it('pins resources.json to the keystone (local and CDN)', () => {
      expect(expectedHashFor(`https://app.example.com${IMGLY_LOCAL_PATH}resources.json`)).toBe(
        RESOURCES_JSON_SHA256,
      );
      expect(expectedHashFor(`${IMGLY_CDN_BASE}resources.json`)).toBe(RESOURCES_JSON_SHA256);
    });

    it('returns the content-addressed hash for a 64-hex chunk name', () => {
      const name = HEX64('7');
      expect(expectedHashFor(`https://app.example.com${IMGLY_LOCAL_PATH}${name}`)).toBe(name);
      expect(expectedHashFor(`${IMGLY_CDN_BASE}${name}`)).toBe(name);
    });

    it('returns null for unpinned or non-asset URLs', () => {
      expect(expectedHashFor('https://app.example.com/pose/foo.json')).toBeNull();
      expect(expectedHashFor(`https://app.example.com${IMGLY_LOCAL_PATH}not-a-hash.txt`)).toBeNull();
    });
  });

  // ─── digest ─────────────────────────────────────────────────────────────────

  describe('sha256Hex', () => {
    it('matches the well-known empty-string and "abc" vectors', async () => {
      expect(await sha256Hex(enc(''))).toBe(SHA256_EMPTY);
      expect(await sha256Hex(enc('abc'))).toBe(SHA256_ABC);
    });
  });

  // ─── verifyAsset (fail closed) ──────────────────────────────────────────────

  describe('verifyAsset', () => {
    it('passes when the bytes match the content-addressed name', async () => {
      const bytes = enc('the-good-chunk-bytes');
      const name = await sha256Hex(bytes);
      const url = `https://app.example.com${IMGLY_LOCAL_PATH}${name}`;
      await expect(verifyAsset(url, bytes)).resolves.toBeUndefined();
    });

    it('throws on a content-addressed mismatch', async () => {
      const bytes = enc('the-good-chunk-bytes');
      const url = `https://app.example.com${IMGLY_LOCAL_PATH}${HEX64('0')}`;
      await expect(verifyAsset(url, bytes)).rejects.toThrow(/SRI mismatch/);
    });

    it('rejects a tampered resources.json (keystone)', async () => {
      const url = `https://app.example.com${IMGLY_LOCAL_PATH}resources.json`;
      await expect(verifyAsset(url, enc('a tampered manifest'))).rejects.toThrow(/SRI mismatch/);
    });

    it('is a no-op for non-imgly URLs even when the bytes are arbitrary', async () => {
      await expect(
        verifyAsset('https://api.example.com/something', enc('whatever bytes at all')),
      ).resolves.toBeUndefined();
    });
  });

  // ─── fetch interceptor ──────────────────────────────────────────────────────

  describe('installImglySri', () => {
    let original: FetchFn | undefined;

    beforeEach(() => {
      original = (globalThis as unknown as { fetch?: FetchFn }).fetch;
    });

    afterEach(() => {
      setFetch(original);
    });

    it('is a no-op when there is no global fetch', () => {
      setFetch(undefined);
      expect(() => installImglySri()).not.toThrow();
      expect((globalThis as unknown as { fetch?: FetchFn }).fetch).toBeUndefined();
    });

    it('blocks a poisoned chunk and lets a matching chunk through', async () => {
      const good = enc('the-good-chunk-bytes');
      const goodUrl = `https://app.example.com${IMGLY_LOCAL_PATH}${await sha256Hex(good)}`;
      const badUrl = `https://app.example.com${IMGLY_LOCAL_PATH}${HEX64('c')}`;
      const calls: string[] = [];

      const fake: FetchFn = async (input) => {
        const url = typeof input === 'string' ? input : String(input);
        calls.push(url);
        if (url.endsWith(goodUrl.slice(IMGLY_LOCAL_PATH.length))) {
          return makeResponse(good);
        }
        // Wrong bytes for any content-addressed URL → must be blocked.
        return makeResponse(enc('poisoned-bytes'));
      };
      setFetch(fake);
      installImglySri();

      const okResp = await (globalThis as unknown as { fetch: FetchFn }).fetch(goodUrl);
      expect(new Uint8Array(await okResp.arrayBuffer())).toEqual(good);

      await expect(
        (globalThis as unknown as { fetch: FetchFn }).fetch(badUrl),
      ).rejects.toThrow(/SRI mismatch/);

      expect(calls).toEqual([goodUrl, badUrl]);
    });

    it('leaves non-imgly requests untouched', async () => {
      const body = enc('application-data');
      let calls = 0;
      const fake: FetchFn = async () => {
        calls += 1;
        return makeResponse(body);
      };
      setFetch(fake);
      installImglySri();

      const resp = await (globalThis as unknown as { fetch: FetchFn }).fetch('https://api.example.com/whatever');
      expect(calls).toBe(1);
      expect(new Uint8Array(await resp.arrayBuffer())).toEqual(body);
    });

    it('is idempotent — a second install does not double-wrap', async () => {
      let calls = 0;
      const fake: FetchFn = async () => {
        calls += 1;
        return makeResponse(enc('x'));
      };
      setFetch(fake);
      installImglySri();
      installImglySri();

      await (globalThis as unknown as { fetch: FetchFn }).fetch('https://api.example.com/whatever');
      expect(calls).toBe(1);
    });
  });
});
