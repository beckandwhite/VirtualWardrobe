// Offline regression tests for the auto-merge workflow (.github/workflows/automerge.yml).
//
// Issue #291: the workflow looked up successful CI for a PR head SHA, then called
// `gh pr merge` with only the PR number, so a push between the check and the merge
// could merge a revision whose CI was never verified. Both merge commands now pass
// `--match-head-commit "$head_sha"` so the server rejects a head mismatch.
//
// These tests extract the production workflow's single `run:` shell block from the
// YAML (never a copied implementation) and execute it with bash against a fake `gh`
// placed first on PATH. Constraints honoured throughout:
//   - no token, no GitHub API access, no real merge, no branch deletion;
//   - GH_TOKEN is an obvious dummy and the fake `gh` only reads a local scenario
//     file and logs invocations to a local JSONL file;
//   - jq is required (the workflow shell itself uses it); it is preinstalled on
//     GitHub-hosted ubuntu runners and asserted here before any scenario runs.
//
// Run with: node --test tests/devops/automerge.test.mjs

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as parseWorkflowYaml } from 'js-yaml';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflowPath = path.join(repoRoot, '.github', 'workflows', 'automerge.yml');

// Obvious, fake, 40-char hex SHAs. HEAD_C is a third revision used only by the
// workflow_run selection scenarios.
const HEAD_A = 'a'.repeat(40);
const HEAD_B = 'b'.repeat(40);
const HEAD_C = 'c'.repeat(40);

const FAKE_REPO = 'beckandwhite/VirtualWardrobe';

// ---------------------------------------------------------------------------
// Fake gh CLI
// ---------------------------------------------------------------------------
//
// Implements exactly the invocations the workflow shell makes:
//   gh api repos/<owner>/<repo>                       [--jq .allow_auto_merge]
//   gh api repos/<owner>/<repo>/pulls?state=open...   [--jq <filter>]
//   gh api repos/<owner>/<repo>/pulls/<n>
//   gh api repos/<owner>/<repo>/actions/workflows/ci.yml/runs?head_sha=...
//                                                      [--jq '.workflow_runs | max_by(.run_number)']
//   gh pr merge <n> [--auto] [--squash] [--delete-branch] [--match-head-commit <sha>]
//
// `gh api --jq` filtering is delegated to the same jq the workflow uses, so the
// test exercises real jq semantics rather than a reimplementation. A merge is
// "executed" only when the requested guard (if any) matches the simulated
// current head at merge time; otherwise it fails closed (exit 1), mirroring the
// server rejecting a head mismatch. `head_at_merge` in the scenario simulates a
// push that lands between the CI check and the merge. Anything else is logged
// as an unexpected invocation and fails loudly.

