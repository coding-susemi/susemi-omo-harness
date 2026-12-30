import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { readFileBytesSafe, readJsonFile, sha256File, writeJsonAtomic } from '../lib/io.mjs';
import { normalizePosix } from '../lib/paths.mjs';

const KEY = ['pass', 'rule', 'predicate', 'case', 'region', 'state'];
const text = value => typeof value === 'string' && value.trim().length > 0;
const tuple = row => KEY.map(k => row[k]).join('|');
const byRule = row => `${row.pass}:${row.rule}`;

function count(headings, atoms) {
  const hig = headings.filter(h => h.rule.startsWith('HIG:')).length;
  return { hig, common: headings.length - hig, headings: headings.length, atoms: atoms.length };
}

function enumerate(doc, passes) {
  const counts = {};
  for (const pass of passes) {
    counts[pass] = count(doc.headings.filter(h => h.pass === pass), doc.atoms.filter(a => a.pass === pass));
  }
  counts.total = count(doc.headings, doc.atoms);
  return counts;
}

// Frozen v4 section sizes and shared IDs are independent of the document under test.
function requiredHeadings(fixture) {
  const result = new Map();
  for (const [pass, sections] of Object.entries(fixture.hig_counts_by_section)) {
    const hig = Object.entries(sections).flatMap(([section, n]) =>
      Array.from({ length: n }, (_, i) => `HIG:${section}${i + 1}`));
    for (const rule of [...hig, ...fixture.common]) result.set(`${pass}:${rule}`, { pass, rule });
  }
  return result;
}

// Semantic checks do not use the seal as a shortcut: the single-fault copies
// must fail for the missing obligation itself, even with corrected row counts.
export function inspectExpectations(doc, fixture) {
  const reasons = [];
  const expected = requiredHeadings(fixture);
  const passes = Object.keys(fixture.hig_counts_by_section);
  const counts = enumerate(doc, passes);
  const titles = new Map();
  const predicates = new Map();
  const ids = new Set();
  const cases = new Set(doc.matrix.map(c => c.id));
  const active = new Set(doc.applicable_cases);
  const required = Object.fromEntries(passes.map(pass => [pass, {}]));
  if (doc.schema !== 'harness-v5-expected-v1' || !equal(doc.key, KEY)) reasons.push('SCHEMA_MISMATCH');
  if (!equal(counts, doc.counts)) reasons.push('DECLARED_COUNTS_MISMATCH');
  if (cases.size !== doc.matrix.length || doc.matrix.some(c => !text(c.id) || !text(c.applies))) {
    reasons.push('INVALID_CASE_MATRIX');
  }
  if (active.size === 0) reasons.push('EMPTY_APPLICABLE_SET');
  else if (active.size !== doc.applicable_cases.length || !equal(active, cases)) reasons.push('APPLICABILITY_MISMATCH');

  for (const h of doc.headings) {
    const key = byRule(h);
    if (!expected.has(key)) reasons.push(`UNEXPECTED_HEADING:${key}`);
    if (titles.has(key)) reasons.push(`DUPLICATE_HEADING:${key}`);
    const hig = h.rule.startsWith('HIG:');
    const file = hig ? 'hig-checklist-a-j.md' : 'commercial-rubric-v4.md';
    if (!text(h.title) || h.source?.file !== file || !doc.sources[file]?.sha256 ||
        h.source.heading !== h.rule.replace(/^HIG:/, '') ||
        !Number.isInteger(h.source.line) || h.source.line < 1) reasons.push(`INVALID_SOURCE:${key}`);
    titles.set(key, h);
    predicates.set(key, new Set());
  }
  for (const a of doc.atoms) {
    const key = byRule(a);
    const id = tuple(a);
    if (ids.has(id)) reasons.push(`DUPLICATE_ATOM:${id}`);
    ids.add(id);
    if (!titles.has(key)) reasons.push(`ORPHAN_ATOM:${id}`);
    if (id !== a.id || KEY.some(k => !text(a[k]) || a[k].includes('|')) ||
        !cases.has(a.case) || !text(a.expected) || !text(a.applicable_if) ||
        !text(a.evidence) || !equal(a.source, titles.get(key)?.source)) reasons.push(`INVALID_ATOM:${id}`);
    predicates.get(key)?.add(a.predicate);
  }
  for (const [key, { pass, rule }] of expected) {
    if (!titles.has(key)) {
      reasons.push(`MISSING_HEADING:${key}`);
      continue;
    }
    const present = predicates.get(key);
    if (present.size === 0) reasons.push(`EMPTY_HEADING:${key}`);
    if (Object.hasOwn(fixture.required_predicates, rule)) {
      required[pass][rule] = [...present].sort();
      for (const predicate of fixture.required_predicates[rule]) {
        if (!present.has(predicate)) reasons.push(`MISSING_PREDICATE:${key}:${predicate}`);
      }
    }
  }
  // Report the specific missing heading/predicate rather than secondary totals
  // and cross-pass differences induced by that same omission.
  if (!reasons.length) {
    for (const [key, floor] of Object.entries(fixture.minimum_headings)) {
      if (counts[key].headings < floor) reasons.push(`HEADING_FLOOR:${key}`);
      if (counts[key].atoms <= counts[key].headings) reasons.push(`UNSPLIT:${key}`);
    }
    const common = passes.map(pass => doc.atoms.filter(a => a.pass === pass && fixture.common.includes(a.rule))
      .map(({ pass: _pass, id: _id, ...row }) => row));
    if (!equal(common[0], common[1])) reasons.push('COMMON_CONDITIONS_DIFFER');
    if (!equal(cases, new Set(doc.atoms.map(a => a.case)))) reasons.push('UNBOUND_CASE');
  }
  return {
    reasons, counts, distinct_atom_keys: ids.size, applicable_cases: active.size,
    required_ids: Object.fromEntries(passes.map(p => [p, Object.keys(required[p])])),
    required_predicates_present: required,
  };
}

