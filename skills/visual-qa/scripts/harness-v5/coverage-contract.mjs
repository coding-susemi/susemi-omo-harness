import { isDeepStrictEqual as equal } from 'node:util';
import { readFileBytesSafe, readJsonFile, sha256Buffer, sha256File } from './lib/io.mjs';

const KEY = ['pass', 'rule', 'predicate', 'case', 'region', 'state'];
const SOURCES = {
  'compose-hit-width': ['3'],
  'compose-hit-height': ['3'],
  'compose-hit-separation': ['3'],
  'geometry-v5-corners': ['3', '4'],
};

// Closed list, independent of executors.json. Geometry probes cannot discharge
// text identity, universal overlap, visual asset or behavioral obligations.
const PROVEN = new Map([
  ...['A', 'B'].flatMap(pass => [
    [`${pass}|Major #2|target_width|android|hit-target|interactive`, 'compose-hit-width'],
    [`${pass}|Major #2|target_height|android|hit-target|interactive`, 'compose-hit-height'],
    [`${pass}|Major #2|hit_separation|android|neighbour-hits|interactive`, 'compose-hit-separation'],
  ]),
  ['B|HIG:D4|no_waiver|android|adjacent-bar-buttons|interactive', 'compose-hit-separation'],
  ['B|HIG:F2|concentric|target|nested-corners|rendered', 'geometry-v5-corners'],
]);

function androidProof(doc, paths, files) {
  const apps = ['ev-exhaust-android', 'delivery-copilot-android', 'voice-live-chat-android'];
  const measures = [];
  for (const app of apps) {
    const lane = doc.observed?.[app];
    const report = lane?.report;
    const pin = doc.expected?.[app];
    if (!pin || !report || !/^[a-f0-9]{64}$/.test(report.sha256) ||
        report.tests !== pin.tests || !report.tests || report.failures !== 0 || report.errors !== 0 ||
        report.skipped !== 0 || !report.witness_lines || report.witness_sha256 !== pin.witness_sha256 ||
        !equal(report.reasons, []) || !equal(lane.measurements, pin.measurements)) return false;
    // The live Gradle XML is overwritten on rerun; authenticate the immutable archive.
    const xml = `${paths.Q}/3/xml/${report.sha256}.xml`;
    const receipt = `${paths.EV5}/todo3-${app.replace(/-android$/, '')}.json`;
    files.push(xml, receipt);
    if (sha256File(xml).sha256 !== report.sha256 || sha256File(receipt).sha256 !== pin.lane_sha256) return false;
    measures.push(lane.measurements);
  }
  const [ev, delivery, voice] = measures;
  return equal(ev.annulus_verdicts, ['HB7', 'Major #2', 'PASS', 'UNMEASURED']) &&
    equal(ev.annulus_gap_dp, [-2, 4, 8, null]) && ev.gap_dp === 8 && ev.hits_dp[0][1] === 48 &&
    equal(delivery.corner_verdicts, ['PASS', 'PASS', 'FAIL', 'FAIL']) &&
    equal(delivery.min_sides_dp, [48, 48]) && equal(delivery.min_gaps_dp, [8, 8]) &&
    delivery.gap_misses > 0 && delivery.shift_ended && voice.dispatch_count === 9 &&
    equal(voice.hit_dp, [53, 48]) && equal(voice.gaps_dp, [8, 8, 8, 8]);
}

function webProof(doc, paths, files) {
  const rule = `${paths.D}/rules/layout/geometry-v5.ts`;
  const rows = doc.cases.filter(c => c.case_id);
  files.push(rule);
  const hash = sha256File(rule).sha256;
  return doc.raw_evidence.some(r => r.path === rule && r.sha256 === hash) &&
    doc.observed?.tests?.passed > 0 && doc.observed.executions === 32 &&
    rows.length === 8 && new Set(rows.map(c => c.case_id)).size === 8 &&
    rows.every((c, i) => {
      const { case_id, ...conditions } = c.observed;
      return case_id === c.case_id && equal(conditions, doc.expected.matrix[i]) &&
        !c.measurementError && c.rules.includes('geometry-v5-corners') &&
        c.metrics?.corner?.maxDistance === 0 && c.metrics.corner.outerF > 0 && c.metrics.corner.innerF > 0;
    });
}

function verifyProof(id, paths, run, files) {
  const file = `${paths.Q}/${id}/happy.json`;
  const check = `${paths.H}/checks/${id}.mjs`;
  files.push(file, check);
  const { data: doc, sha256 } = readJsonFile(file);
  const ok = doc.id === id && doc.run_id === run && doc.mode === 'happy' && doc.status === 'PASS' &&
    doc.exit_code === 0 && equal(doc.contract_violations, []) && doc.cases?.length === (id === '3' ? 3 : 10) &&
    doc.cases.every(c => c.passed === true) && doc.build_info?.check_script_sha256 === sha256File(check).sha256 &&
    (id === '3' ? androidProof(doc, paths, files) : webProof(doc, paths, files));
  return { file, sha256, ok };
}

