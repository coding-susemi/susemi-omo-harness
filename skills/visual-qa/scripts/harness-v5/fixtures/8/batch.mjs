import fs from 'node:fs';
import { inflateSync } from 'node:zlib';
import { createSyntheticPng } from '../../lib/episodes-lock.mjs';
import { sha256Buffer, sha256File, sha256String, writeJsonAtomic, writeTextAtomic } from '../../lib/io.mjs';
import { issueProbes } from '../../lib/validate-v5-probe.mjs';

const digest = value => sha256String(JSON.stringify(value));
const imageHash = encoded => sha256Buffer(Buffer.from(encoded, 'base64'));
const lines = rows => `${rows.map(row => JSON.stringify(row)).join('\n')}\n`;
const sealed = Date.parse('2026-12-23T04:02:44Z');
const roles = ['A', 'B', 'pixel', 'code', 'XY', 'YX', 'A'];

// Independent sample oracle: classify the raster, not the verifier's answer.
function inspect(encoded) {
  const png = Buffer.from(encoded, 'base64');
  const width = png.readUInt32BE(16);
  const rgb = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  return [0, 1, 2, 3].map(i => {
    const cx = width / 4 * (1 + 2 * (i % 2));
    const cy = width / 4 * (1 + 2 * Math.floor(i / 2));
    const pixel = (x, y) => rgb.readUIntBE((cy + y) * (3 * width + 1) + 1 + 3 * (cx + x), 3);
    const color = new Map([[0xff0000, 'red'], [0x00a000, 'green'], [0x0000ff, 'blue']]).get(pixel(0, 0));
    if (!color) return '_';
    const shape = pixel(15, -15) !== 0xffffff ? 'square' : pixel(15, 0) !== 0xffffff ? 'circle' : 'triangle';
    return `${color}-${shape}`;
  }).join(',');
}

export function sample(context, catalogue, choices) {
  const { Q, runId, refs } = context;
  const roster = { kind: 'runtime.models', origin: 'fixture', models: catalogue };
  const rubric = `${refs}/commercial-rubric-v5.md`;
  writeTextAtomic(rubric, 'Isolated receipt exercise; not a UI rubric.\n');
  const header = {
    run: runId, revision: sha256String('isolated release'), permissions: 'read-only',
    rubric_sha256: sha256File(rubric).sha256, basis_sha256: fs.readFileSync(`${Q}/expected.sha256`, 'utf8').trim(),
  };
  const probes = issueProbes(choices.length);
  const captures = [22, 93].map(r => createSyntheticPng({ r }).toString('base64'));
  const calls = choices.map((choice, i) => {
    const role = roles[i];
    const input = { probe: probes[i], captures: role === 'YX' ? captures.toReversed() : [...captures] };
    const identity = {
      ...header, role, shard: i === 6 ? 2 : 1, call_id: `call-${i}`, session: `session-${i}`, party: `party-${i}`,
      started: sealed + 1 + 1000 * i, ...catalogue[choice],
    };
    return {
      identity, input, alias: 'dori-google-gemini-4-neon-medium', elapsed: i === 0 ? 180000 : 1350,
      refusal: false, offload: false, cost: 0,
      output: { answer: inspect(input.probe), direct_image_inspection: true, report: `Fixture result ${i}` },
    };
  });
  return { roster, header, calls, rubric };
}

function bind(call) {
  const { identity, alias, input, output, elapsed, refusal, offload, cost } = call;
  const common = { ...identity, input_sha256: digest(input) };
  const slot = { role: common.role, shard: common.shard, input_sha256: common.input_sha256 };
  const admission = { kind: 'runtime.admitted', ...common, requested_alias: alias };
  const result = { ...common, ended: common.started + elapsed, elapsed, cost, output_sha256: digest(output) };
  const event = { kind: 'runtime.executed', ...result, input, output, refusal, offload };
  const receipt = {
    ...result, probe_sha256: imageHash(input.probe), capture_sha256: input.captures.map(imageHash),
    answer: output.answer, direct_image_inspection: output.direct_image_inspection, event_sha256: digest(event),
  };
  return { slot, admission, event, receipt };
}

