import { isDeepStrictEqual as equal } from 'node:util';
import { compareCoverage, lintVerdict } from '../../coverage.mjs';
import { readFileBytesSafe, readJsonFile } from '../../lib/io.mjs';

// These are inputs to the accounting checker, not model responses or UI
// approvals. Only the measurement probes below consume actual runtime data.
export function unreviewed(bindings) {
  return bindings.map(binding => ({
    ...binding, verdict: 'UNVERIFIED', reason: 'Not exercised by this accounting fixture',
  }));
}

export function observe(rows, id, capture, verdict, evidence, extra = {}) {
  const row = rows.find(r => r.id === id);
  if (!row) throw new Error(`CONTROL_ID_NOT_MAPPED:${id}`);
  delete row.reason;
  Object.assign(row, { capture, execution: 'EXECUTED', verdict, evidence }, extra);
}

export function summary(result) {
  return {
    denominator: result.denominator, counts: result.counts, complete: result.complete,
    hard: result.hard, major: result.major, reasons: result.reasons,
    unverified: result.unverified.length, misses: result.misses, findings: result.findings,
  };
}

// The pre-transfer route describes the old assignment, not a claimed VLM run.
function measureTransfer(contract, failure) {
  const { executors, proofs } = contract;
  const android = readJsonFile(proofs['3'].file).data.observed;
  const web = readJsonFile(proofs['4'].file).data;
  const voice = android['voice-live-chat-android'].measurements;
  const archive = app => contract.files.find(p => p.endsWith(`/xml/${android[app].report.sha256}.xml`));
  const evXml = readFileBytesSafe(archive('ev-exhaust-android')).toString('utf8');
  const evHit = {
    platform: 'Android', dispatch: /EV5 ringPx=.*rays=.*speed.*code=TARGET/.test(evXml),
    width_dp: Number(/bandWidthPx=([\d.]+) code=TARGET/.exec(evXml)?.[1]) / 2,
    gap_dp: Number(/start_stop_button innerPx=[\d.]+ signedGapPx=([\d.]+)/.exec(evXml)?.[1]) / 2,
  };
  const badge = android['delivery-copilot-android'].measurements.product_findings;
  const [width, height] = voice.hit_dp;
  const voiceHit = {
    platform: 'Android', dispatch: voice.dispatch_count > 0,
    width_dp: width, height_dp: height, gap_dp: Math.min(...voice.gaps_dp),
  };
  const before = {
    ...contract, executors: { ...executors, atoms: contract.expected.atoms.map(a =>
      ({ id: a.id, executor: 'vlm-rubric', check_id: `${a.rule}/${a.predicate}` })) },
  };
  const prior = unreviewed(before.executors.atoms);
  const after = unreviewed(executors.atoms);
  const measured = [];
  for (const binding of executors.atoms.filter(b => b.executor === 'deterministic-lint')) {
    const { id, check_id } = binding;
    const corner = check_id === 'geometry-v5-corners';
    const bar = id.includes('|HIG:D4|');
    const validHeight = check_id === 'compose-hit-height';
    // An annulus is not an adjacent bar or a rectangular height measurement.
    const annulus = failure && !bar && !validHeight;
    let measurement = annulus ? evHit : voiceHit;
    let capture = archive(annulus ? 'ev-exhaust-android' : 'voice-live-chat-android');
    if (corner) {
      capture = failure ? archive('delivery-copilot-android') : web.observed.captures[0].png;
      measurement = failure
        ? { platform: 'Android', max_distance_px: badge.center_distance_px }
        : { platform: 'Web', max_distance_px: web.cases[2].metrics.corner.maxDistance };
    }
    const reference = failure && !bar && !validHeight ? 'FAIL' : 'PASS';
    const observed = lintVerdict(check_id, measurement);
    const detail = JSON.stringify(measurement);
    observe(prior, id, capture, reference, detail);
    observe(after, id, capture, observed, detail, { measurement });
    measured.push({ id, check_id, capture, measurement, reference, observed });
  }
  const original = compareCoverage(before, prior);
  const moved = compareCoverage(contract, after);
  return { original, moved, prior, after, measured };
}