const FAKE_GH = String.raw`#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

function main() {
  const scenarioPath = process.env.AUTOMERGE_MOCK_SCENARIO;
  const logPath = process.env.AUTOMERGE_MOCK_LOG;
  if (!scenarioPath || !logPath) {
    process.stderr.write('fake gh: AUTOMERGE_MOCK_SCENARIO and AUTOMERGE_MOCK_LOG must be set\n');
    process.exitCode = 2;
    return;
  }

  const scenario = JSON.parse(fs.readFileSync(scenarioPath, 'utf8'));
  const argv = process.argv.slice(2);

  const log = (entry) => {
    fs.appendFileSync(logPath, JSON.stringify(entry) + '\n');
  };
  const fail = (message, code) => {
    process.stderr.write('fake gh: ' + message + '\n');
    process.exitCode = code;
  };
  const applyJq = (filter, json) => {
    try {
      return execFileSync('jq', [filter], { input: json, encoding: 'utf8' });
    } catch (e) {
      fail('jq filter failed: ' + filter + ' :: ' + (e.stderr || e.message), 2);
      return null;
    }
  };

  if (argv[0] === 'api') {
    const args = argv.slice(1);
    if (args.length === 0) {
      fail('api requires an endpoint', 2);
      return;
    }
    const endpoint = args[0];
    let jqFilter = null;
    for (let i = 1; i < args.length; i++) {
      if (args[i] === '--jq') {
        jqFilter = args[i + 1];
        if (!jqFilter) {
          fail('--jq requires a filter', 2);
          return;
        }
        i++;
      } else {
        fail('unexpected gh api argument: ' + args[i], 2);
        return;
      }
    }
    log({ cmd: 'api', endpoint, jq: jqFilter });

    const qIdx = endpoint.indexOf('?');
    const pathPart = qIdx === -1 ? endpoint : endpoint.slice(0, qIdx);
    const query = new URLSearchParams(qIdx === -1 ? '' : endpoint.slice(qIdx + 1));
    const segs = pathPart.split('/');
    if (segs[0] !== 'repos' || segs.length < 3) {
      fail('unsupported endpoint: ' + endpoint, 2);
      return;
    }
    const rest = segs.slice(3);

    let data;
    if (rest.length === 0) {
      data = { allow_auto_merge: scenario.allow_auto_merge === true };
    } else if (rest[0] === 'pulls' && rest.length === 1) {
      data = scenario.pulls;
    } else if (rest[0] === 'pulls' && rest.length === 2 && /^\d+$/.test(rest[1])) {
      const pr = scenario.pulls.find((p) => String(p.number) === rest[1]);
      if (!pr) {
        fail('no pull request ' + rest[1] + ' in scenario', 2);
        return;
      }
      data = pr;
    } else if (rest.join('/').startsWith('actions/workflows/ci.yml/runs')) {
      const wanted = query.get('head_sha');
      const runs = (scenario.ci_runs && scenario.ci_runs.workflow_runs) || [];
      data = { workflow_runs: wanted ? runs.filter((r) => r.head_sha === wanted) : runs };
    } else {
      fail('unsupported endpoint: ' + endpoint, 2);
      return;
    }

    const json = JSON.stringify(data);
    const output = jqFilter === null ? json : applyJq(jqFilter, json);
    if (output !== null) {
      process.stdout.write(output);
    }
    return;
  }

  if (argv[0] === 'pr' && argv[1] === 'merge') {
    const args = argv.slice(2);
    if (args.length === 0) {
      fail('pr merge requires a pull request number', 2);
      return;
    }
    const prNumber = args[0];
    const flags = {
      auto: false,
      squash: false,
      deleteBranch: false,
      admin: false,
      matchHeadCommit: null,
    };
    for (let i = 1; i < args.length; i++) {
      const a = args[i];
      if (a === '--auto') {
        flags.auto = true;
      } else if (a === '--squash') {
        flags.squash = true;
      } else if (a === '--delete-branch') {
        flags.deleteBranch = true;
      } else if (a === '--admin') {
        flags.admin = true;
      } else if (a === '--match-head-commit') {
        if (i + 1 >= args.length) {
          fail('--match-head-commit requires a value', 2);
          return;
        }
        i++;
        flags.matchHeadCommit = args[i];
      } else {
        fail('unexpected gh pr merge argument: ' + a, 2);
        return;
      }
    }

    const pr = scenario.pulls.find((p) => String(p.number) === String(prNumber));
    if (!pr) {
      fail('no pull request ' + prNumber + ' in scenario', 2);
      return;
    }

    // Simulate a push landing between the CI check and the merge: the server
    // now sees head_at_merge (when the scenario sets it) as the current head.
    const currentHead = scenario.head_at_merge ?? pr.head.sha;
    const guard = flags.matchHeadCommit;
    let executed = false;
    let rejection = null;
    if (guard !== null && guard !== currentHead) {
      rejection = 'merge rejected: expected head ' + guard +
        ' does not match current head ' + currentHead;
    } else {
      executed = true;
    }
    log({ cmd: 'pr-merge', prNumber: Number(prNumber), flags, currentHead, executed, rejection });
    if (rejection !== null) {
      process.stderr.write('fake gh: ' + rejection + '\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('merged\n');
    return;
  }

  log({ cmd: 'unexpected', argv });
  fail('unsupported gh invocation: ' + argv.join(' '), 2);
}

main();
`;

