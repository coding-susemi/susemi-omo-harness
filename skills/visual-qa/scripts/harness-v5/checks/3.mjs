import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { inspectGeometry, measure } from '../fixtures/3/geometry.mjs';
import { inspectXml } from '../fixtures/3/junit.mjs';
import { HarnessError, readJsonFile, sha256File, writeJsonAtomic } from '../lib/io.mjs';
import { ANDROID_APP_TARGETS, normalizePosix } from '../lib/paths.mjs';

function laneInput(paths, target, pin) {
  const { app, testDirRel } = target;
  const repo = `${paths.P}/${app}`;
  const task = app === 'delivery-copilot-android' ? 'testSimulatorDebugUnitTest' : 'testDebugUnitTest';
  const suite = `${testDirRel.split('/').slice(4).join('.')}.GeometryV5Test`;
  const xmlRel = `app/build/test-results/${task}/TEST-${suite}.xml`;
  const receipt = `${paths.EV5}/todo3-${app.replace(/-android$/, '')}.json`;
  const { data, sha256 } = readJsonFile(receipt);
  const test = `${repo}/${testDirRel}/GeometryV5Test.kt`;
  const xml = `${repo}/${xmlRel}`;
  if (sha256 !== pin.lane_sha256 || data.lane !== app || data.test_path !== test || data.xml_path !== xml) {
    throw new HarnessError('LANE_RECEIPT_MISMATCH', `LANE_RECEIPT_MISMATCH:${app}`);
  }
  const expected = { ...pin, suite, names: data.tests.map(t => t.name) };
  return { app, repo, task, xmlRel, receipt, data, test, xml, expected };
}

function gradle({ repo, task }, rerun = false) {
  const argv = ['.\\gradlew.bat', `:app:${task}`, '--tests', '*GeometryV5Test'];
  if (rerun) argv.push('--rerun');
  const started_at_utc = new Date().toISOString();
  const run = spawnSync('cmd.exe', ['/d', '/c', ...argv], {
    cwd: repo, encoding: 'utf8', timeout: 240000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  });
  const lines = (run.stdout ?? '').split(/\r?\n/);
  return {
    argv, cwd: repo, exit_code: run.status, started_at_utc, finished_at_utc: new Date().toISOString(),
    task_result: lines.find(line => line.startsWith(`> Task :app:${task}`)),
    build: lines.find(line => line.startsWith('BUILD SUCCESSFUL')),
    error: run.error?.message ?? (run.status === 0 ? null : run.stderr?.slice(-2000)),
  };
}

// A different Gradle filter replaces the live XML. Keep content-addressed
// copies in the run directory without ever restoring or editing app files.
function archiveXml(outDir, xml, digest) {
  const file = `${outDir}/xml/${digest}.xml`;
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(xml, file, fs.constants.COPYFILE_EXCL);
  }
  if (sha256File(file).sha256 !== digest) throw new HarnessError('XML_CHANGED', `XML_CHANGED:${file}`);
  return file;
}

function runLane(outDir, lane) {
  const { app, receipt, xml, test, data, expected } = lane;
  const reasons = [];
  const raw = [receipt, test, xml];
  const before = fs.existsSync(xml) ? sha256File(xml).sha256 : null;
  if (before === data.xml_sha256 || fs.existsSync(`${outDir}/xml/${data.xml_sha256}.xml`)) {
    raw.push(archiveXml(outDir, xml, data.xml_sha256));
  }
  const commands = [gradle(lane)];
  // Never count an up-to-date check as a new execution of the Compose tests.
  if (commands[0].exit_code === 0 && /UP-TO-DATE|FROM-CACHE/.test(commands[0].task_result)) {
    commands.push(gradle(lane, true));
  }
  const last = commands.at(-1);
  if (commands.some(c => c.exit_code !== 0)) reasons.push('GRADLE_FAILED');
  const report = inspectXml(xml, expected);
  reasons.push(...report.reasons);
  if (report.sha256) {
    raw.push(archiveXml(outDir, xml, report.sha256));
    if (!(Date.parse(report.timestamp) >= Date.parse(last.started_at_utc)) || report.sha256 === before) {
      reasons.push('JUNIT_XML_STALE');
    }
  }
  const test_sha256 = fs.existsSync(test) ? sha256File(test).sha256 : null;
  if (test_sha256 !== data.test_sha256) reasons.push('TEST_SHA_MISMATCH');
  const measurements = measure[app](data);
  if (!equal(measurements, expected.measurements)) reasons.push('LANE_MEASUREMENTS_MISMATCH');
  const runtime = data.runtime ?? data.environment;
  const viewport = { dp: runtime.viewport_dp, px: runtime.viewport_px, font_scale: runtime.font_scale };
  if (!equal(viewport, { dp: [360, 800], px: [720, 1600], font_scale: 1.3 })) reasons.push('VIEWPORT_MISMATCH');
  return {
    commands, raw,
    observed: { test_sha256, lane_xml_sha256: data.xml_sha256, xml_before_sha256: before, report, viewport, measurements },
    result: { name: app, passed: !reasons.length, expected_reasons: [], observed_reasons: reasons },
  };
}

