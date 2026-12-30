import { createAnonymousPackets, runVisualQaImageDiff } from '../compare.mjs';
import { HarnessError, sha256File, sha256String } from './io.mjs';

const refs = 'skills/visual-qa/references';
const rubric = `${refs}/commercial-rubric-v5.md`;
const hig = `${refs}/hig-checklist-v5.md`;
const mobile = 'skills/frontend/references/mobile-craft-v5.md';
const template = `${refs}/qa-pass-templates-v5.md`;
const receipt = `${refs}/oracle-receipt-v5.md`;
const sourceRoles = new Map([['pass-a', 'A'], ['pass-b', 'B'], ['step5-pixel', 'pixel'], ['step5-code', 'code']]);

function section(text, start, end) {
  const index = text.indexOf(start);
  const stop = text.indexOf(end, index + start.length);
  if (index < 0 || stop < 0) throw new HarnessError('MISSING_SECTION', start);
  return text.slice(index, stop).trimEnd();
}

// One header instead of repeating eight column names in every hotspot.
// Every original key/value and its ordering survives the wire conversion.
function handoff(diff) {
  const columns = Object.keys(diff.hotspots[0] ?? {});
  const rows = diff.hotspots.map(h => columns.map(c => h[c]));
  if (diff.hotspots.some(h => JSON.stringify(Object.keys(h)) !== JSON.stringify(columns))) {
    throw new HarnessError('HOTSPOT_SCHEMA', diff.summary);
  }
  return JSON.stringify({ ...diff, hotspot_columns: columns, hotspots: rows });
}

export function buildReplays(routes, docs) {
  const tpl = docs[template].text;
  const oracle = docs[receipt].text;
  const common = section(oracle, 'Use fresh blind', 'Verifier:') + '\n' +
    section(oracle, 'Return `answer`', 'Verifier-only');
  const pass = `${common}\n${section(tpl, '## Dispatch,', '## Pass A')}`;
  const step = `${common}\n${section(tpl, '## Step 5', '### 5.1')}`;
  const roles = {
    A: [pass, section(tpl, '## Pass A', '## Pass B'), [rubric, hig, mobile]],
    B: [pass, section(tpl, '## Pass B', '## Step 5'), [rubric, hig, mobile]],
    pixel: [step, section(tpl, '### 5.1', '### 5.2'), [rubric]],
    code: [step, section(tpl, '### 5.2', '## Step 6'), [mobile]],
  };
  const pair = routes.find(r => r.route === 'Before/After');
  const [left, right] = pair.raw_images.items;
  const files = [...new Set(routes.flatMap(r => r.raw_images.items.map(i => i.path)))];
  for (const image of routes.flatMap(r => r.raw_images.items)) {
    const actual = sha256File(image.path);
    if (actual.sha256 !== image.sha256 || actual.bytes !== image.bytes) {
      throw new HarnessError('CAPTURE_DRIFT', image.id);
    }
  }
  // These controls measure prompt changes only. They do not form a matched
  // shipping pair. No metadata or diff is delivered to the blind roles.
  const packets = createAnonymousPackets(left.path, right.path);
  const tool = runVisualQaImageDiff(left.path, right.path);
  const requests = [];
  for (const record of routes) {
    const { call_id: original_call_id, route, case_id, scope } = record;
    const conditions = structuredClone(scope);
    if (conditions.rubric) conditions.rubric = rubric.split('/').at(-1);
    const anchor = { original_call_id, route, case_id, scope: conditions };
    if (record === pair) {
      for (const packet of [packets.xy, packets.yx]) {
        const role = packet.direction;
        const instruction = 'Inspect both anonymous captures directly. Choose First or Second. Note first glance, next action, distractor.';
        const captures = packet.images.map(img => ({ sha256: img.sha256, bytes: Buffer.byteLength(img.base64, 'base64') }));
        requests.push({ ...anchor, role, captures, injected: [], packet_sha256: packets.packet_sha256[role],
          parts: { common, role: instruction, inline: 'First,Second', resent: [], tool_returns: [] } });
      }
      continue;
    }
    const role = sourceRoles.get(record.sub_role);
    const [shared, prompt, injected] = roles[role];
    const marker = '--- FIXED CASE CONTEXT ---';
    const start = record.rendered_input_text.indexOf(marker);
    if (start < 0) throw new HarnessError('CASE_CONTEXT', case_id);
    const fixed = record.rendered_input_text.slice(start);
    const reveal = (role === 'A' || role === 'B') && case_id === right.id;
    const captures = (reveal ? [left, right] : record.raw_images.items).map(({ sha256, bytes }) => ({ sha256, bytes }));
    const inline = reveal ? `Post-lock only. Pair: ${left.id}, ${right.id}. No shipping pin or votes: UNVERIFIED.` : '';
    const body = prompt.replace(/\{[^}]+\}/g, 'See fixed case below; unavailable evidence = UNVERIFIED.');
    requests.push({ ...anchor, role, injected, captures,
      parts: { common: shared, role: body, fixed, inline, resent: [], tool_returns: reveal ? [handoff(tool.diff)] : [] } });
  }
  return { files, tool, requests, sources: [template, receipt].map(rel => ({
    path: docs[rel].path, sha256: sha256String(docs[rel].text),
  })) };
}

// A missing selector is not silently assigned one of the three historical
// captures. Retain its real template and shard text, mark the evidence gap.
export function renderSchedule(replays, slots, matrix) {
  return slots.map(slot => {
    const { call_id, role, case_id, atom_ids, kind, probe } = slot;
    const basis = replays.find(r => r.role === role && r.case_id === case_id);
    const source = basis ?? replays.find(r => r.role === role);
    const meta = { call_id, role, case_id, kind, round: slot.round, probe };
    if (kind === 'separate_probes') {
      return { ...source, ...meta, injected: [], captures: [],
        parts: { common: source.parts.common, role: 'Inspect the inline probe only.', inline: '', resent: [], tool_returns: [] } };
    }
    const absent = { original_call_id: null, scope: null, captures: [] };
    const description = matrix.find(m => m.id === case_id)?.applies;
    const fixed = basis ? source.parts.fixed : `CASE_ID: ${case_id}\n${description}\nCAPTURE: UNVERIFIED`;
    const assignment = atom_ids.length ? `Active shard only; one finding or disposition per ID:\n${atom_ids.join('\n')}` : '';
    const inline = [source.parts.inline, assignment].filter(Boolean).join('\n');
    return { ...source, ...meta, ...(basis ? {} : absent), parts: { ...source.parts, fixed, inline } };
  });
}
