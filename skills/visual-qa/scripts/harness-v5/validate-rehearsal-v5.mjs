#!/usr/bin/env node
import fs from 'node:fs';
import { isDeepStrictEqual as equal, parseArgs } from 'node:util';
import { assertValidPngBuffer } from './lib/episodes-lock.mjs';
import { HarnessError, readFileBytesSafe, sha256Buffer, sha256String } from './lib/io.mjs';
import { getRunPaths, normalizePosix, resolveRunId, ROOTS } from './lib/paths.mjs';
import { probeMatches } from './lib/validate-v5-probe.mjs';

const pairs = [['A', 'B'], ['pixel', 'code'], ['XY', 'YX']];
const roles = pairs.flat();
const pins = { run: 'RUN', revision: 'REVISION', permissions: 'PERMISSIONS', basis_sha256: 'BASIS', rubric_sha256: 'RUBRIC' };
const fields = { ...pins, role: 'ROLE', shard: 'SHARD', family: 'FAMILY', model: 'MODEL', party: 'PARTY', session: 'SESSION', started: 'TIME' };
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]*$/.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const digest = value => sha256String(JSON.stringify(value));
const incomplete = (reason, at) => ({ ok: false, verdict: 'HOLD', band: 'INCOMPLETE', reasons: [reason], at });

function requireProof(condition, code, at = 'batch') {
  if (!condition) throw new HarnessError(code, at);
}

function bytes(file) {
  requireProof(normalizePosix(fs.realpathSync.native(file)).toLowerCase() === normalizePosix(file).toLowerCase(), 'PATH_MISMATCH');
  return readFileBytesSafe(file);
}

function readLines(data) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  return text.replace(/\r?\n$/, '').split(/\r?\n/).map(line => {
    const row = JSON.parse(line);
    requireProof(record(row), 'INVALID_ROW');
    return { row, hash: sha256String(line) };
  });
}

function unique(values, reason) {
  requireProof(new Set(values).size === values.length, reason);
}

function imageHash(encoded) {
  requireProof(typeof encoded === 'string', 'INPUT_FORMAT');
  const png = Buffer.from(encoded, 'base64');
  requireProof(png.toString('base64') === encoded, 'INPUT_FORMAT');
  assertValidPngBuffer(png);
  return sha256Buffer(png);
}

function verifyIO(admitted, event, receipt) {
  const { input, output, call_id: call } = event;
  const sources = [admitted, event, receipt, output];
  for (const [flag, reason] of [['refusal', 'REFUSAL'], ['offload', 'OFFLOAD']]) {
    requireProof(event[flag] === false && sources.every(row => row?.[flag] === undefined || row[flag] === false), reason, call);
  }
  requireProof(output?.direct_image_inspection === true && receipt.direct_image_inspection === true &&
    [admitted, event].every(row => row.direct_image_inspection === undefined || row.direct_image_inspection === true),
  'DIRECT_INSPECTION_REQUIRED', call);
  requireProof(record(input) && equal(Object.keys(input).sort(), ['captures', 'probe']) &&
    Array.isArray(input.captures) && input.captures.length > 0, 'INPUT_FORMAT', call);
  const probe = imageHash(input.probe);
  const captures = input.captures.map(imageHash);
  requireProof(probe === receipt.probe_sha256, 'PROBE_HASH_MISMATCH', call);
  requireProof(equal(captures, receipt.capture_sha256), 'CAPTURE_HASH_MISMATCH', call);
  const hash = digest(input);
  requireProof(sources.slice(0, 3).every(row => row.input_sha256 === hash), 'INPUT_HASH_MISMATCH', call);
  requireProof(typeof output.report === 'string' && output.report.trim().length > 0, 'MISSING_REPORT', call);
  requireProof(digest(output) === event.output_sha256 && event.output_sha256 === receipt.output_sha256, 'OUTPUT_HASH_MISMATCH', call);
  requireProof(output.answer === receipt.answer, 'ANSWER_MISMATCH', call);
  requireProof(probeMatches(input.probe, output.answer), 'WRONG_ANSWER', call);
  return { probe_sha256: probe, capture_sha256: captures };
}

