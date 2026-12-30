import { validateExecutors } from './coverage-contract.mjs';
export { loadCoverage, validateExecutors, validateRubrics } from './coverage-contract.mjs';

const text = value => typeof value === 'string' && value.trim().length > 0;
const checkKey = (id, occurrence) => JSON.stringify([id, occurrence]);
const label = (id, occurrence) => occurrence === null ? id : `${id}@${occurrence}`;
const hard = rule => /^HB[1-7]$/.test(rule);
const unavailable = item => item?.observable === false || item?.observed === false ||
  /^(?:UNMEASURED|UNVERIFIED|TRACED|INCOMPLETE)(?:$|:)/.test(item?.status);

// Registry eligibility is not evidence for the current surface. Require the
// corresponding executed measurement; no extrapolation to unsupported targets.
export function lintVerdict(check, sample) {
  if (!sample || unavailable(sample)) return 'UNVERIFIED';
  const { platform, width_dp, height_dp, gap_dp, max_distance_px } = sample;
  if (check === 'geometry-v5-corners') {
    if (!['Android', 'Web'].includes(platform) || !Number.isFinite(max_distance_px) ||
        max_distance_px < 0) return 'UNVERIFIED';
    return max_distance_px > 1 ? 'FAIL' : 'PASS';
  }
  if (platform !== 'Android' || sample.dispatch !== true) return 'UNVERIFIED';
  const measure = new Map([
    ['compose-hit-width', [width_dp, 48]],
    ['compose-hit-height', [height_dp, 48]],
    ['compose-hit-separation', [gap_dp, 8]],
  ]).get(check);
  if (!measure || !Number.isFinite(measure[0])) return 'UNVERIFIED';
  return measure[0] < measure[1] ? 'FAIL' : 'PASS';
}

// Additional preassigned occurrences expand a selector, never erase one.
// A missing assignment list defaults to one obligation per sealed ID.
function inventory(expected, occurrences, failures, errors) {
  const slots = new Map();
  const ids = new Set(expected.atoms.map(a => a.id));
  for (const id of Object.keys(occurrences)) if (!ids.has(id)) errors.push(`EXTRA_ASSIGNMENT:${id}`);
  for (const atom of expected.atoms) {
    const { id } = atom;
    let names = [null];
    if (Object.hasOwn(occurrences, id)) {
      const group = occurrences[id];
      if (!Array.isArray(group) || !group.length || !group.every(text) || new Set(group).size !== group.length) {
        errors.push(`INVALID_ASSIGNMENT:${id}`);
      } else names = group;
    }
    for (const name of names) {
      slots.set(checkKey(id, name), { atom, occurrence: name, key: label(id, name), witnesses: [], required: false });
    }
  }
  for (const target of failures) {
    const { id, occurrence = null } = typeof target === 'string' ? { id: target } : target;
    const slot = slots.get(checkKey(id, occurrence));
    if (!slot || slot.required) errors.push(`INVALID_TARGET:${label(id, occurrence)}`);
    else slot.required = true;
  }
  return slots;
}

function inspect(slot, row, executor, errors) {
  const { atom, key } = slot;
  const invalid = code => {
    errors.push(`${code}:${key}`);
    return 'UNVERIFIED';
  };
  for (const field of ['pass', 'rule', 'predicate', 'case', 'region', 'state']) {
    if (Object.hasOwn(row, field) && row[field] !== atom[field]) return invalid('ATOM_KEY_MISMATCH');
  }
  if (!executor || row.executor !== executor.executor || row.check_id !== executor.check_id) {
    return invalid('EXECUTOR_MISMATCH');
  }
  if (row.verdict === 'UNVERIFIED' || row.verdict === 'UNMEASURED') {
    return text(row.reason) ? 'UNVERIFIED' : invalid('UNVERIFIED_REASON_MISSING');
  }
  if (!['PASS', 'FAIL', 'N/A'].includes(row.verdict)) return invalid('INVALID_VERDICT');
  if (unavailable(row) || unavailable(row.measurement) || row.execution !== 'EXECUTED') return invalid('NOT_OBSERVED');
  if (row.verdict === 'N/A' && !text(row.reason)) return invalid('NA_REASON_MISSING');
  if (!text(row.evidence) || !text(row.capture)) {
    return invalid(row.verdict === 'N/A' ? 'NA_EVIDENCE_MISSING' : 'EVIDENCE_MISSING');
  }
  if (row.verdict === 'N/A') {
    if (row.applicable !== false || ['PASS', 'FAIL'].includes(row.measurement?.status)) return invalid('NA_NOT_EXCLUDED');
    return 'N/A';
  }
  if (row.applicable === false) return invalid('NONAPPLICABLE_VERDICT');
  if (executor.executor === 'deterministic-lint') {
    const computed = lintVerdict(executor.check_id, row.measurement);
    if (computed === 'UNVERIFIED') return invalid('UNMEASURED');
    const measured = row.measurement.status;
    if (row.verdict !== computed || (measured !== undefined && measured !== computed)) {
      if (computed === 'PASS') return invalid('LINT_MISMATCH');
      errors.push(`LINT_MISMATCH:${key}`);
    }
    return computed;
  }
  return row.verdict;
}

