// Offline tests for scripts/audit-dependencies.mjs (#271).
//
// Unit cases drive the exported report evaluator and the injectable
// process-result runner with in-memory fixtures. The CLI cases run the real
// script as a subprocess from a disposable fixture directory (its own
// package.json allowlist) with a fake `npm` first on PATH, so no registry is
// contacted and no repository dependency or allowlist is touched.
//
// Run with: node --test tests/security/audit-dependencies.test.mjs

import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { fileURLToPath } from 'node:url';

import { evaluateAuditReport, evaluateAuditProcess } from '../../scripts/audit-dependencies.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '..', '..', 'scripts', 'audit-dependencies.mjs');

const ALLOWED = 'GHSA-aaaa-aaaa-aaaa';
const OTHER = 'GHSA-bbbb-bbbb-bbbb';
const ALLOW = [ALLOWED];

const adv = (id, extra = {}) => ({ source: 1, url: 'https://github.com/advisories/' + id, ...extra });

function counts(overrides = {}) {
  return { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0, ...overrides };
}

function report(vulnerabilities = {}, extra = {}) {
  return JSON.stringify({
    auditReportVersion: 2,
    vulnerabilities,
    metadata: { vulnerabilities: counts() },
    ...extra,
  });
}

const vuln = (severity, via) => ({ name: 'x', severity, via, effects: [], range: '*', nodes: [], fixAvailable: false });

function assertScanFailure(res) {
  assert.equal(res.exitCode, 1);
  assert.match(res.lines.join('\n'), /SCAN FAILURE/);
}

function assertPolicyFailure(res) {
  assert.equal(res.exitCode, 1);
  const out = res.lines.join('\n');
  assert.doesNotMatch(out, /SCAN FAILURE/);
  assert.match(out, /UNTRIAGED/);
  return out;
}

const ok = (stdout, status = 0) => ({ status, signal: null, stdout, stderr: '' });

describe('process outcome', () => {
  test('spawn error fails closed', () => {
    assertScanFailure(evaluateAuditProcess({ error: new Error('spawn npm ENOENT'), status: null, signal: null, stdout: '' }, ALLOW));
  });
  test('termination by signal fails closed', () => {
    assertScanFailure(evaluateAuditProcess({ status: null, signal: 'SIGKILL', stdout: report() }, ALLOW));
  });
  test('missing status fails closed', () => {
    assertScanFailure(evaluateAuditProcess({ signal: null, stdout: report() }, ALLOW));
    assertScanFailure(evaluateAuditProcess({ status: null, signal: null, stdout: report() }, ALLOW));
  });
  test('missing process result fails closed', () => {
    assertScanFailure(evaluateAuditProcess(undefined, ALLOW));
  });
  for (const status of [2, 127, -1, 255]) {
    test('unexpected status ' + status + ' fails closed even with a valid report', () => {
      assertScanFailure(evaluateAuditProcess(ok(report(), status), ALLOW));
    });
  }
  test('status 0 with a valid empty report passes', () => {
    assert.equal(evaluateAuditProcess(ok(report(), 0), ALLOW).exitCode, 0);
  });
  test('status 1 with a valid advisory report proceeds to policy', () => {
    const stdout = report({ a: vuln('moderate', [adv(OTHER)]) });
    assert.equal(evaluateAuditProcess(ok(stdout, 1), ALLOW).exitCode, 0);
    const blocked = report({ a: vuln('high', [adv(OTHER)]) });
    assertPolicyFailure(evaluateAuditProcess(ok(blocked, 1), ALLOW));
  });
  test('status 1 with empty or error stdout fails closed', () => {
    assertScanFailure(evaluateAuditProcess(ok('', 1), ALLOW));
    assertScanFailure(evaluateAuditProcess(ok('{"error":{"code":"ENOAUDIT","summary":"x"}}', 1), ALLOW));
  });
  test('Buffer stdout is decoded', () => {
    assert.equal(evaluateAuditProcess(ok(Buffer.from(report())), ALLOW).exitCode, 0);
  });
});

