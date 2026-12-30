#!/usr/bin/env node
import fs from 'node:fs';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import { loadCoverage } from './coverage.mjs';
import { auditCalls, CAP, countCalls, prepareCalls, ROLE_SECONDS, schedule } from './lib/budget-calls.mjs';
import { pinnedInputs, priceSurface, readSurface } from './lib/budget-files.mjs';
import { buildReplays, renderSchedule } from './lib/budget-render.mjs';
import { priceRoutes } from './lib/budget-routes.mjs';
import { calibrate, CANDIDATES, partition, remainingAtoms } from './lib/budget-shards.mjs';
import { HarnessError, readFileBytesSafe, readJsonFile, sha256String, writeJsonAtomic } from './lib/io.mjs';
import { getRunPaths, resolveRunId, ROOTS } from './lib/paths.mjs';

const digest = value => sha256String(JSON.stringify(value));
const decision = reasons => ({
  verdict: reasons.length ? 'HOLD' : 'ALLOW', band: reasons.length ? 'INCOMPLETE' : 'CLEAR',
  dispatch_allowed: !reasons.length, dispatch_count: 0, reasons: [...new Set(reasons)],
});

export function preflight(input, proposed) {
  const { docs, before, routes, plan, calibration } = input;
  const { b1, b2, reasons } = priceSurface(before, docs);
  const calls = auditCalls(plan, proposed);
  const requests = renderSchedule(input.replays, calls.slots, input.matrix);
  const b3 = priceRoutes(routes, requests, docs);
  const errors = [...reasons, ...b3.reasons, ...calls.reasons, ...calibration.reasons];
  if (!CANDIDATES.includes(calibration.K)) {
    if (!calibration.reasons.length) errors.push('K_UNVERIFIED');
  } else if (input.partition.K !== calibration.K) errors.push('K_CHANGED');
  if (digest(input.partition.shards) !== plan.partition_sha256 ||
      input.partition.shards.some(s => s.atom_ids.length > input.partition.K)) errors.push('OBLIGATION_MISMATCH');
  if (requests.length !== calls.slots.length || calls.slots.some((s, i) => {
    const r = requests[i];
    return s.call_id !== r.call_id || s.role !== r.role || s.case_id !== r.case_id ||
      s.kind !== r.kind || !equal(s.probe, r.probe);
  })) errors.push('REQUEST_SLOT_MISMATCH');
  const gate = decision(errors);
  const bytes = { b1, b2, b3, slots_sha256: digest(calls.slots), ...gate };
  return { bytes, calls: { ...calls, ...gate, passed: gate.dispatch_allowed, bytes_sha256: digest(bytes),
    K: calibration.K, calibration, partition: input.partition } };
}

// Input comes from the sender, not the plan: raw rendered text (including
// resends, inline strings and tool returns), ordered direct reads {path,text},
// actual captures {sha256,bytes}, probe hash, elapsed_ms, tokens and cost_usd.
// Equal hashes AND lengths enforce both route budgets even on same-size drift.
export function recheckAfterSend(budget, measurement) {
  const { calls, bytes } = budget;
  const reasons = [];
  if (!calls.dispatch_allowed || !bytes.dispatch_allowed || calls.bytes_sha256 !== digest(bytes) ||
      calls.cap !== CAP || bytes.slots_sha256 !== digest(calls.slots)) {
    return decision(['UNAUTHORIZED_SEND']);
  }
  if (!Array.isArray(measurement) || measurement.length > CAP || measurement.some(m => !m?.call_id) ||
      new Set(measurement.map(m => m.call_id)).size !== measurement.length) return decision(['AFTER_SEND_COUNT']);
  const seen = new Set(measurement.map(m => m.call_id));
  const required = calls.slots.filter(s => !s.retry_of);
  if (required.some(s => !seen.has(s.call_id))) reasons.push('AFTER_SEND_COUNT');
  let cumulative = 0;
  let tokens = 0;
  const completed = new Set();
  for (const observed of measurement) {
    const row = bytes.b3.requests.find(r => r.call_id === observed.call_id);
    const slot = calls.slots.find(s => s.call_id === observed.call_id);
    if (!slot || !row || slot.role !== observed.role || slot.shard !== observed.shard ||
        (slot.retry_of && !completed.has(slot.retry_of)) ||
        observed.probe_sha256 !== slot.probe.sha256 || !equal(observed.captures, row.raw_images.items)) {
      reasons.push('AFTER_SEND_SLOT');
      continue;
    }
    if (observed.cost_usd !== 0 || !Number.isSafeInteger(observed.tokens) || observed.tokens < 1 ||
        !Number.isSafeInteger(observed.elapsed_ms) || observed.elapsed_ms < 1 ||
        observed.elapsed_ms > ROLE_SECONDS * 1000) reasons.push('AFTER_SEND_COST');
    const { rendered_input_text: text, injected_context: reads } = observed;
    if (!text || typeof text !== 'string' || !Array.isArray(reads) ||
        reads.some(d => typeof d?.text !== 'string') || observed.estimate) {
      reasons.push('AFTER_SEND_UNMEASURED');
      continue;
    }
    const actual = reads.map(d => ({ path: d.path, utf8_bytes: Buffer.byteLength(d.text), sha256: sha256String(d.text) }));
    const total = Buffer.byteLength(text) + actual.reduce((n, d) => n + d.utf8_bytes, 0);
    if (total !== row.total_serialized_utf8_bytes || sha256String(text) !== row.rendered_input_sha256 ||
        !equal(actual, row.injected_context_docs)) reasons.push('AFTER_SEND_DRIFT');
    cumulative += total;
    tokens += observed.tokens;
    completed.add(observed.call_id);
  }
  return { ...decision(reasons), dispatch_allowed: false, dispatch_count: measurement.length,
    cumulative, tokens, verified: !reasons.length };
}