// Single-fault cases here are coherent across the admission, log and receipt.
const faults = {
  probe_reuse: ({ calls: [a, b] }) => { b.input.probe = a.input.probe; b.output.answer = a.output.answer; },
  wrong_answer_all_hashes_match: ({ calls: [a] }) => {
    a.output.answer = a.output.answer.replace(/red|green|blue/, color => color === 'red' ? 'blue' : 'red');
  },
  answer_hint: ({ calls: [a] }) => { a.input.hint = a.output.answer; },
  refusal: ({ calls: [a] }) => { a.refusal = true; },
  offload: ({ calls: [a] }) => { a.offload = true; },
  indirect_inspection: ({ calls: [a] }) => { a.output.direct_image_inspection = false; },
  absent_review_report: ({ calls: [a] }) => { a.output.report = ' '; },
  same_family_pass_different_models_and_aliases: ({ calls, roster }) => {
    calls[1].alias = 'dori-google-gemini-helium-high';
    Object.assign(calls[1].identity, roster.models[2]);
  },
  same_family_step5: ({ calls, roster }) => { Object.assign(calls[2].identity, roster.models[2]); },
  same_family_images: ({ calls, roster }) => { Object.assign(calls[5].identity, roster.models[2]); },
  unknown_model: ({ calls: [a] }) => { a.identity.model = 'lab/alpha-unregistered'; },
  requested_alias_as_model: ({ calls: [a], roster }) => {
    a.identity.model = a.alias;
    roster.models = [...roster.models, { model: a.alias, family: a.identity.family }];
  },
  false_family: ({ calls: [a] }) => { a.identity.family = 'beta'; },
  elapsed_180001ms: ({ calls: [a] }) => { a.elapsed = 180001; },
  before_seal: ({ calls: [a] }) => { a.identity.started = sealed - 1; },
  future_time: ({ calls: [a] }) => { a.identity.started = Date.UTC(9999, 0, 1); },
  time_reuse: ({ calls: [a, b] }) => { b.identity.started = a.identity.started; },
  call_reuse: ({ calls: [a, b] }) => { b.identity.call_id = a.identity.call_id; },
  party_reuse: ({ calls: [a, b] }) => { b.identity.party = a.identity.party; },
  session_reuse: ({ calls: [a, b] }) => { b.identity.session = a.identity.session; },
  different_build: ({ calls: [a] }) => { a.identity.revision = sha256String('other build'); },
  permission_escalation: ({ calls: [a] }) => { a.identity.permissions = 'write'; },
  different_check_basis: ({ calls: [a] }) => { a.identity.basis_sha256 = sha256String('other basis'); },
  different_run: ({ calls: [a] }) => { a.identity.run = 'other-run'; },
  rubric_bytes_changed: ({ rubric }) => { writeTextAtomic(rubric, 'Changed rubric'); },
  capture_substituted_across_passes: ({ calls: [a] }) => {
    a.input.captures[0] = createSyntheticPng({ g: 44 }).toString('base64');
  },
  image_order_not_reversed: ({ calls }) => { calls[5].input.captures.reverse(); },
  cost_incurred: ({ calls: [a] }) => { a.cost = 1; },
  missing_role: ({ calls }) => { calls[5].identity.role = 'XY'; calls[5].identity.shard = 2; },
};

// Other faults affect just one physical input, after the binding hashes were set.
const edits = {
  receipt_role_swap: ({ receipts: [a, b] }) => { [a.role, b.role] = [b.role, a.role]; },
  probe_hash_changed: ({ receipts: [a] }) => { a.probe_sha256 = sha256String('changed'); },
  capture_hash_changed: ({ receipts: [a] }) => { a.capture_sha256[0] = sha256String('changed'); },
  probe_bytes_changed: ({ events: [a, b] }) => { a.input.probe = b.input.probe; },
  capture_bytes_changed: ({ events: [a] }) => { a.input.captures.reverse(); },
  execution_model_swap: ({ events: [a, b] }) => { a.model = b.model; },
  execution_denies_direct_inspection: ({ events, receipts: [r], manifest, roster }) => {
    events[0].direct_image_inspection = false;
    r.event_sha256 = digest(events[0]);
    manifest.events_sha256 = sha256String(lines([roster, ...events]));
  },
  input_hash_changed: ({ receipts: [a] }) => { a.input_sha256 = sha256String('substitution'); },
  admission_event_hash_changed: ({ receipts: [a] }) => { a.event_sha256 = sha256String('another event'); },
  swapped_presealed_slots: ({ manifest }) => {
    const [a, b] = manifest.slots;
    [a.input_sha256, b.input_sha256] = [b.input_sha256, a.input_sha256];
  },
  unverified_catalogue: ({ manifest }) => { manifest.models_sha256 = sha256String('other catalogue'); },
  elapsed_mismatch: ({ receipts: [a] }) => { a.elapsed--; },
  receipt_answer_changed: ({ receipts: [a] }) => { a.answer = 'altered'; },
  output_bytes_changed: ({ events: [a] }) => { a.output.report = 'Substitution'; },
  entire_log_rewritten: ({ events: [a], receipts: [r] }) => {
    a.output.report = 'Replacement with recomputed hashes';
    r.output_sha256 = a.output_sha256 = digest(a.output);
    r.event_sha256 = digest(a);
  },
  missing_receipt: ({ receipts }) => { receipts.pop(); },
  missing_admission: ({ manifest }) => { manifest.admissions.pop(); },
  missing_execution: ({ events }) => { events.pop(); },
};

export function materialize(Q, batch, fault) {
  if (Object.hasOwn(faults, fault)) faults[fault](batch);
  const { calls, roster, header } = batch;
  const entries = calls.map(bind);
  const events = entries.map(e => e.event);
  const receipts = entries.map(e => e.receipt);
  const manifest = {
    schema: 'oracle-v5', ...header, sealed, models_sha256: digest(roster),
    slots: entries.map(e => e.slot), admissions: entries.map(e => e.admission),
    events_sha256: sha256String(lines([roster, ...events])),
  };
  if (Object.hasOwn(edits, fault)) edits[fault]({ events, receipts, manifest, roster });
  writeJsonAtomic(`${Q}/admission.json`, manifest);
  writeTextAtomic(`${Q}/events.jsonl`, lines([roster, ...events]));
  writeTextAtomic(`${Q}/receipts.jsonl`, lines(receipts.toReversed()));
  return [`${Q}/admission.json`, `${Q}/events.jsonl`, `${Q}/receipts.jsonl`, batch.rubric].map(file => sha256File(file).sha256);
}