describe('report schema', () => {
  const bad = {
    'empty stdout': '',
    'whitespace-only stdout': ' \n\t ',
    'invalid JSON': '{not json',
    null: 'null',
    array: '[]',
    'empty object': '{}',
    'npm error payload': JSON.stringify({ error: { code: 'ENOAUDIT', summary: 'registry audit unavailable' } }),
    'error payload alongside a report': report({}, { error: { code: 'E500' } }),
    'non-object error payload': report({}, { error: 'boom' }),
    'missing auditReportVersion': JSON.stringify({ vulnerabilities: {}, metadata: { vulnerabilities: counts() } }),
    'unsupported auditReportVersion': report({}, { auditReportVersion: 1 }),
    'string auditReportVersion': report({}, { auditReportVersion: '2' }),
    'missing vulnerabilities': JSON.stringify({ auditReportVersion: 2, metadata: { vulnerabilities: counts() } }),
    'array vulnerabilities': report([]),
    'non-object vulnerabilities': report('nope'),
    'null vulnerabilities': report(null),
    'missing metadata': JSON.stringify({ auditReportVersion: 2, vulnerabilities: {} }),
    'missing metadata.vulnerabilities': report({}, { metadata: {} }),
    'array metadata.vulnerabilities': report({}, { metadata: { vulnerabilities: [] } }),
  };
  for (const key of ['info', 'low', 'moderate', 'high', 'critical', 'total']) {
    bad['missing count ' + key] = report({}, { metadata: { vulnerabilities: { ...counts(), [key]: undefined } } });
    bad['negative count ' + key] = report({}, { metadata: { vulnerabilities: counts({ [key]: -1 }) } });
    bad['fractional count ' + key] = report({}, { metadata: { vulnerabilities: counts({ [key]: 1.5 }) } });
    bad['string count ' + key] = report({}, { metadata: { vulnerabilities: counts({ [key]: '0' }) } });
  }
  for (const [name, stdout] of Object.entries(bad)) {
    test(name + ' fails closed', () => assertScanFailure(evaluateAuditReport(stdout, ALLOW)));
  }
  test('non-string stdout fails closed', () => {
    assertScanFailure(evaluateAuditReport(undefined, ALLOW));
  });
});

describe('vulnerability records', () => {
  const bad = {
    'non-object record': { a: 'high' },
    'null record': { a: null },
    'missing severity': { a: { via: [adv(ALLOWED)] } },
    'unknown severity': { a: vuln('severe', [adv(ALLOWED)]) },
    'missing via': { a: { severity: 'high' } },
    'non-array via': { a: vuln('high', adv(ALLOWED)) },
    'null advisory entry': { a: vuln('high', [null]) },
    'numeric advisory entry': { a: vuln('high', [42]) },
    'advisory with neither url nor source': { a: vuln('high', [{ title: 'x' }]) },
    'advisory with non-numeric source and no url': { a: vuln('high', [{ source: 'abc' }]) },
    'advisory with empty url segment and no source': { a: vuln('high', [{ url: 'https://x/' }]) },
    'unresolved string reference': { a: vuln('high', ['ghost']) },
    'malformed low-severity record still fails': { a: vuln('low', ['ghost']) },
    'malformed record referenced transitively': { a: vuln('high', ['b']), b: { severity: 'high' } },
  };
  for (const [name, vulns] of Object.entries(bad)) {
    test(name + ' fails closed', () => assertScanFailure(evaluateAuditReport(report(vulns), ALLOW)));
  }
});

