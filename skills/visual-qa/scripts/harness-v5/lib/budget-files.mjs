import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { extractMarkdownLinks, HarnessError, readFileBytesSafe, readJsonFile, sha256String } from './io.mjs';
import { B1_SLOTS, B2_EXTRA_SLOTS, EXPECTED_GATES, L_SLOT, normalizePosix } from './paths.mjs';

const slots = [...B1_SLOTS, ...B2_EXTRA_SLOTS, L_SLOT];
const pathsOf = slot => slot.plannedV5RelFromA ?? [slot.relFromA];
const partCaps = new Map([['qa-pass-templates-v5.md', 10800], ['oracle-receipt-v5.md', 2400]]);
const coreTotal = { id: 'B1', expectedBeforeBytes: EXPECTED_GATES.B1, plannedAfterCeilingBytes: 49500 };
const routedTotal = { id: 'B2', expectedBeforeBytes: EXPECTED_GATES.B2, plannedAfterCeilingBytes: 130700 };
const chargedTotal = { ...routedTotal, id: 'B2 charged', plannedAfterCeilingBytes: 133676 };

// Do not resolve any v4 paths from the historical records. The independently
// captured receipts pin both the data and the association with this run.
export function pinnedInputs(paths, contract) {
  const files = [`${paths.Q}/1/happy.json`, `${paths.Q}/7/happy.json`];
  const receipts = files.map(p => readJsonFile(p).data);
  const run = contract.expected.run_id;
  if (receipts.some(r => r.run_id !== run || r.status !== 'PASS' || r.exit_code !== 0 ||
    !equal(r.contract_violations, []))) throw new HarnessError('INPUT_RECEIPT', run);
  const pinned = (file, receipt) => {
    const pin = receipt.raw_evidence.find(r => r.path === file);
    const data = readFileBytesSafe(file);
    if (!pin || data.length !== pin.bytes || !isUtf8(data) || sha256String(data.toString()) !== pin.sha256) {
      throw new HarnessError('INPUT_CHANGED', file);
    }
    files.push(file);
    return data.toString();
  };
  const before = JSON.parse(pinned(`${paths.Q}/before.json`, receipts[0]));
  const raw = pinned(`${paths.Q}/routes-before.jsonl`, receipts[0]);
  const routes = raw.trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
  const mapping = pinned(`${paths.H}/contracts/executors.json`, receipts[1]);
  if (before.dh_run_id !== run || routes.length !== before.routes_before.count ||
      routes.some(r => r.dh_run_id !== run) || before.routes_before.sha256 !== sha256String(raw) ||
      !equal(contract.executors, JSON.parse(mapping)) ||
      !equal(before.gates.b1.files, before.gates.b2.slots.slice(0, B1_SLOTS.length))) {
    throw new HarnessError('INPUT_MISMATCH', run);
  }
  return { before, routes, files, mapping_sha256: sha256String(mapping) };
}

export function readSurface(root) {
  const docs = {};
  for (const slot of slots) {
    for (const rel of pathsOf(slot)) {
      const file = `${root}/${rel}`;
      if (!fs.existsSync(file)) continue;
      const actual = normalizePosix(fs.realpathSync.native(file));
      if (actual.toLowerCase() !== file.toLowerCase()) throw new HarnessError('ACTIVE_PATH_MISMATCH', rel);
      const data = readFileBytesSafe(file);
      if (!isUtf8(data)) throw new HarnessError('ACTIVE_UTF8', rel);
      docs[rel] = { path: actual, text: data.toString() };
    }
  }
  return docs;
}

function priced(slot, files) {
  const { id, plannedAfterCeilingBytes: cap } = slot;
  const before = slot === L_SLOT ? 0 : slot.expectedBeforeBytes;
  const unique = [...new Map(files.map(f => [f.path.toLowerCase(), f])).values()];
  const after = unique.reduce((n, f) => n + f.bytes, 0);
  return { id, before, after, delta: after - before, cap,
    sha256: unique.length === 1 ? unique[0].sha256 : sha256String(unique.map(f => f.text).join('')),
    files: unique.map(({ text, ...metadata }) => metadata) };
}

function measure(slot, old, docs) {
  const files = [];
  const reasons = [];
  const { id, relFromA, plannedAfterCeilingBytes: cap } = slot;
  const group = B1_SLOTS.includes(slot) ? 'B1' : 'B2';
  if (old?.id !== id || old.relFromA !== relFromA || old.bytes !== slot.expectedBeforeBytes ||
      old.plannedAfterCeilingBytes !== cap || !/^[a-f0-9]{64}$/.test(old.sha256)) {
    throw new HarnessError('BEFORE_SLOT_MISMATCH', id);
  }
  for (const rel of pathsOf(slot)) {
    const doc = docs[rel];
    if (!doc?.text) {
      reasons.push(slot === L_SLOT ? 'L_MISSING' : `${group}_MISSING:${rel}`);
      continue;
    }
    const bytes = Buffer.byteLength(doc.text);
    const name = path.basename(rel);
    const partCap = partCaps.get(name);
    if (partCap !== undefined && bytes > partCap) reasons.push(`B2_PART_CAP:${name}`);
    const links = extractMarkdownLinks(doc.text).filter(l => l.kind !== 'external-url' && l.kind !== 'anchor')
      .map(l => path.posix.normalize(path.posix.join(path.posix.dirname(rel), l.target.split('#')[0])));
    for (const link of links) {
      if (!slots.some(s => pathsOf(s).includes(link))) reasons.push(`UNBUDGETED_REFERENCE:${link}`);
    }
    files.push({ ...doc, rel, bytes, cap: partCap ?? cap, sha256: sha256String(doc.text), links });
  }
  const row = {
    ...priced(slot, files),
    before_path: old.path, before_file_bytes: old.bytes, before_sha256: old.sha256,
  };
  if (row.after > cap) reasons.push(`${group}_FILE_CAP:${id}`);
  return { files, reasons, row };
}

export function priceSurface(before, docs) {
  const original = [...before.gates.b2.slots, before.gates.l_delivery_loop_guard];
  const measures = slots.map((s, i) => measure(s, original[i], docs));
  const core = measures.slice(0, B1_SLOTS.length);
  const files = measures.flatMap(m => m.files);
  const b1 = priced(coreTotal, core.flatMap(m => m.files));
  const b2 = priced(routedTotal, measures.slice(0, -1).flatMap(m => m.files));
  const charged = priced(chargedTotal, files);
  const reasons = measures.flatMap(m => m.reasons);
  if (b1.after > b1.cap) reasons.push('B1_SUM_CAP');
  if (b2.after > b2.cap) reasons.push('B2_SUM_CAP');
  if (charged.after > charged.cap) reasons.push('B2_CHARGED_CAP');
  if (!files.some(f => f.links.includes(L_SLOT.relFromA))) reasons.push('L_UNLINKED');
  if (files.length !== charged.files.length) reasons.push('DUPLICATE_SLOT_PATH');
  const b1Ok = !reasons.some(r => r.startsWith('B1_'));
  return {
    b1: { ...b1, rows: core.map(m => m.row), passed: b1Ok },
    b2: { ...b2, rows: [b1, ...measures.slice(core.length, -1).map(m => m.row)],
      slots: measures.length - 1, l: measures.at(-1).row, charged, passed: !reasons.length },
    reasons: [...new Set(reasons)],
  };
}