export function validateExecutors(expected, executors, proofs) {
  const errors = [];
  if (executors?.schema !== 'harness-v5-executors-v1' || !equal(executors.key, KEY) ||
      !equal(executors.proof_sources, SOURCES) || !Array.isArray(executors.atoms)) return ['EXECUTOR_SCHEMA'];
  const byId = new Map(expected.atoms.map(a => [a.id, a]));
  const seen = new Set();
  for (const row of executors.atoms) {
    const id = row?.id;
    const atom = byId.get(id);
    if (!atom) {
      errors.push(`EXTRA_EXECUTOR:${id}`);
      continue;
    }
    if (seen.has(id)) errors.push(`DUPLICATE_EXECUTOR:${id}`);
    seen.add(id);
    if (row.executor === 'deterministic-lint') {
      const check = PROVEN.get(id);
      if (!check || row.check_id !== check || !SOURCES[check].every(n => proofs?.[n]?.ok === true)) {
        errors.push(`UNPROVEN_LINT:${id}`);
      }
    } else if (row.executor !== 'vlm-rubric' || row.check_id !== `${atom.rule}/${atom.predicate}`) {
      errors.push(`INVALID_EXECUTOR:${id}`);
    }
  }
  for (const id of byId.keys()) if (!seen.has(id)) errors.push(`MISSING_EXECUTOR:${id}`);
  return errors;
}

export function validateRubrics(expected, commercial, hig) {
  const errors = [];
  const bytes = { 'commercial-rubric-v5.md': Buffer.byteLength(commercial), 'hig-checklist-v5.md': Buffer.byteLength(hig) };
  if (bytes['commercial-rubric-v5.md'] > 9300) errors.push('COMMERCIAL_BYTE_CAP');
  if (bytes['hig-checklist-v5.md'] > 14900) errors.push('HIG_BYTE_CAP');
  const actual = [
    ...Array.from(commercial.matchAll(/^\| (HB\d+) \|/gm), m => m[1]),
    ...Array.from(commercial.matchAll(/^(\d+)\. \*\*/gm), m => `Major #${m[1]}`),
    ...Array.from(hig.matchAll(/^- ([A-J]\d+) /gm), m => `HIG:${m[1]}`),
  ];
  const required = [...new Set(expected.headings.map(h => h.rule))];
  if (!equal(actual.sort(), required.sort())) errors.push('RUBRIC_IDS');
  for (const term of ['tastecheck', 'Unified Grading Schema', 'FAIL | BLOCKED | NEEDS WORK',
    'REVISE | REVISE | NEEDS WORK', 'INCOMPLETE | NEEDS HUMAN REVIEW', 'PASS | CLEAR | GOOD']) {
    if (!commercial.includes(term)) errors.push(`GRADING:${term}`);
  }
  if (!hig.includes('Apache-2.0, Copyright 2025 Paul Bakaus') || !hig.includes('pbakaus/impeccable') ||
      !hig.includes('ATTRIBUTION.md')) errors.push('HIG_ATTRIBUTION');
  for (const id of ['D1', 'D4']) {
    const line = hig.split('\n').find(s => s.startsWith(`- ${id} `)) ?? '';
    if (!line.includes('≥48×48dp and ≥8dp separation') || !line.includes('iOS/Web') ||
        (id === 'D4' && (!line.includes('permission, not obligation') || !line.includes('not a density mode') ||
          !line.includes('separated both pass; overlap always fails')))) errors.push(`PLATFORM:${id}`);
  }
  if (/commercial-rubric-v4|hig-checklist-a-j|qa-pass-templates\.md|mobile-craft-v4/.test(commercial + hig)) {
    errors.push('REPLAY_DEPENDENCY');
  }
  return { bytes, errors, distinct_rules: actual.length };
}

// Run-scoped entry point: use the runner's ctx.paths. Never read legacy sources
// named in expected.sources; the digest is a separate, pre-candidate input.
export function loadCoverage(paths) {
  const files = [
    `${paths.H}/contracts/expected-v5.json`, `${paths.Q}/expected.sha256`,
    `${paths.H}/contracts/executors.json`, `${paths.V}/references/commercial-rubric-v5.md`,
    `${paths.V}/references/hig-checklist-v5.md`,
  ];
  const [manifest, seal, mapping, commercial, hig] = files.map(readFileBytesSafe);
  const sha256 = sha256Buffer(manifest);
  if (seal.toString('utf8').trim() !== sha256) throw new Error('EXPECTED_SEAL_MISMATCH');
  const expected = JSON.parse(manifest);
  if (!equal(expected.key, KEY) || expected.schema !== 'harness-v5-expected-v1' ||
      expected.run_id !== paths.Q.split('/').at(-1) || expected.atoms.length !== 741 ||
      new Set(expected.atoms.map(a => a.id)).size !== 741 ||
      !expected.atoms.every(a => a.id === KEY.map(k => a[k]).join('|'))) throw new Error('EXPECTED_CONTRACT');
  const proofs = Object.fromEntries(['3', '4'].map(id => [id, verifyProof(id, paths, expected.run_id, files)]));
  const rubrics = validateRubrics(expected, commercial.toString('utf8'), hig.toString('utf8'));
  const executors = JSON.parse(mapping);
  const errors = [...rubrics.errors, ...validateExecutors(expected, executors, proofs)];
  return { expected, sha256, executors, proofs, rubrics, errors, files };
}
