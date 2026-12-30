import { isDeepStrictEqual as equal } from 'node:util';
import { sha256String } from './io.mjs';
import { B2_EXTRA_SLOTS, REQUIRED_ROUTES } from './paths.mjs';

function checkOriginal(rows) {
  const ids = new Set(rows.map(r => r.call_id));
  if (rows.length !== 9 || ids.size !== rows.length || !REQUIRED_ROUTES.every(name => rows.some(r => r.route === name))) {
    return 'B3_ORIGINAL_UNMEASURED';
  }
  for (const row of rows) {
    const text = row.rendered_input_text;
    const injected = row.injected_context_docs;
    if (!row.call_id || !text || row.estimate || !Array.isArray(injected) ||
        injected.some(d => !d.sha256 || !Number.isInteger(d.utf8_bytes) || d.utf8_bytes < 1) ||
        sha256String(text) !== row.rendered_input_sha256 ||
        Buffer.byteLength(text) !== row.rendered_input_utf8_bytes ||
        injected.reduce((n, d) => n + d.utf8_bytes, 0) !== row.injected_context_utf8_bytes ||
        row.total_serialized_utf8_bytes !== row.rendered_input_utf8_bytes + row.injected_context_utf8_bytes) {
      return 'B3_ORIGINAL_UNMEASURED';
    }
  }
}

function mergedRequest(rows) {
  const merged = rows.find(r => r.route === 'Before/After');
  const binding = merged.merged_in_v4;
  const parent = rows.find(r => r.call_id === binding?.parent_call_id);
  const marker = '\n\n--- EMBEDDED PASS B BEFORE/AFTER DIRECTIVE ---\n';
  const [step, rest] = merged.rendered_input_text.split(marker);
  const embedded = rest?.split('\n\n--- FIXED BEFORE/AFTER PAIR ---')[0];
  if (!parent || parent.route !== 'Pass B' || parent.route !== binding.parent_route ||
      !merged.v4_rehearsal_task_id || parent.v4_rehearsal_task_id !== merged.v4_rehearsal_task_id ||
      !equal(parent.injected_context_docs, merged.injected_context_docs) ||
      embedded !== parent.rendered_input_text.split('\n\n--- FIXED CASE CONTEXT ---')[0] ||
      Buffer.byteLength(step) !== binding.step6_only_utf8_bytes) return null;
  return {
    parent_call_id: parent.call_id, request_id: merged.v4_rehearsal_task_id, full_call_id: merged.call_id,
    step6_only_utf8_bytes: Buffer.byteLength(step), step6_sha256: sha256String(step),
    segment_start: 0, segment_end_exclusive: Buffer.byteLength(step),
    embedded_pass_b_sha256: sha256String(embedded), full_request_utf8_bytes: merged.total_serialized_utf8_bytes,
    full_rendered_sha256: merged.rendered_input_sha256, excluded_duplicate_bytes: parent.total_serialized_utf8_bytes,
  };
}

function matches(before, request) {
  if (!before || request.estimate || request.case_id !== before.case_id || request.route !== before.route) return false;
  const scope = { ...before.scope };
  if (scope.rubric) scope.rubric = 'commercial-rubric-v5.md';
  if (!equal(scope, request.scope)) return false;
  const blind = before.route === 'Before/After';
  const expected = { 'pass-a': 'A', 'pass-b': 'B', 'step5-pixel': 'pixel', 'step5-code': 'code' };
  if (blind ? !['XY', 'YX'].includes(request.role) : request.role !== expected[before.sub_role]) return false;
  if (request.kind === 'separate_probes') return true;
  const wanted = before.raw_images.items.map(({ sha256, bytes }) => ({ sha256, bytes }));
  if (blind) return equal(request.captures, request.role === 'XY' ? wanted : wanted.toReversed());
  // A reviewer cannot save bytes by deleting a required read. The two
  // anonymous comparison packets replace the merged parent; the parent
  // Pass B itself remains subject to its complete reference inventory.
  for (const doc of before.injected_context_docs) {
    const slot = B2_EXTRA_SLOTS.find(s => doc.path.endsWith(`/${s.relFromA}`));
    if (!slot || !(slot.plannedV5RelFromA ?? [slot.relFromA]).every(p => request.injected.includes(p))) return false;
  }
  return wanted.every(i => request.captures.some(c => equal(i, c)));
}