// ---------------------------------------------------------------------------
// Production script extraction
// ---------------------------------------------------------------------------

function extractProductionScript() {
  const raw = fs.readFileSync(workflowPath, 'utf8');
  const doc = parseWorkflowYaml(raw);
  assert.ok(doc && typeof doc === 'object', 'automerge.yml did not parse as a YAML mapping');
  const runSteps = [];
  for (const [jobName, job] of Object.entries(doc.jobs || {})) {
    for (const step of job.steps || []) {
      if (typeof step.run === 'string' && step.run.trim() !== '') {
        runSteps.push({ jobName, step });
      }
    }
  }
  assert.equal(
    runSteps.length,
    1,
    'expected exactly one step with a run block across all jobs of automerge.yml, found ' +
      runSteps.length,
  );
  assert.equal(
    runSteps[0].jobName,
    'enable-auto-merge',
    'the run block must live in the enable-auto-merge job',
  );
  const script = runSteps[0].step.run;
  assert.match(script, /^set -euo pipefail/, 'the run block must fail fast on any error');
  assert.ok(script.includes('gh pr merge'), 'the run block must contain the merge commands');
  assert.ok(
    !script.includes('--admin'),
    'the workflow must never bypass merge requirements with --admin',
  );
  return script;
}

const PRODUCTION_SCRIPT = extractProductionScript();

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

const tempDirs = [];
after(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function prEvent(number) {
  return { pull_request: { number } };
}

function prFixture(overrides = {}) {
  return {
    number: 42,
    state: 'open',
    draft: false,
    user: { login: 'beckandwhite' },
    labels: [{ name: 'autonomous-pr' }],
    head: { sha: HEAD_A },
    auto_merge: null,
    ...overrides,
  };
}

function scenarioFixture(overrides = {}) {
  return {
    repo: FAKE_REPO,
    allow_auto_merge: false,
    pulls: [prFixture()],
    ci_runs: {
      workflow_runs: [
        { run_number: 7, status: 'completed', conclusion: 'success', head_sha: HEAD_A },
      ],
    },
    ...overrides,
  };
}

function readLog(logPath) {
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

function runWorkflow({ scenario, eventName, event }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-automerge-'));
  tempDirs.push(dir);
  const binDir = path.join(dir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const scenarioPath = path.join(dir, 'scenario.json');
  const logPath = path.join(dir, 'gh-calls.jsonl');
  const eventPath = path.join(dir, 'event.json');
  fs.writeFileSync(scenarioPath, JSON.stringify(scenario));
  fs.writeFileSync(eventPath, JSON.stringify(event));
  const ghPath = path.join(binDir, 'gh');
  fs.writeFileSync(ghPath, FAKE_GH);
  fs.chmodSync(ghPath, 0o755);

  const result = spawnSync('bash', ['-c', PRODUCTION_SCRIPT], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      // The fake gh must win any PATH lookup over a real gh.
      PATH: binDir + path.delimiter + (process.env.PATH || ''),
      GITHUB_EVENT_NAME: eventName,
      GITHUB_EVENT_PATH: eventPath,
      GH_TOKEN: 'fake-token-for-tests',
      GH_REPO: scenario.repo,
      AUTOMERGE_MOCK_SCENARIO: scenarioPath,
      AUTOMERGE_MOCK_LOG: logPath,
      HOME: dir,
    },
  });

  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    entries: readLog(logPath),
  };
}

function runPRScenario(scenario, number = 42) {
  return runWorkflow({ scenario, eventName: 'pull_request_target', event: prEvent(number) });
}

function runWorkflowRunScenario(scenario, eventHeadSha) {
  return runWorkflow({
    scenario,
    eventName: 'workflow_run',
    event: { workflow_run: { head_sha: eventHeadSha } },
  });
}

const mergeCalls = (entries) => entries.filter((e) => e.cmd === 'pr-merge');
const apiCalls = (entries) => entries.filter((e) => e.cmd === 'api');
const ciLookups = (entries) =>
  apiCalls(entries).filter((e) => e.endpoint.includes('actions/workflows/ci.yml/runs'));

