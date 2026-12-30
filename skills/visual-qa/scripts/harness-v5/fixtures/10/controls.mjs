import { isDeepStrictEqual as equal } from 'node:util';
import { recheckAfterSend } from '../../budget.mjs';
import { prepareCalls, schedule } from '../../lib/budget-calls.mjs';
import { priceSurface } from '../../lib/budget-files.mjs';
import { calibrate, partition } from '../../lib/budget-shards.mjs';
import { B1_SLOTS, B2_EXTRA_SLOTS } from '../../lib/paths.mjs';
import { observePanel } from './panel.mjs';

const xy = { role: 'XY', shard: 1 };
const yx = { role: 'YX', shard: 1 };
const pair = [xy, yx];

export function boundary(source, samples) {
  const { before, routes, docs, replay: { requests: replays } } = source;
  const panel = observePanel(samples);
  // This panel has its own denominator; never take a prefix of the release.
  const atoms = replays.filter(r => ['A', 'B'].includes(r.role)).flatMap(r =>
    Array.from({ length: 15 }, (_, i) => ({
      id: `boundary/${r.case_id}/${r.role}/${i}`, case: r.case_id, pass: r.role,
    })));
  const ids = atoms.map(a => a.id);
  const calibration = calibrate(panel, new Set(ids));
  const split = partition(atoms, calibration.K);
  const bundle = { id: 'qa10-boundary', rounds: [{
    cross_family: [...pair, ...pair, ...pair], separate_probes: pair, reserved_retries: pair,
  }] };
  const plan = schedule(bundle, split, replays);
  const input = { docs, before, routes, replays, calibration, partition: split, matrix: [], plan };
  return { input, proposed: prepareCalls(plan), bundle, panel, ids };
}

// Protocol fixture only. No provider tokens, admission or verdict are
// inferred from this loopback. The raw reads are taken from live files.
export function loopback(control, priced) {
  const byPath = new Map(Object.values(control.input.docs).map(d => [d.path, d.text]));
  return priced.bytes.b3.requests.map((r, i) => ({
    call_id: r.call_id, role: r.role, shard: control.proposed.slots[i].shard,
    rendered_input_text: r.rendered_input_text,
    injected_context: r.injected_context_docs.map(d => ({ path: d.path, text: byPath.get(d.path) })),
    probe_sha256: r.probe.sha256, captures: r.raw_images.items, tokens: 1, elapsed_ms: 180000, cost_usd: 0,
  }));
}

export function happyCases(control, { result, live }, fixture) {
  const { bytes, calls } = result;
  const { b1, b2, b3 } = bytes;
  const before = Object.fromEntries([...b3.routes, b3.total].map(r => [r.name, [r.before.peak, r.before.cumulative]]));
  const make = (name, passed) => ({ name, passed });
  const drift = structuredClone(control.panel);
  drift.observations[2].answers[2].answer = 'wrong';
  const post = recheckAfterSend(result, loopback(control, result));
  const capped = structuredClone(control.input.docs);
  for (const slot of [...B1_SLOTS, ...B2_EXTRA_SLOTS]) {
    const paths = slot.plannedV5RelFromA ?? [slot.relFromA];
    for (const [i, path] of paths.entries()) {
      const cap = paths.length === 2 ? [10800, 2400][i] : slot.plannedAfterCeilingBytes;
      capped[path].text += ' '.repeat(cap - Buffer.byteLength(capped[path].text));
    }
  }
  const limit = priceSurface(control.input.before, capped);
  const ledger = live.calls;
  return [
    make('non_test_local_panel', calls.K === 15 && equal(calls.calibration.trials.map(t => t.received), [12, 13, 14, 15])),
    make('first_loss_ends_calibration', calibrate(drift, new Set(control.ids)).K === 13),
    make('live_B1_B2', b1.passed && b2.passed && b1.rows.length === 4 && b2.slots === 13 &&
      b2.charged.files.length === 15 && b2.charged.after - b2.after === 2976),
    make('individual_and_total_caps_inclusive', !limit.reasons.length &&
      equal([limit.b1.after, limit.b2.after, limit.b2.charged.after], fixture.caps)),
    make('fixed_replay_including_merged_request', equal(before, fixture.before) &&
      live.bytes.matched_replay.passed && live.bytes.matched_replay.merged.step6_only_utf8_bytes === 1204),
    make('all_gates_at_20_calls', b3.passed && calls.dispatch_allowed && calls.dispatch_count === 0 &&
      equal(calls.breakdown, fixture.boundary) && calls.inline_probes.issued === 20 &&
      new Set(calls.slots.map(s => s.probe.sha256)).size === 20 && calls.inline_probes.raw_bytes > 0),
    make('after_send_exact_loopback', post.verified && post.dispatch_count === 20 &&
      post.cumulative === b3.total.after.cumulative && !post.dispatch_allowed),
    make('sealed_bundle_no_omission_or_dispatch', ledger.sealed_atoms === 741 && ledger.lint === 8 &&
      ledger.remaining_atoms === 733 && ledger.partition.atoms === 733 &&
      equal(ledger.candidates.map(c => c.total), [100, 97, 93, 91]) &&
      !ledger.dispatch_allowed && ledger.dispatch_count === 0 && ledger.reasons.includes('CALL_CAP_EXCEEDED') &&
      ledger.reasons.includes('B3_UNMATCHED') && ledger.inline_probes.issued === 0),
  ];
}