function barFailures([platform, width, height, gap], transfer) {
  if (![width, height, gap].every(Number.isFinite)) return ['UNVERIFIED'];
  const failures = [];
  const android = platform === 'Android';
  const sample = { platform, width_dp: width, height_dp: height, gap_dp: gap, dispatch: true };
  const below = (check, value, floor) => android && transfer
    ? lintVerdict(check, sample) === 'FAIL' : value < floor;
  if (below('compose-hit-width', width, android ? 48 : 44)) failures.push('D1_WIDTH');
  if (below('compose-hit-height', height, android ? 48 : 44)) failures.push('D1_HEIGHT');
  if (gap < 0) failures.push('HB7');
  if (android && below('compose-hit-separation', gap, 8)) failures.push('SEPARATION');
  return failures;
}

export function deliveryFaults({ ink_end, bar_start, hit, row }) {
  const gap = bar_start - ink_end;
  const overlap = Math.min(hit[1], row[1]) - Math.max(hit[0], row[0]);
  const defects = [];
  if (gap <= 6) defects.push('gap_le_6dp');
  if (overlap > 0) defects.push('hit_content_overlap_gt_zero');
  return { gap, overlap, defects };
}

function routes(rows) {
  const count = (pass, executor) => rows.filter(r => r.id.startsWith(`${pass}|`) && r.executor === executor).length;
  return Object.fromEntries(['A', 'B'].map(pass =>
    [pass, { lint: count(pass, 'deterministic-lint'), vlm: count(pass, 'vlm-rubric') }]));
}

export function happy(contract, fixture) {
  const cases = [];
  const artifacts = {};
  const base = contract.expected.atoms;
  const ids = base.map(a => a.id);
  const { A, B, total } = fixture.denominator;
  const record = (name, passed, observed) => cases.push({ name, passed, observed });
  record('sealed_allocation', base.length === total && base.filter(a => a.pass === 'A').length === A &&
    base.filter(a => a.pass === 'B').length === B && contract.expected.headings.length === 110 &&
    contract.errors.length === 0 && equal(ids, contract.executors.atoms.map(a => a.id)), contract.expected.counts);
  const empty = compareCoverage(contract, []);
  record('empty_evidence_cannot_pass', empty.counts.MISS === total && !empty.complete, empty.counts);
  for (const failure of [false, true]) {
    const name = failure ? 'product_measurement_failures_preserved' : 'mechanical_transfer';
    const { original, moved, prior, after, measured } = measureTransfer(contract, failure);
    const same = equal(original.links, moved.links) && equal(summary(original), summary(moved));
    const before = routes(prior);
    const transferred = routes(after);
    const expectedFailures = failure ? 5 : 0;
    record(name, same && !moved.reasons.length && moved.denominator === total &&
      equal(before, { A: { lint: 0, vlm: A }, B: { lint: 0, vlm: B } }) &&
      equal(transferred, { A: { lint: 3, vlm: A - 3 }, B: { lint: 5, vlm: B - 5 } }) &&
      measured.length === 8 && measured.every(m => m.reference === m.observed) &&
      moved.counts.FAIL === expectedFailures && moved.counts.PASS === 8 - expectedFailures &&
      moved.counts.UNVERIFIED === total - 8 && !moved.complete && moved.major === (failure ? 3 : 0),
    { same, before, transferred, baseline: summary(original), after: summary(moved), measured });
    artifacts[name] = { baseline_control: prior, after, links: moved.links, findings: moved.findings };
  }
  for (const values of fixture.bars) {
    const [platform, width, height, gap, required] = values;
    const before = barFailures(values, false);
    const after = barFailures(values, true);
    record(`bar_${platform}_${width}_${height}_${gap}`, equal(required, before) && equal(before, after),
      { platform, width, height, gap, required, before, after });
  }
  for (const [gap, overlap, required] of fixture.delivery) {
    const actual = deliveryFaults({ ink_end: 0, bar_start: gap, hit: [0, 48], row: [48 - overlap, 72] });
    record(`HB7_gap_${gap}_overlap_${overlap}`, equal(required, actual.defects), { required, ...actual });
  }
  return { cases, artifacts };
}