function headShaOfCiLookup(endpoint) {
  const query = endpoint.slice(endpoint.indexOf('?') + 1);
  return new URLSearchParams(query).get('head_sha');
}

function assertNoMerges(result, what) {
  assert.equal(result.status, 0, what + ': workflow should exit 0, got ' + result.status);
  assert.deepEqual(
    mergeCalls(result.entries),
    [],
    what + ': expected zero gh pr merge invocations',
  );
  assert.deepEqual(
    result.entries.filter((e) => e.cmd === 'unexpected'),
    [],
    what + ': no unexpected gh invocations',
  );
}

// ---------------------------------------------------------------------------
// Environment and extraction sanity
// ---------------------------------------------------------------------------

test('environment: bash and jq are available', () => {
  const bash = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' });
  assert.equal(bash.status, 0, 'bash is required to execute the workflow shell block');
  const jq = spawnSync('jq', ['--version'], { encoding: 'utf8' });
  assert.equal(
    jq.status,
    0,
    'jq is required by the workflow shell block and the fake gh (preinstalled on ' +
      'GitHub-hosted ubuntu runners)',
  );
});

test('extraction: automerge.yml exposes exactly one production run block', () => {
  assert.ok(PRODUCTION_SCRIPT.length > 0);
  // Both merge commands must carry the head guard (AC1); the behavioural tests
  // below prove it, this pins the text so a regression is obvious locally.
  const mergeLines = PRODUCTION_SCRIPT.split('\n').filter((l) => l.includes('gh pr merge'));
  assert.equal(mergeLines.length, 2, 'expected both the --auto and direct merge commands');
  for (const line of mergeLines) {
    assert.match(line, /--match-head-commit "\$head_sha"/);
  }
});

// ---------------------------------------------------------------------------
// AC1: eligible merges are bound to the revision whose CI passed
// ---------------------------------------------------------------------------

test('auto-merge mode: unchanged head merges with --auto bound to the checked revision', () => {
  const scenario = scenarioFixture({ allow_auto_merge: true });
  const result = runPRScenario(scenario);
  assert.equal(result.status, 0, 'stderr: ' + result.stderr);

  const merges = mergeCalls(result.entries);
  assert.equal(merges.length, 1);
  assert.equal(merges[0].flags.auto, true);
  assert.equal(merges[0].flags.squash, true);
  assert.equal(merges[0].flags.deleteBranch, true);
  assert.equal(merges[0].flags.admin, false);
  assert.equal(merges[0].flags.matchHeadCommit, HEAD_A);
  assert.equal(merges[0].executed, true);

  // The guard must be the very revision whose successful CI was looked up.
  const ci = ciLookups(result.entries);
  assert.equal(ci.length, 1);
  assert.equal(headShaOfCiLookup(ci[0].endpoint), HEAD_A);
  assert.equal(merges[0].flags.matchHeadCommit, headShaOfCiLookup(ci[0].endpoint));
});

test('direct mode: unchanged head merges without --auto bound to the checked revision', () => {
  const scenario = scenarioFixture({ allow_auto_merge: false });
  const result = runPRScenario(scenario);
  assert.equal(result.status, 0, 'stderr: ' + result.stderr);

  const merges = mergeCalls(result.entries);
  assert.equal(merges.length, 1);
  assert.equal(merges[0].flags.auto, false);
  assert.equal(merges[0].flags.squash, true);
  assert.equal(merges[0].flags.deleteBranch, true);
  assert.equal(merges[0].flags.admin, false);
  assert.equal(merges[0].flags.matchHeadCommit, HEAD_A);
  assert.equal(merges[0].executed, true);

  const ci = ciLookups(result.entries);
  assert.equal(ci.length, 1);
  assert.equal(merges[0].flags.matchHeadCommit, headShaOfCiLookup(ci[0].endpoint));
});

// ---------------------------------------------------------------------------
// AC2: head changes fail closed in both modes, on both event paths
// ---------------------------------------------------------------------------