function measure(request, docs) {
  const { parts, captures, probe, injected, ...meta } = request;
  const { common, role, fixed, inline, resent, tool_returns } = parts;
  const blocks = [common, role, fixed, inline, ...resent, ...tool_returns].filter(Boolean);
  const text = blocks.join('\n');
  // Direct document reads are billed at raw UTF-8 length, just as in
  // routes-before.mjs. Unlike the disk gate, do not dedupe these reads.
  const context = injected.map(rel => docs[rel]);
  const injectedDocs = context.map(d => ({ path: d.path, utf8_bytes: Buffer.byteLength(d.text), sha256: sha256String(d.text) }));
  const bytes = Buffer.byteLength(text);
  const injectedBytes = injectedDocs.reduce((sum, d) => sum + d.utf8_bytes, 0);
  return {
    ...meta, rendered_input_text: text, rendered_input_utf8_bytes: bytes, rendered_input_sha256: sha256String(text),
    components: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Array.isArray(v)
      ? v.map(s => Buffer.byteLength(s)) : Buffer.byteLength(v ?? '')])),
    separators_utf8_bytes: blocks.length - 1, injected_context_docs: injectedDocs,
    injected_context_utf8_bytes: injectedBytes, total_serialized_utf8_bytes: bytes + injectedBytes,
    serialized_sha256: sha256String(text + context.map(d => d.text).join('')),
    raw_images: { count: captures.length, total_bytes: captures.reduce((sum, i) => sum + i.bytes, 0), items: captures },
    probe: probe ?? null, tokens: request.tokens ?? null,
  };
}

function metrics(rows) {
  const sizes = rows.map(r => r.total_serialized_utf8_bytes);
  return {
    requests: rows.length, peak: Math.max(0, ...sizes), cumulative: sizes.reduce((a, b) => a + b, 0),
    cost: {
      raw_image_count: rows.reduce((n, r) => n + r.raw_images.count, 0),
      raw_image_bytes: rows.reduce((n, r) => n + r.raw_images.total_bytes, 0),
      inline_probe_count: rows.filter(r => r.probe).length,
      inline_probe_bytes: rows.reduce((n, r) => n + (r.probe?.bytes ?? 0), 0),
      tokens: rows.every(r => Number.isSafeInteger(r.tokens)) ? rows.reduce((n, r) => n + r.tokens, 0) : null,
    },
  };
}

function compare(beforeRows, afterRows, name) {
  const before = metrics(beforeRows);
  const after = metrics(afterRows);
  const delta = { peak: after.peak - before.peak, cumulative: after.cumulative - before.cumulative };
  const reasons = Object.keys(delta).filter(k => delta[k] > 0).map(k => `B3_${k.toUpperCase()}:${name}`);
  return { name, before, after, delta, reasons };
}

export function priceRoutes(before, requests, docs) {
  const originalError = checkOriginal(before);
  if (originalError) return { passed: false, reasons: [originalError] };
  const merged = mergedRequest(before);
  if (!merged) return { passed: false, reasons: ['B3_MERGE_MISMATCH'] };
  const reasons = [];
  const matched = new Set();
  const unmatched = [];
  for (const request of requests) {
    const original = before.find(r => r.call_id === request.original_call_id);
    if (!matches(original, request)) unmatched.push(request.call_id);
    else if (request.kind !== 'separate_probes') matched.add(original.call_id);
  }
  if (matched.size !== before.length || unmatched.length ||
      !['XY', 'YX'].every(role => requests.some(r => r.role === role && r.kind !== 'separate_probes'))) {
    reasons.push('B3_UNMATCHED');
  }
  if (new Set(requests.map(r => r.call_id)).size !== requests.length || requests.some(r => !r.call_id)) {
    reasons.push('B3_REQUEST_ID');
  }
  const rows = requests.map(r => measure(r, docs));
  const routes = REQUIRED_ROUTES.map(route => compare(
    before.filter(r => r.route === route), rows.filter(r => r.route === route), route));
  const total = compare(before.filter(r => r.call_id !== merged.parent_call_id), rows, 'total');
  reasons.push(...routes.flatMap(r => r.reasons), ...total.reasons);
  return { passed: !reasons.length, reasons, merged, routes, total, unmatched, requests: rows };
}