function bind(admitted, raw, context) {
  const { manifest, catalogue, receipts, now } = context;
  const call = admitted.call_id;
  const event = raw?.row;
  const receipt = receipts.get(call);
  requireProof(id(call) && event && receipt, 'CALL_MISMATCH');
  requireProof(admitted.kind === 'runtime.admitted' && event.kind === 'runtime.executed', 'EVENT_KIND', call);
  for (const [field, label] of Object.entries(fields)) {
    const value = admitted[field];
    requireProof((!Object.hasOwn(pins, field) || manifest[field] === value) &&
      event[field] === value && receipt[field] === value, `${label}_MISMATCH`, call);
  }
  const { role, shard, model, family, party, session, started } = admitted;
  requireProof(roles.includes(role) && Number.isSafeInteger(shard) && shard >= 1, 'INVALID_SLOT', call);
  requireProof([party, session].every(id), 'INVALID_PARTY', call);
  requireProof(catalogue.has(model) && model !== admitted.requested_alias, 'UNKNOWN_MODEL', call);
  requireProof(catalogue.get(model) === family, 'FAMILY_MISMATCH', call);
  const { ended, elapsed } = event;
  requireProof([started, ended].every(Number.isSafeInteger) && started >= manifest.sealed && started < ended && ended <= now, 'INVALID_TIME', call);
  requireProof(ended === receipt.ended && elapsed === receipt.elapsed && elapsed === ended - started, 'ELAPSED_MISMATCH', call);
  requireProof(elapsed <= 180000, 'TIME_LIMIT', call);
  requireProof(event.cost === 0 && receipt.cost === 0, 'COST_MISMATCH', call);
  const images = verifyIO(admitted, event, receipt);
  requireProof(raw.hash === receipt.event_sha256, 'EVENT_HASH_MISMATCH', call);
  requireProof(manifest.slots.some(s => s.role === role && s.shard === shard && s.input_sha256 === admitted.input_sha256), 'SLOT_MISMATCH', call);
  return { call_id: call, role, shard, model, family, party, session, started, ended, ...images, event_sha256: raw.hash };
}

function verifyPairs(bindings) {
  unique(bindings.map(c => c.party), 'PARTY_REUSED');
  unique(bindings.map(c => c.session), 'SESSION_REUSED');
  unique(bindings.flatMap(c => [c.started, c.ended]), 'TIME_REUSED');
  unique(bindings.map(c => c.probe_sha256), 'PROBE_REUSED');
  const groups = new Map(roles.map(role => [role, bindings.filter(c => c.role === role).sort((a, b) => a.shard - b.shard)]));
  for (const group of groups.values()) {
    requireProof(group.length && group.every((call, index) => call.shard === index + 1), 'ROLE_COVERAGE');
  }
  const captures = group => new Set(group.flatMap(c => c.capture_sha256));
  for (const [left, right] of pairs) {
    const a = groups.get(left);
    const b = groups.get(right);
    requireProof(a.every(x => b.every(y => x.family !== y.family)), `SAME_FAMILY_${left}_${right}`.toUpperCase());
    requireProof(equal(captures(a), captures(b)), 'CAPTURE_BASIS_MISMATCH');
    if (left === 'XY') {
      requireProof(a.length === b.length && a.every((x, i) => x.capture_sha256.length === 2 &&
        equal(x.capture_sha256, b[i].capture_sha256.toReversed())), 'IMAGE_ORDER_MISMATCH');
    }
  }
}

