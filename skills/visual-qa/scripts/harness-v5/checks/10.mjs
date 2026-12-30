import { collect, preflight, saveBudget } from '../budget.mjs';
import { boundary, happyCases } from '../fixtures/10/controls.mjs';
import { failureCases } from '../fixtures/10/failure.mjs';
import { readJsonFile, writeJsonAtomic } from '../lib/io.mjs';
import { normalizePosix } from '../lib/paths.mjs';

function snapshot({ bytes, calls }) {
  const { b1, b2, b3 } = bytes;
  return {
    b1: b1.after, b2: b2.after, charged: b2.charged.after,
    b3: { routes: b3.routes, total: b3.total, passed: b3.passed, unmatched: b3.unmatched.length },
    verdict: calls.verdict, reasons: calls.reasons, K: calls.K, diagnostic_K: calls.diagnostic_K,
    breakdown: calls.breakdown, inline_probes: calls.inline_probes, dispatch_allowed: calls.dispatch_allowed,
    dispatch_count: calls.dispatch_count,
  };
}

export function runCheck(ctx) {
  const { H, Q } = ctx.paths;
  const fixture = `${ctx.fixtureDir}/scenarios.json`;
  const samples = `${ctx.fixtureDir}/calibration.json`;
  const spec = readJsonFile(fixture).data;
  const files = [fixture, samples, ...['controls', 'failure', 'panel'].map(f => `${ctx.fixtureDir}/${f}.mjs`),
    ...['budget', 'coverage', 'coverage-contract', 'compare', 'lib/validate-v5-probe', 'lib/budget-calls',
      'lib/budget-files', 'lib/budget-render', 'lib/budget-routes', 'lib/budget-shards'].map(f => `${H}/${f}.mjs`)];
  const source = collect(ctx.runId);
  files.push(...source.files);
  const control = boundary(source, readJsonFile(samples).data);
  const result = preflight(control.input, control.proposed);
  const happy = ctx.mode === 'happy';
  const observed = { boundary_test_only: snapshot(result), product_review_performed: false, live_dispatches: 0 };
  let cases;
  if (happy) {
    const live = saveBudget(source);
    const evidence = `${ctx.outDir}/boundary.json`;
    writeJsonAtomic(evidence, { scope: spec.scope, panel: control.panel, ...result });
    files.push(evidence, `${Q}/bytes.json`, `${Q}/calls.json`);
    observed.sealed_review = snapshot(live);
    observed.fixed_replay = live.bytes.matched_replay.total;
    cases = happyCases(control, { result, live }, spec);
  } else {
    cases = failureCases(control, spec);
  }
  const expectedCount = happy ? 8 : 51;
  const passed = cases.length === expectedCount && new Set(cases.map(c => c.name)).size === expectedCount &&
    cases.every(c => c.passed === true);
  return {
    status: passed ? 'PASS' : 'FAIL', cases,
    input: { fixture, samples, scope: spec.scope, run: ctx.runId },
    expected: { cases: expectedCount, boundary: spec.boundary, caps: spec.caps, before: spec.before,
      sealed_review: 'HOLD; all legal K exceed 20', exact_rejections: !happy },
    observed: { ...observed, failed_cases: cases.filter(c => !c.passed).map(c => c.name) },
    executed_commands: [source.replay.tool, {
      argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: passed ? 0 : 1,
    }],
    raw_evidence: [...new Set(files)],
    cleanup: cases.filter(c => c.temp_dir).map(c => ({ path: c.temp_dir, removed: c.cleaned_up })),
  };
}
