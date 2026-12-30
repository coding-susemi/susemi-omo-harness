import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { materialize, sample } from '../fixtures/8/batch.mjs';
import { readJsonFile } from '../lib/io.mjs';
import { normalizePosix } from '../lib/paths.mjs';
import { validateRehearsal } from '../validate-rehearsal-v5.mjs';

function exercise(ctx, fixture, scenario) {
  const { name, choices, expected } = scenario;
  const Q = normalizePosix(fs.mkdtempSync(path.join(os.tmpdir(), 'dhv5-qa8-')));
  const context = { Q, runId: ctx.runId, refs: `${Q}/references`, origin: 'fixture' };
  let clean, actual, original, tested;
  try {
    fs.copyFileSync(`${ctx.paths.Q}/expected.sha256`, `${Q}/expected.sha256`);
    const batch = sample(context, fixture.catalogue, choices);
    original = materialize(Q, batch);
    clean = validateRehearsal(context);
    const live = name === 'fixture_used_as_live';
    tested = expected && !live ? materialize(Q, batch, name) : original;
    actual = expected ? validateRehearsal(live ? { ...context, origin: 'runtime' } : context) : clean;
  } finally {
    fs.rmSync(Q, { recursive: true, force: true });
  }
  const cleaned = !fs.existsSync(Q);
  const reasons = expected ? [expected] : [];
  const rejected = actual.ok === false && actual.band === 'INCOMPLETE' && actual.verdict === 'HOLD';
  const accepted = actual.ok === true && actual.band === 'CLEAR' && actual.verdict === 'APPROVE' &&
    actual.calls === choices.length && equal(actual.families, choices.map(i => fixture.catalogue[i].family));
  const changed = !equal(original, tested) || name === 'fixture_used_as_live';
  return {
    name, passed: cleaned && clean.ok && equal(reasons, actual.reasons) && (expected ? changed && rejected : accepted),
    isolated_copy_used: Q !== ctx.paths.Q, cleaned_up: cleaned, temp_dir: Q,
    expected_reasons: reasons, observed_reasons: actual.reasons, band: actual.band, verdict: actual.verdict,
    clean_reasons: clean.reasons, original_sha256: original, tested_sha256: tested,
    ...(expected ? {} : { bindings: actual.bindings, families: actual.families, calls: actual.calls }),
  };
}

export function runCheck(ctx) {
  const { H, V, Q } = ctx.paths;
  const spec = `${ctx.fixtureDir}/scenarios.json`;
  const { data: fixture } = readJsonFile(spec);
  const negative = ctx.mode === 'failure';
  const scenarios = negative
    ? Object.entries(fixture.failure).map(([name, expected]) =>
      ({ name, expected, choices: fixture.happy.different_admitted_families_same_requested_alias }))
    : Object.entries(fixture.happy).map(([name, choices]) => ({ name, choices }));
  const cases = scenarios.map(scenario => exercise(ctx, fixture, scenario));
  const passed = cases.length !== 0 && cases.every(c => c.passed);
  return {
    status: passed ? 'PASS' : 'FAIL', cases,
    input: {
      scope: 'Isolated verifier protocol fixtures only; not live admissions or UI review.',
      live_calls: 0, fixture: spec, digest_order: ['admission.json', 'events.jsonl', 'receipts.jsonl', 'commercial-rubric-v5.md'],
    },
    expected: { band: negative ? 'INCOMPLETE' : 'CLEAR', scenarios: fixture[ctx.mode] },
    observed: {
      approved: cases.filter(c => c.verdict === 'APPROVE').length,
      incomplete: cases.filter(c => c.band === 'INCOMPLETE').length,
      matched: cases.filter(c => c.passed).length, failed: cases.filter(c => !c.passed).map(c => c.name),
    },
    raw_evidence: [
      spec, `${ctx.fixtureDir}/batch.mjs`, `${V}/references/oracle-receipt-v5.md`,
      `${H}/validate-rehearsal-v5.mjs`, `${H}/lib/validate-v5-probe.mjs`,
      `${H}/contracts/expected-v5.json`, `${Q}/expected.sha256`,
    ],
    executed_commands: [{ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: passed ? 0 : 1 }],
    cleanup: cases.map(c => ({ path: c.temp_dir, removed: c.cleaned_up })),
  };
}
