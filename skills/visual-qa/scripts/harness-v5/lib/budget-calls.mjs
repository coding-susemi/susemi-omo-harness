import { isDeepStrictEqual as equal } from 'node:util';
import { assertValidPngBuffer } from './episodes-lock.mjs';
import { HarnessError, sha256Buffer, sha256String } from './io.mjs';
import { issueProbes } from './validate-v5-probe.mjs';

export const CAP = 20;
export const ROLE_SECONDS = 180;
const kinds = ['A', 'B', 'pixel', 'code', 'XY', 'YX', 'cross_family', 'separate_probes', 'reserved_retries'];
const auxiliary = ['pixel', 'code', 'XY', 'YX'];
const seal = value => sha256String(JSON.stringify(value));

// The complete round list is an input, not an allowance that resets every
// round. Retries explicitly reference a charged, non-retry slot.
export function schedule(bundle, partition, routes) {
  if (!bundle.id || !bundle.rounds.length || bundle.rounds.length > 3) {
    throw new HarnessError('BUNDLE_ROUNDS', bundle.id);
  }
  const slots = [];
  const counts = new Map();
  const other = auxiliary.map(role => ({
    case_id: routes.find(r => r.role === role).case_id, pass: null, role,
    orientation: ['XY', 'YX'].includes(role) ? role : 'fixed', atom_ids: [],
  }));
  const base = [...partition.shards, ...other];
  for (const [index, round] of bundle.rounds.entries()) {
    const add = (item, kind, retry_of = null) => {
      const { role, case_id, orientation, atom_ids } = item;
      const shard = (counts.get(role) ?? 0) + 1;
      counts.set(role, shard);
      const slot = {
        bundle_id: bundle.id, round: index + 1, call_id: `${bundle.id}:${role}:${shard}`, role,
        shard, case_id, orientation, atom_ids, kind, retry_of, timeout_seconds: ROLE_SECONDS,
      };
      slots.push(slot);
      return slot;
    };
    const first = base.map(b => add(b, b.role));
    for (const kind of ['cross_family', 'separate_probes', 'reserved_retries']) {
      for (const ref of round[kind]) {
        const source = first.find(s => s.role === ref.role && s.shard === ref.shard);
        if (!source) throw new HarnessError('UNKNOWN_RESERVATION', JSON.stringify(ref));
        const data = kind === 'separate_probes' ? { ...source, atom_ids: [] } : source;
        add(data, kind, kind === 'reserved_retries' ? source.call_id : null);
      }
    }
  }
  return { bundle_id: bundle.id, cap: CAP, partition_sha256: partition.sha256, slots };
}

export function countCalls(slots) {
  return { ...Object.fromEntries(kinds.map(k => [k, slots.filter(s => s.kind === k).length])), total: slots.length };
}

export function prepareCalls(plan) {
  // Never split an infeasible bundle into several smaller issueProbes calls.
  const probes = plan.slots.length <= CAP ? issueProbes(plan.slots.length) : [];
  return { ...structuredClone(plan), probes };
}

function probeCost(encoded) {
  if (typeof encoded !== 'string' || !encoded) return null;
  const png = Buffer.from(encoded, 'base64');
  if (png.length < 33 || png.toString('base64') !== encoded ||
      png.readUInt32BE(16) !== 128 || png.readUInt32BE(20) !== 128) return null;
  try {
    assertValidPngBuffer(png);
  } catch (error) {
    if (error instanceof HarnessError) return null;
    throw error;
  }
  return { bytes: png.length, base64_bytes: Buffer.byteLength(encoded), sha256: sha256Buffer(png) };
}

export function auditCalls(expected, proposed) {
  const reasons = [];
  const { bundle_id, slots, cap, probes } = proposed;
  const breakdown = countCalls(slots);
  if (cap !== CAP) reasons.push('CALL_CAP_CHANGED');
  if (bundle_id !== expected.bundle_id || slots.some(s => s.bundle_id !== expected.bundle_id)) {
    reasons.push('BUNDLE_SPLIT');
  }
  const identity = ({ timeout_seconds, bundle_id, ...rest }) => rest;
  if (proposed.partition_sha256 !== expected.partition_sha256 ||
      !equal(expected.slots.map(identity), slots.map(identity))) reasons.push('OBLIGATION_MISMATCH');
  if (slots.some(s => s.timeout_seconds !== ROLE_SECONDS)) reasons.push('ROLE_TIME_LIMIT');
  const retries = slots.filter(s => s.kind === 'reserved_retries').map(s => s.retry_of);
  if (new Set(retries).size !== retries.length) reasons.push('RETRY_LIMIT');
  if (breakdown.total > CAP) reasons.push('CALL_CAP_EXCEEDED');
  const issued = breakdown.total <= CAP;
  const seen = new Set();
  const measured = slots.map((slot, index) => {
    const probe = issued ? probeCost(probes?.[index]) : null;
    if (issued && !probe) reasons.push(`PROBE_MISSING:${index + 1}`);
    if (probe && seen.has(probe.sha256)) reasons.push('PROBE_REUSED');
    if (probe) seen.add(probe.sha256);
    return { ...slot, probe };
  });
  if (issued && probes?.length > slots.length) reasons.push('EXTRA_PROBE');
  const material = measured.flatMap(s => s.probe ? [s.probe] : []);
  return {
    cap: CAP, max_seconds_per_role: ROLE_SECONDS, max_retries_per_slot: 1, cost_usd: 0,
    bundle_id, plan_sha256: seal(expected), breakdown, slots: measured,
    inline_probes: {
      required: slots.length, issued: material.length,
      raw_bytes: issued ? material.reduce((n, p) => n + p.bytes, 0) : null,
      base64_bytes: issued ? material.reduce((n, p) => n + p.base64_bytes, 0) : null,
      cost_status: issued ? 'measured' : 'not issued: over cap', tokens: null,
    },
    reasons: [...new Set(reasons)], passed: !reasons.length,
  };
}
