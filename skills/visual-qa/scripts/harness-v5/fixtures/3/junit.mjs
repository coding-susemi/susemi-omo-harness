import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import { readFileBytesSafe, sha256Buffer, sha256String } from '../../lib/io.mjs';

// The Windows Gradle host has System.Xml. Feed the exact bytes being hashed to
// its DTD-prohibiting reader; neither paths nor report text enter the command.
const PARSE = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$reader = [Xml.XmlReader]::Create([Console]::OpenStandardInput())
$doc = [Xml.XmlDocument]::new()
try { $doc.Load($reader) } finally { $reader.Close() }
$suite = $doc.SelectSingleNode('/testsuite')
$items = $suite.SelectNodes('testcase')
[ordered]@{
  suite = $suite.GetAttribute('name')
  timestamp = $suite.GetAttribute('timestamp')
  tests = $suite.GetAttribute('tests')
  failures = $suite.GetAttribute('failures')
  errors = $suite.GetAttribute('errors')
  skipped = $suite.GetAttribute('skipped')
  children = @{
    failures = $suite.SelectNodes('.//failure').Count
    errors = $suite.SelectNodes('.//error').Count
    skipped = $suite.SelectNodes('.//skipped').Count
  }
  names = @($items | ForEach-Object { $_.GetAttribute('name') })
  classes = @($items | ForEach-Object { $_.GetAttribute('classname') })
  output = [string]$suite.SelectSingleNode('system-out').InnerText
  stderr = [string]$suite.SelectSingleNode('system-err').InnerText
} | ConvertTo-Json -Depth 4 -Compress`;

export function inspectXml(file, expected) {
  if (!fs.existsSync(file)) return { reasons: ['JUNIT_XML_MISSING'], sha256: null };
  const bytes = readFileBytesSafe(file);
  const sha256 = sha256Buffer(bytes);
  const parsed = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PARSE], {
    input: bytes, encoding: 'utf8', windowsHide: true, timeout: 15000,
  });
  if (parsed.error) return { sha256, reasons: ['XML_READER_UNAVAILABLE'], error: parsed.error.message };
  if (parsed.status !== 0) return { sha256, reasons: ['JUNIT_XML_INVALID'], error: parsed.stderr.trim() };

  const report = JSON.parse(parsed.stdout);
  const reasons = [];
  if (report.suite !== expected.suite || report.classes.some(name => name !== expected.suite)) {
    reasons.push('JUNIT_CLASS_MISMATCH');
  }
  if (report.tests !== String(expected.tests) || report.names.length !== expected.tests) {
    reasons.push('JUNIT_TEST_COUNT_MISMATCH');
  }
  if (!equal(report.names.toSorted(), expected.names.toSorted())) reasons.push('JUNIT_TEST_NAMES_MISMATCH');
  const counts = { tests: Number(report.tests) };
  for (const [key, actual] of Object.entries(report.children)) {
    if (report[key] !== String(actual)) reasons.push(`JUNIT_${key.toUpperCase()}_COUNT_MISMATCH`);
    if (actual !== 0) reasons.push(`JUNIT_${key.toUpperCase()}:${actual}`);
    counts[key] = actual;
  }

  // Timestamps and run times change. Pin the complete multiset of measured
  // lines (including duplicates), not just the suite counters or PASS labels.
  const lines = report.output.trimEnd().split(/\r?\n/).sort();
  const witness_sha256 = sha256String(lines.join('\n'));
  if (witness_sha256 !== expected.witness_sha256) reasons.push('JUNIT_WITNESS_MISMATCH');
  return {
    sha256, bytes: bytes.length, suite: report.suite, timestamp: report.timestamp, ...counts,
    names: report.names, witness_sha256, witness_lines: lines.length, stderr: report.stderr.trim(), reasons,
  };
}