function cite(reports, atom, row, index) {
  const component = text(row.component) ? row.component : atom.region;
  const key = [row.capture, atom.state, atom.rule, component];
  const encoded = JSON.stringify(key);
  const report = reports.get(encoded) ?? { key, severity: 'major', links: [] };
  if (hard(atom.rule) || (atom.rule.startsWith('HIG:') && hard(row.hard_rule))) report.severity = 'hard';
  report.links.push({ id: atom.id, pass: atom.pass, occurrence: row.occurrence ?? null, evidence_index: index });
  reports.set(encoded, report);
}

/**
 * Input is an array of executed observations, not just a list of findings:
 * {id, occurrence?, executor, check_id, verdict, execution:"EXECUTED", capture,
 *  evidence, component?, measurement?, reason?, applicable?}. Missing evidence
 * never becomes PASS. N/A needs applicable:false, observed evidence and reason.
 * Supply independently assigned occurrences {id:[names...]} and requiredFailures
 * [id | {id,occurrence}] for known negative controls, never from findings.
 * Output links address the original evidence array. Not a product grading gate.
 */
export function compareCoverage(contract, evidence, { occurrences = {}, requiredFailures = [] } = {}) {
  const { expected, executors, proofs, rubrics } = contract;
  const reasons = [...rubrics.errors, ...validateExecutors(expected, executors, proofs)];
  const bindings = new Map(executors.atoms.map(row => [row.id, row]));
  const slots = inventory(expected, occurrences, requiredFailures, reasons);
  const reports = new Map();
  const links = [];
  const misses = [];
  const unverified = [];
  const counts = { PASS: 0, FAIL: 0, 'N/A': 0, UNVERIFIED: 0, MISS: 0 };
  for (const [index, row] of evidence.entries()) {
    const id = row?.id;
    const occurrence = row?.occurrence ?? null;
    const slot = slots.get(checkKey(id, occurrence));
    if (!slot) {
      reasons.push(`EXTRA:${label(id, occurrence)}`);
      continue;
    }
    if (slot.witnesses.length) reasons.push(`DUPLICATE:${slot.key}`);
    const verdict = inspect(slot, row, bindings.get(id), reasons);
    slot.witnesses.push({ evidence_index: index, verdict });
    if (verdict === 'FAIL') cite(reports, slot.atom, row, index);
  }
  // Evaluate each expected slot BEFORE report deduplication can influence any
  // coverage decision. Preserve cited failures even in a conflicting duplicate.
  for (const { key, atom, occurrence, required, witnesses } of slots.values()) {
    const detected = witnesses.some(w => w.verdict === 'FAIL');
    let verdict = detected ? 'FAIL' : witnesses[0]?.verdict;
    if (witnesses.some(w => w.verdict === 'UNVERIFIED')) unverified.push(key);
    if (witnesses.length === 0 || (required && !detected)) {
      reasons.push(`MISS:${key}`);
      misses.push(key);
      verdict = 'MISS';
    }
    counts[verdict]++;
    links.push({ id: atom.id, pass: atom.pass, occurrence, verdict, witnesses });
  }
  const findings = [...reports.values()];
  const hardCount = findings.filter(f => f.severity === 'hard').length;
  const applicable = counts.PASS + counts.FAIL;
  if (!applicable && counts['N/A'] === slots.size) reasons.push('EMPTY_APPLICABLE_SET');
  return {
    denominator: slots.size, sealed_atoms: expected.atoms.length, counts, misses, unverified, reasons,
    complete: !reasons.length && !unverified.length && applicable > 0,
    hard: hardCount, major: findings.length - hardCount, findings, links,
  };
}