function geometryCopy(root, fixture, spec) {
  const file = `${root}/scenarios.json`;
  fs.copyFileSync(fixture.path, file);
  const copy = readJsonFile(file);
  const control = copy.data.controls[spec.check];
  const clean = inspectGeometry(spec.check, control);
  writeJsonAtomic(file, { ...control, ...spec.inject });
  const mutated = readJsonFile(file);
  return {
    isolated_copy_used: copy.sha256 === fixture.sha256 && !equal(control, mutated.data),
    control, clean, injected: mutated.data, actual: inspectGeometry(spec.check, mutated.data),
  };
}

function xmlCopy(root, lane, spec) {
  const file = `${root}/${lane.xmlRel}`;
  const source = `${lane.data.xml_lines.join('\r\n')}\r\n`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source, 'utf8');
  const clean = inspectXml(file, lane.expected);
  switch (spec.inject) {
    case 'failure':
      fs.writeFileSync(file, source.replace('failures="0"', 'failures="1"')
        .replace(/(<testcase [^>]+)\/>/, '$1><failure message="injected"/></testcase>'));
      break;
    case 'missing':
      fs.unlinkSync(file);
      break;
    case 'strip_output':
      fs.writeFileSync(file, source.replace(/<system-out>[\s\S]*?<\/system-out>/, '<system-out/>'));
      break;
    default:
      throw new HarnessError('UNKNOWN_XML_FAULT', spec.inject);
  }
  const actual = inspectXml(file, lane.expected);
  return {
    isolated_copy_used: clean.sha256 === lane.data.xml_sha256 && clean.sha256 !== actual.sha256,
    mirror: lane.xmlRel, clean, injected: spec.inject, actual,
  };
}

function exercise(fixture, lane, spec) {
  let temp_dir, sample;
  {
    using dir = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'dhv5-qa3-'));
    temp_dir = normalizePosix(dir.path);
    sample = spec.check === 'xml' ? xmlCopy(temp_dir, lane, spec) : geometryCopy(temp_dir, fixture, spec);
  }
  const cleaned_up = !fs.existsSync(temp_dir);
  const expected = spec.expected_reasons;
  const observed = sample.actual.reasons;
  return {
    name: spec.name, ...sample, temp_dir, cleaned_up,
    passed: sample.isolated_copy_used && cleaned_up && !sample.clean.reasons.length &&
      observed.length > 0 && equal(expected, observed),
    expected_reasons: expected, observed_reasons: observed,
    unexpected_reasons: observed.filter(reason => !expected.includes(reason)),
    missing_reasons: expected.filter(reason => !observed.includes(reason)),
  };
}

export function runCheck(ctx) {
  const file = `${ctx.fixtureDir}/scenarios.json`;
  const fixture = { path: file, ...readJsonFile(file) };
  const { lanes, failure_cases } = fixture.data;
  const evidence = [file, `${ctx.fixtureDir}/geometry.mjs`, `${ctx.fixtureDir}/junit.mjs`];
  const target = t => laneInput(ctx.paths, t, lanes[t.app]);
  if (ctx.mode === 'failure') {
    const ev = target(ANDROID_APP_TARGETS.find(t => t.app === 'ev-exhaust-android'));
    const cases = failure_cases.map(spec => exercise(fixture, ev, spec));
    const passed = cases.length === 11 && new Set(cases.map(c => c.name)).size === cases.length && cases.every(c => c.passed);
    return {
      status: passed ? 'PASS' : 'FAIL', cases, input: { fixture: file, mirror_source: ev.receipt },
      executed_commands: [{ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: passed ? 0 : 1 }],
      expected: failure_cases, observed: Object.fromEntries(cases.map(c => [c.name, c.actual])),
      raw_evidence: [...evidence, ev.receipt], cleanup: cases.map(c => ({ path: c.temp_dir, removed: c.cleaned_up })),
    };
  }
  const runs = ANDROID_APP_TARGETS.map(t => runLane(ctx.outDir, target(t)));
  const cases = runs.map(r => r.result);
  const incomplete = cases.some(c => c.observed_reasons.some(r => ['JUNIT_XML_MISSING', 'XML_READER_UNAVAILABLE'].includes(r)));
  const passed = cases.length === 3 && cases.every(c => c.passed);
  return {
    status: incomplete ? 'INCOMPLETE' : passed ? 'PASS' : 'FAIL', cases,
    input: { fixture: file, execution: 'Robolectric Compose, ko, 360x800dp at 1.3x, not a product release verdict' },
    executed_commands: runs.flatMap(r => r.commands), expected: lanes,
    observed: Object.fromEntries(runs.map(r => [r.result.name, r.observed])),
    raw_evidence: [...new Set([...evidence, ...runs.flatMap(r => r.raw)])],
    cleanup: ['No temporary directories created in happy mode.'],
  };
}
