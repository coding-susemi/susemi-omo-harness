import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { preflight, recheckAfterSend } from '../../budget.mjs';
import { prepareCalls, schedule } from '../../lib/budget-calls.mjs';
import { calibrate } from '../../lib/budget-shards.mjs';
import { HarnessError, readJsonFile, sha256String, writeJsonAtomic } from '../../lib/io.mjs';
import { B1_SLOTS, B2_EXTRA_SLOTS, L_SLOT, normalizePosix } from '../../lib/paths.mjs';
import { loopback } from './controls.mjs';

const fingerprint = value => sha256String(JSON.stringify(value));

function changeRound(copy, name) {
  const { input, bundle } = copy;
  const round = bundle.rounds[0];
  const xy = { role: 'XY', shard: 1 };
  if (name === 'two_rounds') {
    const plain = { cross_family: [], separate_probes: [], reserved_retries: [] };
    bundle.rounds = [{ ...plain, separate_probes: [xy] }, plain];
  } else if (name === 'two_retries') {
    round.reserved_retries = [xy, xy];
  } else {
    for (let n = 20; n < Number.parseInt(name, 10); n++) round.separate_probes.push(xy);
  }
  input.plan = schedule(bundle, input.partition, input.replays);
  copy.proposed = prepareCalls(input.plan);
}

function inject(copy, clean, name) {
  const { input, proposed, panel, ids } = copy;
  const { docs, replays, routes } = input;
  const { b1, b2, b3 } = clean.bytes;
  const grow = (rel, bytes) => { docs[rel].text += ' '.repeat(bytes); };
  const fill = (role, sizes) => {
    const rows = b3.requests.filter(r => r.role === role);
    for (const [i, size] of sizes.entries()) {
      const r = rows[i];
      const original = replays.find(p => p.role === role && p.case_id === r.case_id);
      original.parts.resent.push('x'.repeat(size - r.total_serialized_utf8_bytes - 1));
    }
  };
  if (name.startsWith('probe_missing_')) {
    proposed.probes[Number(name.slice('probe_missing_'.length)) - 1] = null;
    return;
  }
  switch (name) {
    case '21_calls': case '27_calls': case '30_calls': case 'two_rounds': case 'two_retries':
      changeRound(copy, name);
      break;
    case 'raised_cap': proposed.cap = 21; break;
    case 'split_bundle': proposed.slots[1].bundle_id = 'separate-batch'; break;
    case 'omitted_atom': proposed.slots[0].atom_ids.pop(); break;
    case 'slow_role': proposed.slots[6].timeout_seconds = 181; break;
    case 'reused_probe': proposed.probes[7] = proposed.probes[0]; break;
    case 'calibration_omission_at_12': panel.observations[0].answers.pop(); break;
    case 'calibration_incorrect_at_12': panel.observations[0].answers[3].answer = 'PASS'; break;
    case 'calibration_test_leak': panel.samples[1].id = ids[0]; break;
    case 'b1_file_plus_one': grow(B1_SLOTS[0].relFromA, 7301 - b1.rows[0].after); break;
    case 'b1_sum_plus_one': grow(B1_SLOTS[0].relFromA, 49501 - b1.after); break;
    case 'b2_slot_plus_one': grow(B2_EXTRA_SLOTS[0].relFromA, 4247 - b2.rows[1].after); break;
    case 'b2_sum_plus_one': grow(B2_EXTRA_SLOTS[0].relFromA, 130701 - b2.after); break;
    case 'b2_part_plus_one': {
      const file = Object.keys(docs).find(f => f.endsWith('oracle-receipt-v5.md'));
      grow(file, 2401 - Buffer.byteLength(docs[file].text));
      break;
    }
    case 'l_omitted': delete docs[L_SLOT.relFromA]; break;
    case 'cumulative_plus_one': fill('A', [39583, 39585, 39585]); break;
    case 'peak_plus_one': fill('B', [40171]); break;
    case 'total_plus_one': {
      // All four individual routes still fit. The old merged parent is not
      // an extra allowance for the aggregate.
      const gap = b3.total.before.cumulative + 1 - b3.total.after.cumulative;
      const n = b3.requests.filter(r => r.role === 'XY' && r.kind !== 'separate_probes').length;
      replays.find(r => r.role === 'XY').parts.inline += 'x'.repeat(Math.floor(gap / n));
      replays.find(r => r.role === 'A').parts.role += 'x'.repeat(gap % n);
      break;
    }
    case 'repeated_direct_read': {
      const docs = replays.find(r => r.role === 'pixel').injected;
      docs.push(docs[0]);
      break;
    }
    case 'omitted_direct_read': replays.find(r => r.role === 'pixel').injected.pop(); break;
    case 'unmeasured_original': delete routes[0].rendered_input_text; break;
    case 'merged_parent_missing': routes.at(-1).merged_in_v4.parent_call_id = 'unknown'; break;
    case 'mismatched_condition': replays[0].scope.density_scale = 4; break;
    case 'after_send_extra_return':
      copy.measurement = loopback(copy, clean);
      copy.measurement[0].rendered_input_text += 'x';
      break;
    case 'after_send_same_size': {
      copy.measurement = loopback(copy, clean);
      const doc = copy.measurement[0].injected_context[0];
      doc.text = `x${doc.text.slice(1)}`;
      break;
    }
    case 'after_send_timeout':
      copy.measurement = loopback(copy, clean);
      copy.measurement[0].elapsed_ms = 180001;
      break;
    case 'after_send_changed_slot':
      copy.measurement = loopback(copy, clean);
      copy.measurement[0].elapsed_ms = 180001;
      copy.tampered = structuredClone(clean);
      copy.tampered.calls.slots[0].timeout_seconds = 181;
      break;
    default: throw new HarnessError('UNKNOWN_FAULT', name);
  }
  if (name.startsWith('calibration_')) input.calibration = calibrate(panel, new Set(ids));
}

