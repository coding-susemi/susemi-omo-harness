import { isDeepStrictEqual as equal } from 'node:util';
import { HarnessError, sha256String } from './io.mjs';

export const CANDIDATES = Object.freeze([12, 13, 14, 15]);
const digest = value => sha256String(JSON.stringify(value));

// Answers are keyed to a pre-labelled, non-test panel, never the review
// results. All four widths use nested prefixes of the same ordered panel.
export function calibrate(panel, testIds) {
  const trials = [];
  const invalid = reason => ({ K: null, trials, reasons: [reason] });
  if (!panel) return invalid('K_UNVERIFIED');
  const { samples, observations, split } = panel;
  if (split !== 'calibration' || !Array.isArray(samples) || samples.some(s => testIds.has(s.id))) {
    return invalid('CALIBRATION_OVERLAP');
  }
  if (samples.length !== 15 || new Set(samples.map(s => s.id)).size !== 15 ||
      samples.some(s => !s.id || !s.gold) || !Array.isArray(observations)) return invalid('K_UNVERIFIED');
  let K = null;
  for (const [index, width] of CANDIDATES.entries()) {
    const trial = observations[index];
    const expected = samples.slice(0, width);
    const answers = trial?.width === width && Array.isArray(trial.answers) ? trial.answers : [];
    const missing = expected.filter(s => !answers.some(a => a.id === s.id)).map(s => s.id);
    const incorrect = expected.filter(s => answers.some(a => a.id === s.id && a.answer !== s.gold)).map(s => s.id);
    const passed = answers.length === width && !missing.length && !incorrect.length;
    trials.push({ width, missing, incorrect, received: answers.length, passed });
    if (!passed) break;
    K = width;
  }
  return { K, trials, panel_sha256: digest(panel), reasons: K === null ? ['K_UNVERIFIED'] : [] };
}

export function partition(atoms, K) {
  if (!CANDIDATES.includes(K)) throw new HarnessError('K_RANGE', String(K));
  const groups = new Map();
  for (const atom of atoms) {
    const key = [atom.case, atom.pass, atom.role ?? atom.pass, atom.orientation ?? 'fixed'];
    const encoded = JSON.stringify(key);
    if (!groups.has(encoded)) groups.set(encoded, { key, ids: [] });
    groups.get(encoded).ids.push(atom.id);
  }
  const shards = [];
  // Serialized tuple order is locale independent. Preserve sealed order
  // within each tuple, including common predicates in both passes.
  for (const encoded of [...groups.keys()].sort()) {
    const { key: [case_id, pass, role, orientation], ids } = groups.get(encoded);
    for (let start = 0; start < ids.length; start += K) {
      shards.push({ case_id, pass, role, orientation, atom_ids: ids.slice(start, start + K) });
    }
  }
  const assigned = shards.flatMap(s => s.atom_ids);
  if (!atoms.length || new Set(assigned).size !== atoms.length ||
      !equal(assigned.toSorted(), atoms.map(a => a.id).sort())) throw new HarnessError('OBLIGATION_MISMATCH', 'partition');
  return { K, shards, groups: groups.size, atoms: assigned.length, sha256: digest(shards) };
}

export function remainingAtoms(contract) {
  if (contract.errors.length) throw new HarnessError('COVERAGE_INVALID', contract.errors.join(','));
  const lint = new Set(contract.executors.atoms.filter(a => a.executor === 'deterministic-lint').map(a => a.id));
  return contract.expected.atoms.filter(atom => !lint.has(atom.id));
}
