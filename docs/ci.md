# Continuous integration

The hosted CI workflow is [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
It runs on pushes and pull requests targeting `main` with Ubuntu 26.04 and
Node.js 22.x.

## Checks

The `Quality and dependency security` job installs with `npm ci`, then runs:

```text
npm run typecheck
npm run lint
```

It also exports the iOS JavaScript bundle to check that TensorFlow is excluded,
then runs a triaged dependency-security gate using `npm audit --json`. The gate
resolves root advisory IDs and rejects untriaged high/critical advisories;
accepted IDs and dated rationales live in `package.json` → `auditIgnore`.
See [npm-audit-triage.md](npm-audit-triage.md). A raw `npm audit --audit-level=high`
is not equivalent: it also reports explicitly accepted advisories.

The `Jest tests and coverage` job performs a clean install and runs Jest with
coverage in-band. It publishes `jest-results-and-coverage`, containing the
machine-readable Jest JSON result and the `coverage/` directory. The job also
writes a short pass/fail summary to the Actions run summary. Test failures
remain job failures; artifact upload is configured to run after failures so
diagnostics are still available.

The `Web smoke (Playwright)` job runs `npm run e2e:web:check`, installs Chromium,
and runs `npm run e2e:web` on the model-absent manual-fallback path. It uploads
the Markdown/JSON reports and screenshots as `web-smoke`, including after
failures. Both test artifact sets have a 14-day retention period.

`CodeQL` scans JavaScript/TypeScript on pushes and pull requests. `Dependency
review` runs only for pull requests and blocks newly introduced high or
critical dependency vulnerabilities when the repository plan supports the
GitHub action.

## Required check

After the first successful run, configure branch protection or a ruleset for
`main` and require these checks before merging:

- `Quality and dependency security`
- `Jest tests and coverage`
- `Web smoke (Playwright)`
- `CodeQL`
- `Dependency review` for pull requests, if enabled for the repository plan

Keep the exact check names from the Actions run. To rerun, open the failed
workflow run and choose **Re-run failed jobs**. To inspect diagnostics, open
the run summary first, then download `jest-results-and-coverage` from the
Artifacts section.

## Autonomous PR auto-merge

[`.github/workflows/automerge.yml`](../.github/workflows/automerge.yml) handles
non-draft PRs labeled `autonomous-pr`, Dependabot PRs, and Renovate PRs labeled
`automerge`. It waits for the latest pull-request **CI workflow run for the
current head SHA** to complete successfully, not just the quality and Jest jobs.
It then enables GitHub native squash auto-merge when available, or performs the
workflow's squash-merge fallback when the repository does not expose auto-merge.
GitHub merge requirements still apply; workers must not merge their own PRs.

## Failure diagnosis

- Install or setup failure: inspect the `Set up Node.js` or `Install dependencies`
  step; this is CI infrastructure rather than a product test failure.
- Typecheck or lint failure: reproduce the named command locally with Node.js
  22.x and a clean `npm ci` install. For an audit failure, inspect the triaged
  gate output and `auditIgnore`; use `npm audit --json` to inspect advisories.
- Jest failure: open the test step log, then download the artifact for the
  JSON result and coverage details.
- Web smoke failure: inspect the browser step log and the `web-smoke` reports
  and screenshots; reproduce with `npm run e2e:web` after installing Chromium.
- CodeQL or dependency review failure: inspect the action's security finding;
  dependency review is limited to changes introduced by the pull request.

## Repository security settings

Secret scanning and push protection are repository settings, not workflow YAML.
Enable and verify them under **Settings > Code security and analysis**. The
workflow cannot enable these settings without administrator permissions; their
state must be checked in the GitHub repository UI.

---

## Local Audit Tooling (SAST & Secret Scanning)

This repository uses two static analysis tools for local security auditing:

1. **semgrep** – Static Application Security Testing (SAST) for JavaScript/TypeScript codebases. Runs pattern-based vulnerability detection on source files.
2. **gitleaks** – Detects accidentally committed secrets in git history by scanning `.git` metadata.

### Bootstrap Script

Use the provided bootstrap script to install and verify all required audit tools:

```bash
# Verify all tools are installed (exits non-zero if any are missing)
./scripts/bootstrap-audit-tools.sh --check

# Install missing tools interactively
./scripts/bootstrap-audit-tools.sh
```

The `--check` mode exits successfully when both `semgrep` and `gitleaks` are available; otherwise it lists which tools are missing and exits with a failure code.

### Platform Support

This bootstrap script targets macOS (Homebrew). For other platforms, adjust the installation commands accordingly (e.g., semgrep via pipx or npx, gitleaks via pipx).

### Python Tools N/A

Python-specific security tools (`bandit`, `pip-audit`, `pip-licenses`, `safety`) are **not applicable** to this TypeScript/Expo codebase and are not installed by this script. They should not be used here.

### CI vs Local Auditing

While CI runs CodeQL, dependency review, and the triaged `npm audit --json` gate, these checks:
- Do not scan git history for committed secrets (gitleaks gap)
- Do not run local SAST patterns on all code (semgrep gap)

For exhaustive local auditing before audits or major refactors, run:

```bash
# Scan current code + git history for potential secrets
./scripts/bootstrap-audit-tools.sh --check && gitleaks detect --source=.

# Run any custom semgrep rules or platform policies
./scripts/bootstrap-audit-tools.sh --check && semgrep scan
```

### References

- [semgrep documentation](https://semgrep.dev/)
- [gitleaks GitHub repository](https://github.com/gitleaks/gitleaks)
- [OWASP Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