function exercise(control, name, expected) {
  let temp_dir, clean, copy, actual, initial, mutated;
  {
    using dir = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'dhv5-qa10-'));
    temp_dir = normalizePosix(dir.path);
    const file = `${temp_dir}/review.json`;
    writeJsonAtomic(file, control);
    copy = readJsonFile(file).data;
    initial = fingerprint(copy);
    clean = preflight(copy.input, copy.proposed);
    inject(copy, clean, name);
    mutated = fingerprint(copy);
    actual = copy.measurement ? recheckAfterSend(copy.tampered ?? clean, copy.measurement) : preflight(copy.input, copy.proposed);
  }
  const cleaned_up = !fs.existsSync(temp_dir);
  const isolated_copy_used = initial === fingerprint(control) && initial !== mutated;
  const outcome = actual.calls ?? actual;
  const observed = outcome.reasons;
  const total = outcome.breakdown?.total;
  const rejected = outcome.verdict === 'HOLD' && outcome.band === 'INCOMPLETE' &&
    !outcome.dispatch_allowed && (copy.measurement ? !outcome.verified : outcome.dispatch_count === 0);
  const route = actual.bytes?.b3.routes?.find(r => r.reasons.length) ?? actual.bytes?.b3.total;
  const exact = (!name.endsWith('_calls') || total === Number.parseInt(name, 10)) &&
    (name !== 'cumulative_plus_one' || (route?.delta.cumulative === 1 && route.delta.peak <= 0)) &&
    (name !== 'total_plus_one' || (route?.name === 'total' && route.delta.cumulative === 1)) &&
    (name !== 'peak_plus_one' || (route?.delta.peak === 1 && route.delta.cumulative <= 0));
  return {
    name, passed: isolated_copy_used && cleaned_up && clean.calls.dispatch_allowed && rejected &&
      exact && equal(observed.toSorted(), expected.toSorted()),
    isolated_copy_used, cleaned_up, temp_dir, original_sha256: initial, mutated_sha256: mutated,
    clean_verdict: clean.calls.verdict, verdict: outcome.verdict, band: outcome.band, total,
    dispatch_allowed: outcome.dispatch_allowed, dispatch_count: outcome.dispatch_count,
    role: name.startsWith('probe_missing_') ? copy.proposed.slots[Number(name.split('_').at(-1)) - 1].role : undefined,
    delta: route?.delta, expected_reasons: expected, observed_reasons: observed,
    unexpected_reasons: observed.filter(r => !expected.includes(r)),
    missing_reasons: expected.filter(r => !observed.includes(r)),
  };
}

export function failureCases(control, fixture) {
  const probes = Array.from({ length: 20 }, (_, i) => [`probe_missing_${i + 1}`, [`PROBE_MISSING:${i + 1}`]]);
  return [...Object.entries(fixture.failures), ...probes].map(([name, reasons]) => exercise(control, name, reasons));
}