function assertHeadChangeFailsClosed(result, what) {
  assert.notEqual(result.status, 0, what + ': a head mismatch must fail the workflow');
  const merges = mergeCalls(result.entries);
  assert.equal(
    merges.length,
    1,
    what + ': exactly one merge attempt — no retry without the guard',
  );
  assert.equal(merges[0].executed, false, what + ': the mismatched merge must not execute');
  assert.equal(merges[0].flags.matchHeadCommit, HEAD_A);
  assert.equal(merges[0].currentHead, HEAD_B);
  assert.equal(merges[0].flags.admin, false, what + ': no --admin bypass');
  // No refresh-and-merge of the new SHA using old CI: the only CI lookup is for
  // the originally checked head, and nothing else is invoked afterwards.
  assert.deepEqual(
    ciLookups(result.entries).map((c) => headShaOfCiLookup(c.endpoint)),
    [HEAD_A],
    what + ': CI must not be re-checked or merged for the new head',
  );
  assert.deepEqual(
    result.entries.filter((e) => e.cmd === 'unexpected'),
    [],
    what + ': no unexpected gh invocations',
  );
}

test('auto-merge mode: a head change between CI check and merge fails closed', () => {
  const scenario = scenarioFixture({ allow_auto_merge: true, head_at_merge: HEAD_B });
  assertHeadChangeFailsClosed(runPRScenario(scenario), 'auto-merge mode');
});

test('direct mode: a head change between CI check and merge fails closed', () => {
  const scenario = scenarioFixture({ allow_auto_merge: false, head_at_merge: HEAD_B });
  assertHeadChangeFailsClosed(runPRScenario(scenario), 'direct mode');
});

test('workflow_run mode: a head change between CI check and merge fails closed', () => {
  const scenario = scenarioFixture({ allow_auto_merge: true, head_at_merge: HEAD_B });
  assertHeadChangeFailsClosed(runWorkflowRunScenario(scenario, HEAD_A), 'workflow_run mode');
});

// ---------------------------------------------------------------------------
// AC4: incomplete/failed/missing CI, draft/closed PRs, ineligible
// labels/authors, and already-enabled auto-merge never invoke a merge
// ---------------------------------------------------------------------------

test('CI still in progress: no merge is invoked', () => {
  const scenario = scenarioFixture({
    ci_runs: {
      workflow_runs: [{ run_number: 8, status: 'in_progress', conclusion: null, head_sha: HEAD_A }],
    },
  });
  assertNoMerges(runPRScenario(scenario), 'CI in progress');
});

test('CI failed: no merge is invoked', () => {
  const scenario = scenarioFixture({
    ci_runs: {
      workflow_runs: [{ run_number: 8, status: 'completed', conclusion: 'failure', head_sha: HEAD_A }],
    },
  });
  assertNoMerges(runPRScenario(scenario), 'CI failed');
});

test('CI missing for the head: no merge is invoked', () => {
  const scenario = scenarioFixture({ ci_runs: { workflow_runs: [] } });
  assertNoMerges(runPRScenario(scenario), 'CI missing');
});

test('draft PR: no merge is invoked', () => {
  const scenario = scenarioFixture({ pulls: [prFixture({ draft: true })] });
  assertNoMerges(runPRScenario(scenario), 'draft PR');
});

test('closed PR: no merge is invoked', () => {
  const scenario = scenarioFixture({ pulls: [prFixture({ state: 'closed' })] });
  assertNoMerges(runPRScenario(scenario), 'closed PR');
});

test('ineligible PR (no eligible label, human author): no merge is invoked', () => {
  const scenario = scenarioFixture({
    pulls: [prFixture({ labels: [], user: { login: 'beckandwhite' } })],
  });
  assertNoMerges(runPRScenario(scenario), 'ineligible PR');
});

test('PR with auto-merge already enabled: no merge is invoked', () => {
  const scenario = scenarioFixture({
    pulls: [prFixture({ auto_merge: { enabledAt: '2026-12-01T00:00:00Z' } })],
  });
  assertNoMerges(runPRScenario(scenario), 'auto-merge already enabled');
});