describe('advisory policy', () => {
  test('valid empty report passes', () => {
    const res = evaluateAuditReport(report(), ALLOW);
    assert.equal(res.exitCode, 0);
    assert.match(res.lines[0], /audit ok: 0 untriaged high\/critical \(1 GHSA allowlisted/);
  });
  test('only lower-severity advisories pass regardless of allowlist', () => {
    const vulns = { a: vuln('info', [adv(OTHER)]), b: vuln('low', [adv(OTHER)]), c: vuln('moderate', [adv(OTHER)]) };
    assert.equal(evaluateAuditReport(report(vulns), []).exitCode, 0);
  });
  test('allowlisted high and critical roots pass', () => {
    const vulns = { a: vuln('high', [adv(ALLOWED)]), b: vuln('critical', [adv(ALLOWED)]) };
    assert.equal(evaluateAuditReport(report(vulns), ALLOW).exitCode, 0);
  });
  test('unallowlisted root fails', () => {
    const out = assertPolicyFailure(evaluateAuditReport(report({ a: vuln('critical', [adv(OTHER)]) }), ALLOW));
    assert.match(out, /a \[critical\] GHSA-bbbb-bbbb-bbbb/);
  });
  test('mixed allowed and unallowed roots fail', () => {
    const out = assertPolicyFailure(evaluateAuditReport(report({ a: vuln('high', [adv(ALLOWED), adv(OTHER)]) }), ALLOW));
    assert.match(out, new RegExp(OTHER));
  });
  test('high record with no root identity fails', () => {
    const out = assertPolicyFailure(evaluateAuditReport(report({ a: vuln('high', []) }), ALLOW));
    assert.match(out, /no advisory identity/);
  });
  test('high record whose only references form a cycle has no identity and fails', () => {
    const vulns = { a: vuln('high', ['b']), b: vuln('moderate', ['a']) };
    const out = assertPolicyFailure(evaluateAuditReport(report(vulns), ALLOW));
    assert.match(out, /a \[high\] \(no advisory identity\)/);
  });
  test('nested transitive references resolve to the allowlisted root', () => {
    const vulns = {
      top: vuln('high', ['mid']),
      mid: vuln('high', ['leaf']),
      leaf: vuln('high', [adv(ALLOWED)]),
    };
    assert.equal(evaluateAuditReport(report(vulns), ALLOW).exitCode, 0);
  });
  test('nested transitive reference to an unallowlisted root fails', () => {
    const vulns = {
      top: vuln('high', ['mid']),
      mid: vuln('moderate', ['leaf']),
      leaf: vuln('moderate', [adv(OTHER)]),
    };
    const out = assertPolicyFailure(evaluateAuditReport(report(vulns), ALLOW));
    assert.match(out, /top \[high\] GHSA-bbbb-bbbb-bbbb/);
  });
  test('cyclic references terminate and resolve reachable roots', () => {
    const vulns = { a: vuln('high', ['b', adv(ALLOWED)]), b: vuln('high', ['a']) };
    assert.equal(evaluateAuditReport(report(vulns), ALLOW).exitCode, 0);
  });
  test('source-id fallback is used when url is absent', () => {
    const vulns = { a: vuln('high', [{ source: 1234 }]) };
    assert.equal(evaluateAuditReport(report(vulns), ['ghsa-source-1234']).exitCode, 0);
    const out = assertPolicyFailure(evaluateAuditReport(report(vulns), ALLOW));
    assert.match(out, /ghsa-source-1234/);
  });
});

describe('CLI (subprocess, fake npm on PATH)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-gate-'));
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  // The fake npm prints FAKE_AUDIT_STDOUT and exits FAKE_AUDIT_STATUS; it
  // fails loudly if called with anything other than `audit --json`.
  fs.writeFileSync(
    path.join(bin, 'npm'),
    '#!' + process.execPath + '\n' +
      "if (process.argv.slice(2).join(' ') !== 'audit --json') { console.error('unexpected args'); process.exit(99); }\n" +
      "process.stdout.write(process.env.FAKE_AUDIT_STDOUT || '');\n" +
      "process.exitCode = Number(process.env.FAKE_AUDIT_STATUS || '0');\n",
    { mode: 0o755 },
  );
  const cwd = path.join(tmp, 'proj');
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ name: 'fixture', auditIgnore: [{ ghsa: ALLOWED }] }));

  function runCli(stdout, status) {
    return spawnSync(process.execPath, [SCRIPT], {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: bin + path.delimiter + process.env.PATH,
        FAKE_AUDIT_STDOUT: stdout,
        FAKE_AUDIT_STATUS: String(status),
      },
    });
  }

  test('empty stdout exits nonzero with a scan-failure diagnostic', () => {
    const r = runCli('', 1);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /SCAN FAILURE/);
    assert.doesNotMatch(r.stdout, /audit ok/);
  });
  test('npm error payload exits nonzero with a scan-failure diagnostic', () => {
    const r = runCli(JSON.stringify({ error: { code: 'ENOAUDIT', summary: 'registry audit unavailable' } }), 1);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /SCAN FAILURE.*\n.*ENOAUDIT/);
  });
  test('unexpected npm exit status exits nonzero', () => {
    const r = runCli(report(), 2);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /unexpected status 2/);
  });
  test('valid empty report exits 0', () => {
    const r = runCli(report(), 0);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /audit ok: 0 untriaged high\/critical \(1 GHSA allowlisted/);
  });
  test('allowlisted high advisory exits 0; unallowlisted exits 1', () => {
    assert.equal(runCli(report({ a: vuln('high', [adv(ALLOWED)]) }), 1).status, 0);
    const r = runCli(report({ a: vuln('high', [adv(OTHER)]) }), 1);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /UNTRIAGED/);
  });
});
