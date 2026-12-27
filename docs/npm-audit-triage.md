# npm audit triage — high / critical advisories

**Issue:** [#124 — security(ci): triage and block npm audit high-severity advisories](https://github.com/beckandwhite/VirtualWardrobe/issues/124)
**Date:** 2026-11-29
**Status:** Triaged. **CI gate is GREEN.** The 2026-11-29 un-triaged
high/critical pair (`cross-spawn` critical, `ws` high) slipped past the
2026-11-29 triage and turned the gate RED; it was fixed on 2026-12-04 via a
non-breaking `npm audit fix` (ledger rows #9–#10). The only surviving
high/critical advisory — `zod` / `@imgly/background-removal`
(GHSA-mrhx-c7xc-m3w5) — remains explicitly accepted below.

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
`node scripts/audit-dependencies.mjs`, which spawns `npm audit --json` (argument
array, no shell) and, for every vulnerability of severity `high` or `critical`,
resolves its root advisory id from the report's `via` entries:

- a `via` **object** carries the advisory `url` (e.g. `.../GHSA-mrhx-c7xc-m3w5`),
  falling back to its numeric `source` id (`ghsa-source-<n>`);
- a `via` **string** names another vulnerability node that is followed (a
  `visited` guard prevents cycles).

A high/critical vulnerability is **accepted** only if *every* root advisory id it
pulls in appears in `package.json` → `auditIgnore`. Any high/critical whose root
advisory is missing from that list fails the build. `--omit=dev` and `--ignore-ghsa`
were considered but are not used: the surviving highs live in the **production**
dependency chain (so `--omit=dev` does not exclude them), and `--ignore-ghsa` was
removed in npm 7. `auditIgnore` is the maintained allowlist.

### Fail-closed scan handling (#271)

An unsuccessful scan is never treated as a clean one. The gate exits nonzero with
an `audit gate: SCAN FAILURE` diagnostic — before any allowlist decision — when:

- npm cannot be spawned, is terminated by a signal, exits without a status, or
  exits with any status other than `0` or `1` (`1` is npm's "vulnerabilities
  found" status and proceeds only with a valid report);
- stdout is empty/whitespace, not JSON, not a JSON object, or carries an npm
  `error` payload;
- `auditReportVersion` is not `2`, `vulnerabilities` is not an object map, or
  `metadata.vulnerabilities` lacks nonnegative integer `info`/`low`/`moderate`/
  `high`/`critical`/`total` counts;
- any vulnerability record has a missing/unknown `severity`, a missing/non-array
  `via`, an advisory entry with neither a URL identity nor a numeric `source`, or
  a `via` string that does not resolve to another record.

A high/critical record whose `via` chain yields no root identity (e.g. empty, or
a cycle with no advisory object) is reported as untriaged. Offline tests for every
process, schema and policy case live in
`tests/security/audit-dependencies.test.mjs` (`node --test`, run in CI before the
live gate); they use a fake `npm` on `PATH` and never contact the registry.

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
| 9 | `cross-spawn` (transitive — eslint, @expo/cli, jest→execa) | critical | GHSA-ghv9-86vm-4v8m · CWE-78 (cmd injection on Windows when spawning `.bat`); GHSA-m6qr-m48x-3xhh · CWE-88 (arg injection on Windows via backslash before a double-quote) | 7.1.2 | ✅ 7.0.6 → 7.1.2 (patch, dev/build tooling only) | **fix** — `npm audit fix` (non-breaking) |
| 10 | `ws` (transitive — metro, @react-native/dev-middleware, react-devtools-core, jsdom) | high | GHSA-37g9-w4hg-h9qr · CWE-400/770 (memory-exhaustion DoS via unbounded automatic pong responses), CVSS 7.5 | 8.23.1 / 7.5.14 | ✅ 8.21.3 → 8.23.1, 7.5.13 → 7.5.14 (patch, Metro dev server + jsdom test env only) | **fix** — `npm audit fix` (non-breaking) |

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
- **`npm audit fix` (2026-12-04 re-triage, closes #177)** — the `cross-spawn`
  critical (#9) and `ws` high (#10) advisories slipped past the 2026-11-29
  triage and turned the gate RED. A non-breaking `npm audit fix` (no `--force`,
  `package.json` **unchanged**) resolved them: `cross-spawn` 7.0.6 → 7.1.2 and
  `ws` 8.21.3 → 8.23.1 (plus nested `ws` 7.5.13 → 7.5.14). The same run swept
  in the non-breaking transitive companions `terser` 5.51.2 → 5.51.4,
  `node-forge` 1.4.3 → 1.4.4, and `babel-plugin-istanbul` 8.0.0 → 8.0.2 — all
  dev/build tooling below the high/critical threshold. The only high/critical
  `npm audit fix` will *not* apply without `--force` is `zod` (#6,
  GHSA-mrhx-c7xc-m3w5): its fix is a breaking major (an `@imgly/background-removal`
  downgrade to 1.1.5), so it stays accepted via `auditIgnore`. No runtime
  dependency version was changed.

Each change was verified with `npm run typecheck`, `npm run lint`, and the full
Jest suite after the change (see Verification).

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
- `npm test` (Jest) → **356 passed, 0 failed, 37 suites** (re-verified 2026-12-04)
- CI gate (the triaged step) → **exit 0** with `GHSA-mrhx-c7xc-m3w5` allowlisted;
  verified to **exit 1** when the allowlist is emptied (the two high advisories are
  then reported as un-triaged), proving `continue-on-error: false` is meaningful.