function verifyBatch(paths, manifest, now) {
  const { Q, runId, origin = 'runtime', refs = `${ROOTS.V}/references` } = paths;
  requireProof(record(manifest) && manifest.schema === 'oracle-v5', 'INVALID_MANIFEST');
  requireProof(manifest.run === runId && id(runId), 'RUN_MISMATCH');
  requireProof(id(manifest.revision), 'REVISION_MISMATCH');
  requireProof(manifest.permissions === 'read-only', 'PERMISSIONS_MISMATCH');
  requireProof(Number.isSafeInteger(manifest.sealed) && manifest.sealed > 0 && manifest.sealed <= now, 'INVALID_TIME');
  const expectations = bytes(`${ROOTS.H}/contracts/expected-v5.json`);
  const basis = sha256Buffer(expectations);
  requireProof(basis === manifest.basis_sha256 && basis === bytes(`${Q}/expected.sha256`).toString().trim(), 'BASIS_MISMATCH');
  requireProof(JSON.parse(expectations.toString('utf8'))?.run_id === runId, 'RUN_MISMATCH');
  requireProof(sha256Buffer(bytes(`${refs}/commercial-rubric-v5.md`)) === manifest.rubric_sha256, 'RUBRIC_MISMATCH');
  const log = bytes(`${Q}/events.jsonl`);
  const [roster, ...rows] = readLines(log);
  const receiptRows = readLines(bytes(`${Q}/receipts.jsonl`));
  requireProof(roster.row.kind === 'runtime.models' && roster.row.origin === origin, 'ORIGIN_MISMATCH');
  const models = roster.row.models;
  requireProof(roster.hash === manifest.models_sha256 && Array.isArray(models), 'CATALOGUE_MISMATCH');
  const catalogue = new Map();
  for (const entry of models) {
    const native = token => id(token) && !/^(?:dori-|unknown\b|unverified\b|alias\b)/i.test(token);
    requireProof(record(entry) && native(entry.model) && native(entry.family) &&
      entry.family === entry.family.toLowerCase() && !catalogue.has(entry.model), 'UNKNOWN_MODEL');
    catalogue.set(entry.model, entry.family);
  }
  const { admissions, slots } = manifest;
  requireProof([admissions, slots, receiptRows].every(list => Array.isArray(list) && list.length === rows.length && list.every(record)) &&
    rows.length >= roles.length && rows.length <= 20, 'COUNT_MISMATCH');
  unique(admissions.map(a => a.call_id), 'CALL_REUSED');
  unique(rows.map(e => e.row.call_id), 'CALL_REUSED');
  unique(receiptRows.map(r => r.row.call_id), 'CALL_REUSED');
  const events = new Map(rows.map(raw => [raw.row.call_id, raw]));
  const receipts = new Map(receiptRows.map(({ row }) => [row.call_id, row]));
  const context = { manifest, catalogue, receipts, now };
  const bindings = admissions.map(a => bind(a, events.get(a.call_id), context));
  verifyPairs(bindings);
  requireProof(sha256Buffer(log) === manifest.events_sha256, 'EVENTS_HASH_MISMATCH');
  return { ok: true, verdict: 'APPROVE', band: 'CLEAR', reasons: [], origin, run: runId,
    calls: bindings.length, families: bindings.map(b => b.family), bindings };
}

export function validateRehearsal(paths) {
  try {
    const manifest = JSON.parse(bytes(`${paths.Q}/admission.json`).toString('utf8'));
    return verifyBatch(paths, manifest, Date.now());
  } catch (error) {
    if (error instanceof HarnessError) return incomplete(error.code, error.message);
    if (error instanceof SyntaxError) return incomplete('INVALID_JSON', 'batch');
    if (error instanceof Error && error.code) return incomplete(error.code, error.path?.split(/[\\/]/).at(-1));
    throw error;
  }
}

function cli() {
  try {
    const { values } = parseArgs({ options: { run: { type: 'string' }, json: { type: 'boolean' } } });
    const run = values.run ?? resolveRunId();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(run)) return incomplete('INVALID_RUN_ID', 'cli');
    return validateRehearsal(getRunPaths(run));
  } catch (error) {
    if (error instanceof Error) return incomplete(error.code ?? 'VALIDATION_ERROR', 'cli');
    throw error;
  }
}

if (import.meta.main) {
  const result = cli();
  console.log(JSON.stringify(result));
  process.exitCode = result.ok ? 0 : 2;
}