function mutate(doc, spec, passes) {
  const matches = row => row.pass === spec.pass && row.rule === spec.rule;
  switch (spec.mutation) {
    case 'delete_heading':
      doc.headings = doc.headings.filter(h => !matches(h));
      doc.atoms = doc.atoms.filter(a => !matches(a));
      break;
    case 'merge_conditions': {
      const kept = doc.atoms.find(a => matches(a) && a.predicate === spec.keep);
      const absorbed = doc.atoms.filter(a => matches(a) && a.predicate === spec.absorb);
      if (!kept || absorbed.length !== 1) throw new Error('AMBIGUOUS_MERGE_FIXTURE');
      kept.expected = `${kept.expected} OR ${absorbed[0].expected}`;
      doc.atoms = doc.atoms.filter(a => a !== absorbed[0]);
      break;
    }
    case 'empty_applicable_cases':
      doc.applicable_cases = [];
      break;
    default:
      throw new Error(`UNSUPPORTED_MUTATION:${spec.mutation}`);
  }
  doc.counts = enumerate(doc, passes);
}

function exerciseCopy(ctx, manifest, originalHash, fixture, spec) {
  const root = fs.mkdtempSync(path.join(ctx.outDir, 'qa2-isolated-'));
  const file = path.join(root, 'expected-v5.json');
  const copy = () => {
    fs.copyFileSync(manifest, file);
    return readJsonFile(file);
  };
  let clean, mutated, restored, result, restoredReasons, cleanReasons;
  try {
    clean = copy();
    cleanReasons = inspectExpectations(clean.data, fixture).reasons;
    mutate(clean.data, spec, Object.keys(fixture.hig_counts_by_section));
    writeJsonAtomic(file, clean.data);
    mutated = readJsonFile(file);
    result = inspectExpectations(mutated.data, fixture);
    restored = copy();
    restoredReasons = inspectExpectations(restored.data, fixture).reasons;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  const cleaned = !fs.existsSync(root);
  const expected = spec.expected_reasons;
  const observed = result.reasons;
  const isolated = normalizePosix(file) !== normalizePosix(manifest) && clean.sha256 === originalHash;
  const restoredOk = restored.sha256 === originalHash && restoredReasons.length === 0;
  return {
    name: spec.name,
    passed: isolated && cleaned && cleanReasons.length === 0 && restoredOk &&
      mutated.sha256 !== originalHash && observed.length > 0 && equal([...expected].sort(), [...observed].sort()),
    isolated_copy_used: isolated, cleaned_up: cleaned, temp_dir: normalizePosix(root),
    clean_sha256: clean.sha256, mutated_sha256: mutated.sha256, restored_sha256: restored.sha256,
    clean_reasons: cleanReasons, restored_reasons: restoredReasons, rejected: observed.length > 0,
    expected_reasons: expected, observed_reasons: observed,
    missing_reasons: expected.filter(r => !observed.includes(r)),
    unexpected_reasons: observed.filter(r => !expected.includes(r)),
    mutated_counts: result.counts, applicable_cases: result.applicable_cases,
  };
}

export function runCheck(ctx) {
  const input = {
    manifest: `${ctx.paths.H}/contracts/expected-v5.json`,
    seal: `${ctx.paths.Q}/expected.sha256`,
    fixture: `${ctx.fixtureDir}/scenarios.json`,
    freeze: `${ctx.outDir}/freeze.json`,
  };
  const { data: fixture, sha256: fixtureHash } = readJsonFile(input.fixture);
  const { data: frozen } = readJsonFile(input.freeze);
  const { data: doc, sha256, bytes } = readJsonFile(input.manifest);
  const seal = readFileBytesSafe(input.seal).toString('utf8').trim();
  const sealHash = sha256File(input.seal).sha256;
  const inspected = inspectExpectations(doc, fixture);
  const errors = [...inspected.reasons];
  if (doc.run_id !== ctx.runId || frozen.run_id !== ctx.runId) errors.push('RUN_ID_MISMATCH');
  if (fixtureHash !== frozen.fixture_sha256) errors.push('FIXTURE_HASH_MISMATCH');
  if (sha256 !== seal || sha256 !== frozen.expected_sha256 || bytes !== frozen.expected_bytes) errors.push('MANIFEST_HASH_MISMATCH');
  if (sealHash !== frozen.seal_sha256) errors.push('SEAL_HASH_MISMATCH');
  if (!equal(doc.sources, frozen.sources)) errors.push('PROVENANCE_MISMATCH');
  if (!equal(inspected.counts, frozen.verified_before_seal.counts)) errors.push('PRESEAL_COUNT_MISMATCH');
  const negative = ctx.mode === 'failure';
  const cases = [];
  if (!negative) {
    cases.push({ name: 'sealed_v4_obligations', passed: !errors.length, expected_reasons: [], observed_reasons: errors });
  } else if (!errors.length) {
    for (const spec of fixture.failure_cases) cases.push(exerciseCopy(ctx, input.manifest, sha256, fixture, spec));
  }
  const after = sha256File(input.manifest).sha256;
  const afterSeal = sha256File(input.seal).sha256;
  if (after !== sha256 || afterSeal !== sealHash) errors.push('INPUT_CHANGED_DURING_RUN');
  const passed = !errors.length && cases.length > 0 && cases.every(c => c.passed);
  return {
    status: passed ? 'PASS' : 'FAIL', input, cases,
    executed_commands: [{ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: passed ? 0 : 1 }],
    expected: {
      minimum_headings: fixture.minimum_headings, required_predicates: fixture.required_predicates,
      manifest_sha256: frozen.expected_sha256, seal_sha256: frozen.seal_sha256,
      cases: negative ? fixture.failure_cases : ['sealed_v4_obligations'],
    },
    observed: {
      ...inspected, reasons: errors, bytes, manifest_sha256: sha256, sealed_value: seal,
      seal_sha256: sealHash, hash_match: sha256 === seal, manifest_sha256_after: after, seal_sha256_after: afterSeal,
      atoms_exceed_headings: inspected.counts.total.atoms > inspected.counts.total.headings,
    },
    raw_evidence: Object.values(input),
    cleanup: cases.filter(c => c.temp_dir).map(c => ({ path: c.temp_dir, removed: c.cleaned_up })),
  };
}