function calibrationRecord(paths, testIds, files) {
  const path = `${paths.Q}/10/calibration-vlm.json`;
  const seal = `${paths.Q}/10/calibration-vlm.sha256`;
  if (!fs.existsSync(path) || !fs.existsSync(seal)) return calibrate(null, testIds);
  const record = readJsonFile(path);
  files.push(path, seal);
  if (record.data.origin !== 'runtime' || record.data.run_id !== paths.runId ||
      record.sha256 !== readFileBytesSafe(seal).toString().trim()) {
    throw new HarnessError('CALIBRATION_PIN', path);
  }
  return calibrate(record.data, testIds);
}

export function collect(runId) {
  if (runId !== readJsonFile(`${ROOTS.H}/run-id.json`).data.dh_run_id) {
    throw new HarnessError('RUN_MISMATCH', runId);
  }
  const paths = { ...ROOTS, ...getRunPaths(runId) };
  const contract = loadCoverage(paths);
  const inputs = pinnedInputs(paths, contract);
  const docs = readSurface(paths.A);
  const replay = buildReplays(inputs.routes, docs);
  const files = [...new Set([...contract.files, ...inputs.files, ...replay.files,
    ...Object.values(docs).map(d => d.path), `${paths.V}/scripts/visual-qa.mjs`])];
  return { ...inputs, docs, paths, contract, replay, files };
}

export function saveBudget(input) {
  const { paths, contract, docs, replay, routes, files } = input;
  const { runId, Q } = paths;
  const atoms = remainingAtoms(contract);
  const testIds = new Set([...contract.expected.atoms.map(a => a.id),
    ...contract.expected.matrix.flatMap(m => [m.id, m.capture_sha256])]);
  const calibration = calibrationRecord(paths, testIds, files);
  const callsPath = `${Q}/calls.json`;
  if (fs.existsSync(callsPath) && !equal(readJsonFile(callsPath).data.calibration, calibration)) {
    throw new HarnessError('CALIBRATION_CHANGED', runId);
  }
  // No unpriced retries or additional rounds: any such request is outside
  // this presealed batch. The widest legal K gives the optimistic lower bound
  // when the independent VLM measurements have not been supplied.
  const bundle = { id: runId, rounds: [{ cross_family: [], separate_probes: [], reserved_retries: [] }] };
  const candidates = CANDIDATES.map(K => {
    const split = partition(atoms, K);
    const plan = schedule(bundle, split, replay.requests);
    return { K, groups: split.groups, partition_sha256: split.sha256, ...countCalls(plan.slots) };
  });
  const split = partition(atoms, calibration.K ?? CANDIDATES.at(-1));
  const plan = schedule(bundle, split, replay.requests);
  const proposed = prepareCalls(plan);
  const scored = preflight({ ...input, partition: split, plan, calibration,
    replays: replay.requests, matrix: contract.expected.matrix }, proposed);
  const matched = priceRoutes(routes, replay.requests.map((r, i) => ({ ...r, call_id: `${runId}:replay:${i + 1}` })), docs);
  const bytes = {
    schema: 'harness-v5-bytes-v1', run_id: runId, ...scored.bytes,
    aggregate_hash: 'SHA-256 of raw buffers concatenated once per path in slot order',
    matched_replay: { ...matched, scope: 'Original fixed controls, unsharded. Not the release or its call budget.' },
    sources: replay.sources, routes_before_sha256: input.before.routes_before.sha256,
    controls: { dimensions_match: replay.tool.diff.dimensionsMatch, image_diff_sha256: digest(replay.tool.diff),
      shipping_pair_verified: false, token_meter: 'Unavailable before dispatch; null is not zero.' },
  };
  const calls = {
    schema: 'harness-v5-calls-v1', run_id: runId, ...scored.calls, candidates, bundle,
    basis_sha256: contract.sha256, executors_sha256: input.mapping_sha256,
    sealed_atoms: contract.expected.atoms.length, lint: contract.expected.atoms.length - atoms.length,
    remaining_atoms: atoms.length, total: plan.slots.length, bytes_sha256: digest(bytes),
    diagnostic_only: calibration.K === null, diagnostic_K: calibration.K === null ? split.K : null,
    actual_cost: { sent: 0, tokens: 0, usd: 0 }, after_send_verified: false,
  };
  writeJsonAtomic(`${Q}/bytes.json`, bytes);
  writeJsonAtomic(callsPath, calls);
  return { calls, bytes };
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { run: { type: 'string' } } });
    const { calls } = saveBudget(collect(resolveRunId(values.run)));
    const { verdict, dispatch_allowed, reasons, K, total, diagnostic_K } = calls;
    console.log(JSON.stringify({ verdict, dispatch_allowed, reasons, K, total, diagnostic_K }));
    process.exitCode = dispatch_allowed ? 0 : 2;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    console.error(JSON.stringify({ ...decision([error.code ?? 'PREFLIGHT_ERROR']), detail: error.message }));
    process.exitCode = 2;
  }
}
