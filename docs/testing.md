# Testing Guide

This project includes unit tests and a few validation scripts. The repository is in active development, so tests are focused on the stable core logic and local validation.

## Run the test suite

```bash
npm test
```

This executes Jest across the project.

## Coverage

### Run with coverage

```bash
npm test -- --coverage --runInBand
```

Or to see only the summary line:

```bash
npm test -- --coverage --runInBand 2>&1 | grep "^All files"
```

### Coverage denominator

The `collectCoverageFrom` config in `jest.config.mjs` sets the denominator to every
production TypeScript/TSX file under `src/`, `app/`, and `modules/`. Files that no
test imports are included as 0% entries so they cannot inflate the headline.

**Exclusions** (documented in `jest.config.mjs`):

| Pattern | Reason |
|---------|--------|
| `**/*.d.ts` | Ambient type declarations — no executable statements |

Platform variants (`*.web.ts`, `*.web.tsx`) remain in scope: they are production code
for the web target and their uncovered state should be visible, not hidden.
Native-language sources (Swift/Kotlin) are tracked via the separate native
verification workstream (issue #84).

### Thresholds

`coverageThreshold` in `jest.config.mjs` enforces minimums on the **full production
surface**. CI fails when any threshold regresses. The table below shows the initial
baseline (measured 2026-10-07) and the enforced threshold for each metric:

| Metric | Measured baseline | Enforced threshold |
|--------|------------------:|-------------------:|
| Statements | 40.03 % | 38 % |
| Branches | 49.74 % | 48 % |
| Functions | 38.73 % | 37 % |
| Lines | 45.44 % | 43 % |

Raise a threshold whenever it drifts more than a point or two below the current
measured value. Never lower it.

### CI coverage summary

The **"Jest tests and coverage"** GitHub Actions job appends a coverage table (all
four metrics, covered / total counts) to the workflow step summary for every push and
pull request.

## Type checking

```bash
npm run typecheck
```

This runs TypeScript without emitting build files and is useful for catching type issues early.

## Linting

```bash
npm run lint
```

This runs ESLint with the repo's warning threshold set to zero for errors or warnings.

## Formatting

```bash
npm run format
```

This formats source files and docs with Prettier.

## Pose smoke checks

The project contains helper scripts for the pose model path and web smoke checks.

### Check the pose model decision logic

```bash
npm run e2e:pose:check
```

This validates the legacy smoke harness's path-selection logic, not the app's
pose inference or browser rendering.

### Full pose smoke script

```bash
npm run e2e:pose
```

This legacy harness opens `/studio` and captures a screenshot. If Playwright
cannot be imported it skips the browser pass and runs its pure self-test.
Otherwise Chromium is required. A missing model selects the manual path rather
than skipping the browser. Status-wait timeouts are logged without failing, and
console errors are only counted: **exit 0 does not prove successful placement or
a healthy screen**. Use the web smoke below for regression validation.

### Web regression smoke

Install Chromium after installing project dependencies, then run:

```bash
npx playwright install chromium
npm run e2e:web:check
npm run e2e:web
```

On Linux, use `npx playwright install --with-deps chromium` to install the browser
and its OS dependencies. Playwright is already a project devDependency.

`e2e:web:check` is browser-free. The browser smoke checks first-run entry routing,
Wardrobe content, Studio status, Save & share, screenshot creation, Welcome
language choices, and Me feedback links. Missing required assertions and fatal
app errors fail the report; expected manual-fallback warnings and classified
resource-load failures are recorded separately. Reports are written to
`docs/screenshots/web-last-run.md` and `.json`, with `web-*.png` screenshots.
If Playwright cannot be imported, the harness emits a skipped report; that is
not a verified browser pass. Missing Chromium is a launch failure.

| Variable | Default | Smoke-harness behavior |
| --- | --- | --- |
| `MOVENET_MODEL_URL` | unset | Selects `auto` only when nonempty and the staged `public/pose/movenet-singlepose-lite/` directory is nonempty; otherwise selects `manual`. Applies to both smoke scripts. |
| `EXPO_WEB_PORT` | `8081` | Port of the Expo server started by `e2e:web`. |
| `EXPO_WEB_URL` | `http://localhost:<EXPO_WEB_PORT>` | Base URL visited by `e2e:web`; it does not suppress starting the local server. |

`MOVENET_MODEL_URL` selects the harness's expected path; it does **not** configure
the app model URL (`src/pose/modelUrl.ts`). For the model-absent CI path, leave it
unset and do not stage model bytes. For an auto-path investigation, first run
`npm run fetch:pose` and set it to `/pose/movenet-singlepose-lite/model.json`.

## Good local validation loop

For a typical development session, use:

```bash
npm run typecheck
npm run lint
npm test
```

Then run the app locally with:

```bash
npm run web
```

## QA summary

For a coverage assessment and a prioritized list of QA gaps, see [docs/testing-summary.md](testing-summary.md).

For execution-ready planning and implementation guidance for the next QA iteration, see [docs/qa-grooming-plan.md](qa-grooming-plan.md).

For the most immediate implementation-ready repository test plan, see [docs/qa-repository-test-plan.md](qa-repository-test-plan.md).

For the exact execution checklist to implement the first QA test sprint, see [docs/qa-repository-test-checklist.md](qa-repository-test-checklist.md).

For the next major UI-focused QA workstream, see [docs/qa-screen-test-plan.md](qa-screen-test-plan.md).

For the runtime pose and browser validation stream, see [docs/qa-pose-and-browser-test-plan.md](qa-pose-and-browser-test-plan.md).

For the consolidated next sprint queue, see [docs/qa-sprint-backlog.md](qa-sprint-backlog.md).

The project currently has a solid unit-test baseline, but the highest-value gaps are the repository/SQLite layer, screen-level flows, and pose fallback integration checks.

## Test areas in the repo

Current tests are organized under the [tests](../tests) folder and cover areas such as:

- wardrobe filtering
- catalog ingestion
- composer transforms and exports
- pose keypoint utilities
- localization strings

Additional checks and app-level verification are covered in the developer setup notes in [docs/dev-setup.md](dev-setup.md).
