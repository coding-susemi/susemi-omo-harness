import { loadCoverage } from '../coverage.mjs';
import { happy } from '../fixtures/7/controls.mjs';
import { failure } from '../fixtures/7/mutations.mjs';
import { readJsonFile, sha256File, writeJsonAtomic } from '../lib/io.mjs';
import { normalizePosix } from '../lib/paths.mjs';

function assignmentCounts(atoms) {
  const counts = {};
  for (const pass of ['A', 'B', 'total']) {
    const rows = pass === 'total' ? atoms : atoms.filter(a => a.id.startsWith(`${pass}|`));
    counts[pass] = {
      atoms: rows.length,
      'deterministic-lint': rows.filter(a => a.executor === 'deterministic-lint').length,
      'vlm-rubric': rows.filter(a => a.executor === 'vlm-rubric').length,
    };
  }
  return counts;
}

export function runCheck(ctx) {
  const { paths, fixtureDir, mode } = ctx;
  const fixturePath = `${fixtureDir}/scenarios.json`;
  const files = [fixturePath, `${fixtureDir}/controls.mjs`, `${fixtureDir}/mutations.mjs`,
    `${paths.H}/coverage.mjs`, `${paths.H}/coverage-contract.mjs`];
  let contract;
  try {
    contract = loadCoverage(paths);
  } catch (error) {
    const missing = error.code === 'ENOENT';
    return {
      status: missing ? 'INCOMPLETE' : 'FAIL',
      observed: { errors: [error.message] }, cases: [{ name: 'load_contract', passed: false }],
      raw_evidence: files, cleanup: [],
    };
  }
  files.push(...contract.files);
  const original = files.map(p => sha256File(p).sha256);
  const { data: fixture } = readJsonFile(fixturePath);
  const expected = { denominator: fixture.denominator, caps: fixture.budget, cases: mode === 'happy' ? 25 : 32 };
  const observed = {
    errors: [...contract.errors], rubric_bytes: contract.rubrics.bytes, proofs: contract.proofs,
    seal: contract.sha256, headings: contract.expected.headings.length,
    executors: assignmentCounts(contract.executors.atoms), product_review_performed: false,
  };
  let cases = [];
  if (!observed.errors.length) {
    if (mode === 'happy') {
      const result = happy(contract, fixture);
      cases = result.cases;
      observed.transfer = cases.filter(c => c.observed.measured).map(c => ({
        name: c.name, before: c.observed.baseline.counts, after: c.observed.after.counts,
        same_coverage: c.observed.same, denominator: c.observed.after.denominator,
      }));
      observed.ledger = `${ctx.outDir}/transfer.json`;
      writeJsonAtomic(observed.ledger, { scope: fixture.scope, ...result.artifacts });
    } else {
      cases = failure(contract, fixture, paths);
      observed.isolated = cases.filter(c => c.isolated_copy_used).length;
      observed.removed = cases.filter(c => c.cleaned_up).length;
      observed.target_misses = Object.fromEntries(cases.filter(c => c.actual.requiredFailures)
        .map(c => [c.name, c.actual.misses]));
    }
  }
  for (const [i, file] of files.entries()) {
    if (sha256File(file).sha256 !== original[i]) observed.errors.push(`INPUT_CHANGED:${file}`);
  }
  if (cases.length !== expected.cases || new Set(cases.map(c => c.name)).size !== expected.cases) {
    observed.errors.push('CASE_INVENTORY');
  }
  if (observed.ledger) files.push(observed.ledger);
  const incomplete = Object.values(contract.proofs).some(p => !p.ok);
  const passed = !incomplete && !observed.errors.length && cases.every(c => c.passed === true);
  return {
    status: incomplete ? 'INCOMPLETE' : passed ? 'PASS' : 'FAIL',
    input: { fixture: fixturePath, scope: fixture.scope, source: 'Todo 3/4 receipts and isolated contract fixtures' },
    executed_commands: [{ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: incomplete ? 2 : passed ? 0 : 1 }],
    expected, observed, cases, raw_evidence: files,
    cleanup: cases.filter(c => c.temp_dir).map(c => ({ path: c.temp_dir, removed: c.cleaned_up })),
  };
}
