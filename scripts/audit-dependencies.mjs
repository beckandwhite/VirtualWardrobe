#!/usr/bin/env node
// Triaged npm-audit gate for CI (#124), hardened to fail closed (#271).
//
// Runs `npm audit --json` and fails on any HIGH/CRITICAL advisory whose root
// identity (GHSA id, or `ghsa-source-<n>` fallback) is NOT listed in
// package.json "auditIgnore". Lower severities never block.
//
// Fail-closed contract: an unsuccessful scan is never treated as a clean one.
// Spawn errors, signals, missing/unexpected exit statuses, and any stdout that
// is not a valid npm audit report v2 (empty, non-JSON, npm `error` payloads,
// missing/invalid `vulnerabilities` or `metadata.vulnerabilities`, malformed
// vulnerability records, unresolved `via` references) exit nonzero with a
// scan-failure diagnostic instead of reaching the allowlist decision.
//
// Exports (for offline tests only; importing this module does not run npm):
//   evaluateAuditReport(stdout, allow) -> { exitCode, lines }
//   evaluateAuditProcess(result, allow) -> { exitCode, lines }
//     `result` has the shape of child_process.spawnSync's return value.
//
// Run with: node scripts/audit-dependencies.mjs  (from the repository root)

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SEVERITIES = new Set(['info', 'low', 'moderate', 'high', 'critical']);
const BLOCKING = new Set(['high', 'critical']);
const COUNT_KEYS = ['info', 'low', 'moderate', 'high', 'critical', 'total'];

class ScanFailure extends Error {}

function scanFailure(reason) {
  return {
    exitCode: 1,
    lines: [
      'audit gate: SCAN FAILURE - npm audit did not produce a valid report; dependencies were NOT checked.',
      '  reason: ' + reason,
    ],
  };
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// Root identity of a `via` advisory object: the last segment of its advisory
// URL (.../GHSA-xxxx), falling back to its numeric `source` id.
function advisoryIdentity(entry) {
  if (typeof entry.url === 'string') {
    const id = entry.url.split('/').pop();
    if (id) return id;
  }
  if (Number.isInteger(entry.source)) return 'ghsa-source-' + entry.source;
  return null;
}

function parseReport(stdout) {
  if (typeof stdout !== 'string' || stdout.trim() === '') {
    throw new ScanFailure('empty stdout');
  }
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new ScanFailure('stdout is not valid JSON');
  }
  if (!isPlainObject(report)) {
    throw new ScanFailure('report is not a JSON object');
  }
  if ('error' in report) {
    const err = isPlainObject(report.error) ? report.error : {};
    const detail = [err.code, err.summary].filter((x) => typeof x === 'string').join(': ');
    throw new ScanFailure('npm reported an error' + (detail ? ' (' + detail + ')' : ''));
  }
  if (report.auditReportVersion !== 2) {
    throw new ScanFailure('unsupported or missing auditReportVersion (expected 2)');
  }
  if (!isPlainObject(report.vulnerabilities)) {
    throw new ScanFailure('missing or invalid `vulnerabilities` map');
  }
  const counts = isPlainObject(report.metadata) ? report.metadata.vulnerabilities : undefined;
  if (!isPlainObject(counts)) {
    throw new ScanFailure('missing or invalid `metadata.vulnerabilities` counts');
  }
  for (const key of COUNT_KEYS) {
    if (!Number.isInteger(counts[key]) || counts[key] < 0) {
      throw new ScanFailure('invalid `metadata.vulnerabilities.' + key + '` count');
    }
  }

  const vulns = report.vulnerabilities;
  for (const [name, info] of Object.entries(vulns)) {
    if (!isPlainObject(info)) {
      throw new ScanFailure('vulnerability record `' + name + '` is not an object');
    }
    if (!SEVERITIES.has(info.severity)) {
      throw new ScanFailure('vulnerability record `' + name + '` has missing or unknown severity');
    }
    if (!Array.isArray(info.via)) {
      throw new ScanFailure('vulnerability record `' + name + '` has missing or non-array `via`');
    }
    for (const v of info.via) {
      if (typeof v === 'string') {
        if (!Object.hasOwn(vulns, v)) {
          throw new ScanFailure('vulnerability record `' + name + '` references unknown `' + v + '`');
        }
      } else if (!isPlainObject(v) || advisoryIdentity(v) === null) {
        throw new ScanFailure(
          'vulnerability record `' + name + '` has an invalid advisory entry (needs a url or numeric source)',
        );
      }
    }
  }
  return vulns;
}

// Advisory detail lives on `via` entries in the v2 audit report: an object
// carries the advisory identity; a string references another vulnerability
// node that must be followed. A `visited` guard terminates cycles.
function rootIds(vulns, info, visited, out) {
  if (visited.has(info)) return out;
  visited.add(info);
  for (const v of info.via) {
    if (typeof v === 'string') rootIds(vulns, vulns[v], visited, out);
    else out.add(advisoryIdentity(v));
  }
  return out;
}

export function evaluateAuditReport(stdout, allow) {
  let vulns;
  try {
    vulns = parseReport(stdout);
  } catch (e) {
    if (e instanceof ScanFailure) return scanFailure(e.message);
    throw e;
  }

  const allowed = new Set(allow);
  const untriaged = [];
  for (const [name, info] of Object.entries(vulns)) {
    if (!BLOCKING.has(info.severity)) continue;
    const ids = rootIds(vulns, info, new Set(), new Set());
    if (ids.size === 0) {
      untriaged.push(name + ' [' + info.severity + '] (no advisory identity)');
    } else if ([...ids].some((id) => !allowed.has(id))) {
      untriaged.push(name + ' [' + info.severity + '] ' + [...ids].join(', '));
    }
  }

  if (untriaged.length > 0) {
    return {
      exitCode: 1,
      lines: [
        'UNTRIAGED high/critical advisories - fix the dependency or add a dated auditIgnore entry:',
        ...untriaged.map((u) => '  - ' + u),
      ],
    };
  }
  return {
    exitCode: 0,
    lines: [
      'audit ok: 0 untriaged high/critical (' + allowed.size + ' GHSA allowlisted via package.json auditIgnore)',
    ],
  };
}

export function evaluateAuditProcess(result, allow) {
  if (!result || typeof result !== 'object') return scanFailure('no process result');
  if (result.error) {
    return scanFailure('could not run npm audit: ' + (result.error.message || String(result.error)));
  }
  if (result.signal) return scanFailure('npm audit was terminated by signal ' + result.signal);
  if (typeof result.status !== 'number') return scanFailure('npm audit exited without a status');
  // npm audit exits 1 when it finds vulnerabilities; the report must still be valid.
  if (result.status !== 0 && result.status !== 1) {
    return scanFailure('npm audit exited with unexpected status ' + result.status);
  }
  const stdout = Buffer.isBuffer(result.stdout) ? result.stdout.toString('utf8') : result.stdout;
  return evaluateAuditReport(stdout, allow);
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
  const allow = (pkg.auditIgnore || []).map((x) => x.ghsa);
  const result = spawnSync('npm', ['audit', '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 256 * 1024 * 1024,
  });
  const { exitCode, lines } = evaluateAuditProcess(result, allow);
  for (const line of lines) (exitCode === 0 ? console.log : console.error)(line);
  process.exitCode = exitCode;
}

const invokedPath = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
if (invokedPath === fs.realpathSync(fileURLToPath(import.meta.url))) main();
