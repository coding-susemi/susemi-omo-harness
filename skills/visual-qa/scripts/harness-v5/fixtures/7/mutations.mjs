import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { compareCoverage, validateExecutors, validateRubrics } from '../../coverage.mjs';
import { readFileBytesSafe, readJsonFile, writeJsonAtomic } from '../../lib/io.mjs';
import { normalizePosix } from '../../lib/paths.mjs';
import { deliveryFaults, observe, unreviewed } from './controls.mjs';

const sameReasons = (a, b) => equal([...a].sort(), [...b].sort());
const miss = id => `MISS:${id}`;

// Every mutation gets a fresh serialized control, fault and restored replay.
// Compare the whole reason multiset, not just inclusion of a required token.
function isolate(name, control, mutate, inspect, wanted) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhv5-qa7-'));
  const source = path.join(dir, 'control.json');
  const file = path.join(dir, 'candidate.json');
  const reset = () => {
    fs.copyFileSync(source, file);
    return readJsonFile(file);
  };
  let record;
  try {
    writeJsonAtomic(source, control);
    const clean = reset();
    const initial = inspect(clean.data, false);
    writeJsonAtomic(file, mutate(clean.data));
    const changed = readJsonFile(file);
    const actual = inspect(changed.data, true);
    const restored = reset();
    const final = inspect(restored.data, false);
    const isolated = clean.sha256 === readJsonFile(source).sha256 && changed.sha256 !== clean.sha256;
    const valid = isolated && initial.valid && !initial.reasons.length && actual.valid &&
      restored.sha256 === clean.sha256 && equal(initial, final) && sameReasons(wanted, actual.reasons);
    record = {
      name, isolated_copy_used: isolated, temp_dir: normalizePosix(dir),
      clean_sha256: clean.sha256, mutated_sha256: changed.sha256, restored_sha256: restored.sha256,
      clean_reasons: initial.reasons, restored_reasons: final.reasons,
      expected_reasons: wanted, observed_reasons: actual.reasons,
      unexpected_reasons: actual.reasons.filter(r => !wanted.includes(r)),
      missing_reasons: wanted.filter(r => !actual.reasons.includes(r)), actual, passed: valid,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  record.cleaned_up = !fs.existsSync(dir);
  record.passed &&= record.cleaned_up;
  return record;
}

function withBlocker(contract, fixture) {
  const rows = unreviewed(contract.executors.atoms);
  // A constant unrelated blocker ensures any "there is a FAIL" shortcut loses.
  observe(rows, fixture.other_blocker, 'control/night', 'FAIL', 'Foreground and background both #111');
  return rows;
}

function splitRows(contract, fixture) {
  const rows = withBlocker(contract, fixture);
  for (const pass of ['A', 'B']) {
    observe(rows, `${pass}|HB7|metrics_gap_le_6dp|neg2-r09v2-spacing|metrics-action-bar|active-nav-solo`,
      'control/neg2', 'FAIL', '724dp - 719.25dp = 4.75dp');
    observe(rows, `${pass}|HB7|expand_content_overlap_gt_zero|neg2-r09v2-spacing|expand-vs-current-order|active-nav-solo`,
      'control/neg2', 'FAIL', '[624,672) and [666,696) intersect for 6dp');
  }
  observe(rows, fixture.na, 'scenarios.json#bars', 'N/A', 'All bar controls in this matrix are iOS, Web or Android',
    { applicable: false, reason: 'No macOS split view' });
  observe(rows, fixture.lint, 'scenarios.json#Android', 'PASS', '48dp dispatched width',
    { measurement: { platform: 'Android', width_dp: 48, dispatch: true } });
  return rows;
}

function evidenceCases(contract, fixture) {
  const base = splitRows(contract, fixture);
  const inspect = rows => {
    const result = compareCoverage(contract, rows);
    const spacing = result.findings.find(f => f.key[3] === 'metrics-action-bar');
    const overlap = result.findings.find(f => f.key[3] === 'expand-vs-current-order');
    const splitMiss = result.misses.includes(fixture.remove.spacing_retained_overlap_deleted[0]);
    return {
      reasons: result.reasons, counts: result.counts, hard: result.hard, major: result.major,
      misses: result.misses, spacing, overlap,
      valid: !result.complete && result.hard === 3 && equal(spacing?.links.map(l => l.pass), ['A', 'B']) &&
        equal(overlap?.links.map(l => l.pass), splitMiss ? ['B'] : ['A', 'B']),
    };
  };
  const cases = Object.entries(fixture.remove).map(([name, ids]) => {
    const retain = name === 'spacing_retained_overlap_deleted'
      ? r => r.id !== 'A|HB7|expand_content_overlap_gt_zero|neg2-r09v2-spacing|expand-vs-current-order|active-nav-solo'
      : r => r.id.split('|')[1] !== `HIG:${name.slice(7)}`;
    return isolate(name, base, rows => rows.filter(retain), inspect, ids.map(miss));
  });
  const changes = [
    ['na_without_evidence', fixture.na, { evidence: ' ' }, 'NA_EVIDENCE_MISSING'],
    ['na_without_reason', fixture.na, { reason: '' }, 'NA_REASON_MISSING'],
    ['unobservable_as_na', fixture.na, { observable: false }, 'NOT_OBSERVED'],
    ['unobserved_as_na', fixture.na, { observed: false }, 'NOT_OBSERVED'],
    ['unmeasured_as_na', fixture.na, { measurement: { status: 'UNMEASURED' } }, 'NOT_OBSERVED'],
    ['traced_as_pass', fixture.lint, { execution: 'TRACED' }, 'NOT_OBSERVED'],
    ['unmeasured_lint', fixture.lint, { measurement: { platform: 'Android', width_dp: 48, dispatch: false } }, 'UNMEASURED'],
    ['contradictory_lint_status', fixture.lint, {
      measurement: { platform: 'Android', width_dp: 48, dispatch: true, status: 'FAIL' },
    }, 'LINT_MISMATCH'],
    ['false_lint_pass', fixture.lint, { measurement: { platform: 'Android', width_dp: 47, dispatch: true } }, 'LINT_MISMATCH'],
    ['wrong_pass', fixture.lint, { pass: 'B' }, 'ATOM_KEY_MISMATCH'],
  ];
  for (const [name, id, patch, reason] of changes) {
    cases.push(isolate(name, base, rows => rows.map(r => r.id === id ? { ...r, ...patch } : r),
      (rows, fault) => {
        const result = inspect(rows);
        const verdict = compareCoverage(contract, rows).links.find(link => link.id === id).verdict;
        const expected = name === 'false_lint_pass' ? 'FAIL' : 'UNVERIFIED';
        return { ...result, verdict, valid: result.valid && (!fault || verdict === expected) };
      }, [`${reason}:${id}`]));
  }
  cases.push(isolate('extra_atom', base, rows => [...rows, { id: 'outside' }], inspect, ['EXTRA:outside']));
  cases.push(isolate('duplicate_atom', base, rows => [...rows, rows.find(r => r.id === fixture.lint)],
    inspect, [`DUPLICATE:${fixture.lint}`]));
  const instances = base.flatMap(row => row.id !== fixture.other_blocker ? row :
    ['day', 'night'].map(occurrence => ({ ...row, occurrence, capture: `control/${occurrence}` })));
  cases.push(isolate('missing_second_occurrence', instances, rows => rows.filter(r => r.occurrence !== 'night'), rows => {
    const result = compareCoverage(contract, rows, { occurrences: { [fixture.other_blocker]: ['day', 'night'] } });
    return { reasons: result.reasons, valid: result.denominator === 742 && !result.complete, hard: result.hard };
  }, [miss(`${fixture.other_blocker}@night`)]));
  return cases;
}

// Independently interpret input records. Expected target IDs are supplied
// separately in scenarios.json; no expected ID is used to manufacture a hit.
function appRows(contract, fixture, name, input) {
  const rows = withBlocker(contract, fixture);
  const mark = (id, failed) => observe(rows, id, `fixture/${name}`, failed ? 'FAIL' : 'PASS', JSON.stringify(input));
  if (name.startsWith('delivery_')) {
    const { defects } = deliveryFaults(input);
    for (const pass of ['A', 'B']) {
      mark(`${pass}|HB7|gap_le_6dp|mobile|content-action-bar|rendered`, defects.includes('gap_le_6dp'));
      mark(`${pass}|HB7|hit_content_overlap_gt_zero|target|hit-vs-content|interactive`,
        defects.includes('hit_content_overlap_gt_zero'));
    }
  } else if (name === 'ev_tag_loss') {
    mark('B|HIG:E3|status_non_color_cue|target|status|rendered', input.color && !input.tag);
  } else if (name === 'ev_approved_badge_loss') {
    const absent = !input.assets.includes('stage-badge');
    mark('B|HIG:F4|preserved|target|stage-badge|rendered', absent);
    for (const pass of ['A', 'B']) mark(`${pass}|HB6|omitted|target|approved-asset|rendered`, absent);
  } else if (name === 'voice_switch_then_old_response') {
    const { held, selected, settled, released, shown } = input;
    if (held !== released || settled !== selected || selected === held) throw new Error('INVALID_SWITCH_SEQUENCE');
    mark('A|HIG:H15|response_target|Switch|current-target|release-A-after-B', shown === released);
    mark('A|HIG:H15|current_data|Switch|current-target|release-A-after-B', shown !== selected);
  } else throw new Error(`UNKNOWN_APP_CONTROL:${name}`);
  return rows;
}

function appCases(contract, fixture) {
  return fixture.faults.map(({ name, control, inject, targets }) => {
    const stale = appRows(contract, fixture, name, control);
    return isolate(name, control, state => ({ ...state, ...inject }), (state, fault) => {
      const requiredFailures = fault ? targets : [];
      const fresh = compareCoverage(contract, appRows(contract, fixture, name, state), { requiredFailures });
      // A stale "PASS" response with the unrelated hard failure intact must
      // score a MISS per required ID, not credit for catching the other fault.
      const missed = compareCoverage(contract, stale, { requiredFailures });
      const detected = fresh.links.filter(l => l.verdict === 'FAIL' && l.id !== fixture.other_blocker).map(l => l.id);
      return {
        input: state, requiredFailures, detected, detected_reasons: fresh.reasons,
        findings: fresh.findings, other_blockers_retained: missed.hard, misses: missed.misses,
        reasons: missed.reasons,
        valid: fresh.reasons.length === 0 && sameReasons(detected, requiredFailures) &&
          missed.hard === 1 && sameReasons(missed.misses, requiredFailures),
      };
    }, targets.map(miss));
  });
}

function contractCases(contract, fixture, paths) {
  const { expected, executors, proofs } = contract;
  const inspect = input => ({ valid: true, reasons: validateExecutors(expected, input, proofs) });
  const cases = [];
  for (const [kind, id, patch, code] of [
    ['unproven_transfer', fixture.unproven, { executor: 'deterministic-lint', check_id: 'geometry-v5-corners' }, 'UNPROVEN_LINT'],
    ['wrong_lint_check', fixture.lint, { check_id: 'compose-hit-height' }, 'UNPROVEN_LINT'],
    ['missing_check_id', fixture.unproven, { check_id: '' }, 'INVALID_EXECUTOR'],
  ]) {
    cases.push(isolate(kind, executors, map => {
      Object.assign(map.atoms.find(a => a.id === id), patch);
      return map;
    }, inspect, [`${code}:${id}`]));
  }
  cases.push(isolate('missing_executor', executors, map =>
    ({ ...map, atoms: map.atoms.filter(r => r.id !== fixture.lint) }), inspect, [`MISSING_EXECUTOR:${fixture.lint}`]));
  cases.push(isolate('duplicate_executor', executors, map =>
    ({ ...map, atoms: [...map.atoms, map.atoms.find(r => r.id === fixture.lint)] }), inspect, [`DUPLICATE_EXECUTOR:${fixture.lint}`]));
  cases.push(isolate('extra_executor', executors, map =>
    ({ ...map, atoms: [...map.atoms, { id: 'outside' }] }), inspect, ['EXTRA_EXECUTOR:outside']));
  cases.push(isolate('unavailable_web_proof', proofs, data => ({ ...data, 4: { ...data[4], ok: false } }),
    p => ({ valid: true, reasons: validateExecutors(expected, executors, p) }),
    ['UNPROVEN_LINT:B|HIG:F2|concentric|target|nested-corners|rendered']));
  const docs = Object.keys(fixture.budget).map(n => readFileBytesSafe(`${paths.V}/references/${n}`).toString('utf8'));
  for (const [i, code] of ['COMMERCIAL_BYTE_CAP', 'HIG_BYTE_CAP'].entries()) {
    cases.push(isolate(code, docs, texts => {
      texts[i] += ' '.repeat(Object.values(fixture.budget)[i] + 1 - Buffer.byteLength(texts[i]));
      return texts;
    }, texts => ({ valid: true, reasons: validateRubrics(expected, ...texts).errors }), [code]));
  }
  return cases;
}

export function failure(contract, fixture, paths) {
  return [...evidenceCases(contract, fixture), ...appCases(contract, fixture), ...contractCases(contract, fixture, paths)];
}
