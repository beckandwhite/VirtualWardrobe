# npm audit triage — high / critical advisories

**Issue:** [#124 — security(ci): triage and block npm audit high-severity advisories](https://github.com/beckandwhite/VirtualWardrobe/issues/124)
**Date:** 2026-11-29
**Status:** Triaged. CI gate is blocking on un-triaged high/critical; the only
surviving high/critical advisory is explicitly accepted below.

## Why this exists

`.github/workflows/ci.yml` previously ran `npm audit --audit-level=high` with
`continue-on-error: true` because the Expo / React Native / jest toolchain carries
transitive high-severity advisories whose only npm-suggested "fix" is a breaking
major bump. A non-blocking audit lets *real* vulnerabilities land unnoticed. This
change replaces the blind non-blocking step with a **triaged gate**: CI blocks on
any high/critical advisory that is **not** explicitly recorded in
`package.json` → `auditIgnore`, and passes when every surviving high/critical is
either fixed or has a dated, rationale-bearing `auditIgnore` entry.

## How the gate works

The CI step (`quality` job, "Audit deps: block untriaged high/critical") runs
`npm audit --json` and, for every vulnerability of severity `high` or `critical`,
resolves its root advisory id from the report's `via` entries:

- a `via` **object** carries the advisory `url` (e.g. `.../GHSA-mrhx-c7xc-m3w5`);
- a `via` **string** names another vulnerability node that is followed (a
  `visited` guard prevents cycles).

A high/critical vulnerability is **accepted** only if *every* root advisory id it
pulls in appears in `package.json` → `auditIgnore`. Any high/critical whose root
advisory is missing from that list fails the build. `--omit=dev` and `--ignore-ghsa`
were considered but are not used: the surviving highs live in the **production**
dependency chain (so `--omit=dev` does not exclude them), and `--ignore-ghsa` was
removed in npm 7. `auditIgnore` is the maintained allowlist.

To add a new acceptance, append an entry to `auditIgnore` with a dated rationale
and the GHSA id (see the schema and example in `package.json`); to re-triage an
accepted advisory once the toolchain moves, delete its entry — the gate will then
block until it is fixed or re-justified.

## Triaged advisory ledger

Root advisory ids are the GHSA references reported by `npm audit --json` (these
advisories have no assigned CVE; the GHSA id is the authoritative reference).

| # | Package (direct?) | Severity | Root GHSA / CWE | Fixed in | Fix non-breaking? | Disposition |
|---|---|---|---|---|---|---|
| 1 | `decode-uri-component` (transitive) | high | GHSA-qr28-fpjm-wq7f · CWE-400/407 (quadratic DoS on percent-encoded runs) | 0.5.1 | ✅ 0.2.2 → 0.5.1 (same 0.x line, stable single-function API) | **fix** — `overrides` |
| 2 | `query-string` (transitive) | high | (via `decode-uri-component`, #1) | 0.5.1 (transitively) | ✅ | **fix** — cleared by #1 |
| 3 | `expo-router` (direct) | high | (via `query-string` → `decode-uri-component`, #1) | 0.5.1 (transitively) | ✅ | **fix** — cleared by #1 |
| 4 | `decode-uri-component` (transitive) | moderate | GHSA-vcc3-ghjq-m6fr · CWE-400/405/407/1176 (exponential DoS, ≤0.4.2) | 0.5.1 | ✅ | **fix** — cleared by #1 |
| 5 | `@typescript-eslint/*` (dev, 5 pkgs) | moderate | GHSA-g3hv-75wg-m249 · CWE-405 (ReDoS via `minimatch`) | 8.74.0 / minimatch 11.0.9 | ✅ 8.70.0 → 8.74.0 (patch, dev-only) | **fix** — `npm audit fix` |
| 6 | `zod` (transitive) | high | GHSA-mrhx-c7xc-m3w5 · CWE-770 (memory exhaustion on oversized constrained collections), CVSS 7.5 | 4.6.6 | ❌ 3 → 4 is a breaking major | **accept** — `auditIgnore` |
| 7 | `@imgly/background-removal` (direct) | high | GHSA-mrhx-c7xc-m3w5 (via `zod`, #6) | @imgly 1.1.5 | ❌ major downgrade of a security-sensitive module | **accept** — `auditIgnore` (#6) |
| 8 | `minimatch` / `@expo/fingerprint` / `expo` (prod) | moderate | GHSA-g3hv-75wg-m249 · CWE-405 (ReDoS, ≥7.0.0 <11.0.1) | expo major (52.0.49 per npm) | ❌ requires an Expo SDK major | **accept/monitor** (below threshold) |

### Fixes applied (AC2)

- **`overrides: { "decode-uri-component": "0.5.1" }`** in `package.json`. Clears
  advisories #1–#4 (the `decode-uri-component` DoS family) and, transitively,
  `query-string` and `expo-router` (#2, #3). 0.5.1 is the latest release and is a
  non-breaking bump within the `0.x` line; `query-string@7.1.3` declares
  `decode-uri-component@^0.2.2`, which the override safely supersedes. The lockfile
  diff is confined to `decode-uri-component` (0.2.2 → 0.5.1) plus the dev-only
  `@typescript-eslint/*` bump and a nested `minimatch@11.0.9` — **no runtime
  dependency version is changed**.
- **`npm audit fix`** (non-breaking only) resolved the `@typescript-eslint/*`
  moderate cluster (#5) to 8.74.0 with `minimatch@11.0.9`.

Both were verified with `npm run typecheck`, `npm run lint`, and the full Jest
suite after each change (see Verification).

### Accepted (AC3) — `auditIgnore`

The two surviving high/critical advisories share one root,
**GHSA-mrhx-c7xc-m3w5** (`zod` memory exhaustion, fixed only in zod 4.6.6), and are
recorded in `package.json` → `auditIgnore` with a dated rationale:

- `zod` reaches us via `@imgly/background-removal@1.7.0`, which pins
  `zod: ^3.23.8`, and via `eslint-config-expo → zod-validation-error`. Forcing zod
  4.x is a breaking major that risks `@imgly`'s config validation; npm's only other
  suggestion is a downgrade to `@imgly/background-removal@1.1.5`, which is not viable.
  `zod` here validates only app/config objects, **not** untrusted network input, so
  real-world exploitability is low.
- `@imgly/background-removal` is high only *because* it depends on the vulnerable
  `zod`; accepting the root (#6) accepts the propagation (#7).

The surviving **moderate** `minimatch`/`@expo/fingerprint`/`expo` cluster (#8) is
below the high/critical blocking threshold and its only fix is an Expo SDK major, so
it is left to ride the next toolchain upgrade and is monitored here.

## Re-triage trigger

Re-open this triage when the Expo SDK (or `@imgly/background-removal`) advances to a
line that ships a `zod >= 4.6.6` within a non-breaking range. Then:

1. Bump the toolchain, run `npm audit fix`, re-run `npm run typecheck`/`lint`/`test`.
2. If `zod` is resolved, **delete** the GHSA-mrhx-c7xc-m3w5 entry from
   `auditIgnore` — the gate will block until it is genuinely clean.

## Verification (AC5)

Run on a clean `npm ci`:

- `npm run typecheck` → **exit 0**
- `npm run lint` → **exit 0**
- `npm test` (Jest) → **325 passed, 0 failed, 33 suites**
- CI gate (the triaged step) → **exit 0** with `GHSA-mrhx-c7xc-m3w5` allowlisted;
  verified to **exit 1** when the allowlist is emptied (the two high advisories are
  then reported as un-triaged), proving `continue-on-error: false` is meaningful.