// ---------------------------------------------------------------------------
// AC4: existing autonomous/Dependabot/Renovate eligibility is preserved
// ---------------------------------------------------------------------------

test('dependabot PRs are eligible without any label', () => {
  const scenario = scenarioFixture({
    pulls: [prFixture({ user: { login: 'dependabot[bot]' }, labels: [] })],
  });
  const result = runPRScenario(scenario);
  assert.equal(result.status, 0, 'stderr: ' + result.stderr);
  const merges = mergeCalls(result.entries);
  assert.equal(merges.length, 1);
  assert.equal(merges[0].executed, true);
  assert.equal(merges[0].flags.matchHeadCommit, HEAD_A);
});

test('renovate PRs are eligible only with the automerge label', () => {
  for (const author of ['renovate[bot]', 'app/renovate']) {
    const withLabel = runPRScenario(
      scenarioFixture({
        pulls: [prFixture({ user: { login: author }, labels: [{ name: 'automerge' }] })],
      }),
    );
    assert.equal(withLabel.status, 0, author + ' with automerge label should merge');
    assert.equal(mergeCalls(withLabel.entries).length, 1, author + ' should invoke one merge');
    assert.equal(mergeCalls(withLabel.entries)[0].executed, true);
    assert.equal(
      mergeCalls(withLabel.entries)[0].flags.matchHeadCommit,
      HEAD_A,
      author + ' merge must be head-guarded',
    );

    const withoutLabel = runPRScenario(
      scenarioFixture({
        pulls: [prFixture({ user: { login: author }, labels: [] })],
      }),
    );
    assert.equal(withoutLabel.status, 0, author + ' without the label is a no-op');
    assert.deepEqual(mergeCalls(withoutLabel.entries), [], author + ' must not merge');
  }
});

// ---------------------------------------------------------------------------
// AC3: workflow_run selection path
// ---------------------------------------------------------------------------

test('workflow_run: only open PRs matching the event head sha are processed', () => {
  const scenario = scenarioFixture({
    allow_auto_merge: true,
    pulls: [
      prFixture({ number: 42, head: { sha: HEAD_A } }),
      prFixture({ number: 43, head: { sha: HEAD_C } }),
    ],
    ci_runs: {
      workflow_runs: [
        { run_number: 9, status: 'completed', conclusion: 'success', head_sha: HEAD_A },
        { run_number: 9, status: 'completed', conclusion: 'success', head_sha: HEAD_C },
      ],
    },
  });
  const result = runWorkflowRunScenario(scenario, HEAD_A);
  assert.equal(result.status, 0, 'stderr: ' + result.stderr);
  const merges = mergeCalls(result.entries);
  assert.equal(merges.length, 1, 'only the PR whose head matches the event sha is merged');
  assert.equal(merges[0].prNumber, 42);
  assert.equal(merges[0].flags.matchHeadCommit, HEAD_A);
  assert.equal(merges[0].executed, true);
});

test('workflow_run: no open PR matches the event head sha, so nothing merges', () => {
  const scenario = scenarioFixture({ pulls: [prFixture({ head: { sha: HEAD_A } })] });
  const result = runWorkflowRunScenario(scenario, HEAD_C);
  assertNoMerges(result, 'workflow_run with no matching PR');
});

test('workflow_run: multiple eligible PRs each get a head-guarded merge', () => {
  const scenario = scenarioFixture({
    allow_auto_merge: true,
    pulls: [prFixture({ number: 42 }), prFixture({ number: 43 })],
  });
  const result = runWorkflowRunScenario(scenario, HEAD_A);
  assert.equal(result.status, 0, 'stderr: ' + result.stderr);
  const merges = mergeCalls(result.entries);
  assert.equal(merges.length, 2);
  assert.deepEqual(
    merges.map((m) => m.prNumber).sort(),
    [42, 43],
  );
  for (const m of merges) {
    assert.equal(m.executed, true);
    assert.equal(m.flags.matchHeadCommit, HEAD_A);
    assert.equal(m.flags.admin, false);
  }
});