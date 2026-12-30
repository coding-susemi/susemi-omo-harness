import fs from 'node:fs';
import path from 'node:path';
import { readJsonFile, sha256File, sha256String } from './io.mjs';
import {
  B1_SLOTS,
  B2_EXTRA_SLOTS,
  EXPECTED_GATES,
  L_SLOT,
  REFUSED_MEMORY_ROOT,
  REQUIRED_ROUTES,
  V4_FROZEN_REPLAY_SLOTS,
  normalizePosix,
} from './paths.mjs';

function checkSlotAgainstDisk(rootA, recorded, errors) {
  const livePath = `${rootA}/${recorded.relFromA}`;
  if (!fs.existsSync(livePath)) {
    errors.push(`MISSING_BASELINE_FILE:${recorded.relFromA}`);
    return 0;
  }
  const actual = sha256File(livePath);
  if (actual.bytes !== recorded.bytes) {
    errors.push(`FILE_BYTES_MISMATCH:${recorded.relFromA}:expected=${recorded.bytes}:actual=${actual.bytes}`);
  }
  if (actual.sha256 !== recorded.sha256) {
    errors.push(`FILE_SHA_MISMATCH:${recorded.relFromA}`);
  }
  return actual.bytes;
}

function checkRestoreManifest(ctx, errors) {
  const { rootA, restoreDir, manifestPath } = ctx;
  if (!fs.existsSync(manifestPath)) {
    errors.push(`MISSING_RESTORE_MANIFEST:${manifestPath}`);
    return 0;
  }
  const manifest = readJsonFile(manifestPath).data;
  if (!Array.isArray(manifest.preserved) || manifest.preserved.length === 0) {
    errors.push('EMPTY_RESTORE_MANIFEST');
    return 0;
  }
  let verifiedCount = 0;
  for (const item of manifest.preserved) {
    const copyPath = path.join(restoreDir, item.restore_rel_path);
    if (!fs.existsSync(copyPath)) {
      errors.push(`MISSING_RESTORE_COPY:${item.rel_from_a}`);
    } else {
      const copyStat = sha256File(copyPath);
      if (copyStat.sha256 !== item.sha256 || copyStat.bytes !== item.bytes) {
        errors.push(`RESTORE_COPY_SHA_MISMATCH:${item.rel_from_a}`);
      }
    }
    const sourcePath = `${rootA}/${item.rel_from_a}`;
    if (!fs.existsSync(sourcePath)) {
      errors.push(`MISSING_RESTORE_SOURCE:${item.rel_from_a}`);
    } else {
      const srcStat = sha256File(sourcePath);
      if (srcStat.sha256 !== item.sha256 || srcStat.bytes !== item.bytes) {
        errors.push(`RESTORE_SOURCE_SHA_MISMATCH:${item.rel_from_a}`);
      } else {
        verifiedCount += 1;
      }
    }
  }
  return verifiedCount;
}

function checkRoutesBefore(routesPath, errors) {
  if (!fs.existsSync(routesPath)) {
    errors.push(`MISSING_ROUTES_BEFORE:${routesPath}`);
    return Object.freeze({ count: 0, routes: Object.freeze([]) });
  }
  const raw = fs.readFileSync(routesPath, 'utf8').trim();
  if (!raw) {
    errors.push('EMPTY_ROUTES_BEFORE');
    return Object.freeze({ count: 0, routes: Object.freeze([]) });
  }
  const lines = raw.split(/\r?\n/);
  const seenRoutes = new Set();
  const seenCallIds = new Set();
  const refusedLower = normalizePosix(REFUSED_MEMORY_ROOT).toLowerCase();

  for (let i = 0; i < lines.length; i += 1) {
    const row = JSON.parse(lines[i]);
    if (typeof row.route !== 'string' || !row.route) errors.push(`ROUTE_ROW_MISSING_ROUTE:${i}`);
    else seenRoutes.add(row.route);
    if (typeof row.call_id !== 'string' || !row.call_id) errors.push(`ROUTE_ROW_MISSING_CALL_ID:${i}`);
    else if (seenCallIds.has(row.call_id)) errors.push(`DUPLICATE_ROUTE_CALL_ID:${row.call_id}`);
    else seenCallIds.add(row.call_id);

    if (typeof row.rendered_input_text !== 'string' || row.rendered_input_text.length === 0) {
      errors.push(`EMPTY_RENDERED_INPUT:${row.call_id ?? i}`);
    } else {
      const actualBytes = Buffer.byteLength(row.rendered_input_text, 'utf8');
      if (actualBytes !== row.rendered_input_utf8_bytes) {
        errors.push(`ROUTE_UTF8_LENGTH_MISMATCH:${row.call_id}`);
      }
      if (sha256String(row.rendered_input_text) !== row.rendered_input_sha256) {
        errors.push(`ROUTE_RENDERED_SHA_MISMATCH:${row.call_id}`);
      }
    }
    const serializedPaths = [...(row.source_docs ?? []), ...(row.injected_context_docs ?? [])].map((d) => String(d.path ?? '').toLowerCase());
    if (serializedPaths.some((p) => p.includes(refusedLower))) {
      errors.push(`REFUSED_MEMORY_PATH_IN_ROUTE:${row.call_id}`);
    }
  }

  for (const reqRoute of REQUIRED_ROUTES) {
    if (!seenRoutes.has(reqRoute)) errors.push(`MISSING_REQUIRED_ROUTE:${reqRoute}`);
  }
  return Object.freeze({ count: lines.length, routes: Object.freeze([...seenRoutes].sort()) });
}

export function verifyBaselineSnapshot(params) {
  const { rootA, runPaths, rehearsalManifestPath } = params;
  const errors = [];

  if (!fs.existsSync(runPaths.beforeJson)) {
    errors.push(`MISSING_BEFORE_JSON:${runPaths.beforeJson}`);
    return Object.freeze({ ok: false, errors: Object.freeze(errors), summary: null });
  }

  const before = readJsonFile(runPaths.beforeJson).data;
  const b1Map = new Map(before.gates.b1.files.map((f) => [f.relFromA, f]));
  const b2Map = new Map(before.gates.b2.slots.map((f) => [f.relFromA, f]));

  let b1Actual = 0;
  for (const slot of B1_SLOTS) {
    const rec = b1Map.get(slot.relFromA);
    if (!rec) errors.push(`MISSING_BEFORE_RECORD:${slot.relFromA}`);
    else b1Actual += checkSlotAgainstDisk(rootA, rec, errors);
  }
  if (b1Actual !== EXPECTED_GATES.B1) {
    errors.push('B1_BYTES_MISMATCH');
  }

  let b2ExtraActual = 0;
  for (const slot of B2_EXTRA_SLOTS) {
    const rec = b2Map.get(slot.relFromA);
    if (!rec) errors.push(`MISSING_BEFORE_RECORD:${slot.relFromA}`);
    else b2ExtraActual += checkSlotAgainstDisk(rootA, rec, errors);
  }
  const b2Actual = b1Actual + b2ExtraActual;
  if (b2Actual !== EXPECTED_GATES.B2) {
    errors.push('B2_BYTES_MISMATCH');
  }

  const lActual = checkSlotAgainstDisk(rootA, before.gates.l_delivery_loop_guard, errors);
  if (lActual !== EXPECTED_GATES.L) {
    errors.push('L_BYTES_MISMATCH');
  }

  const manifest = readJsonFile(rehearsalManifestPath).data;
  const pinnedResults = {};
  for (const pin of V4_FROZEN_REPLAY_SLOTS) {
    const livePath = `${rootA}/${pin.relFromA}`;
    const expectedSha = manifest[pin.manifestKey];
    if (!fs.existsSync(livePath)) {
      errors.push(`MISSING_V4_FROZEN_FILE:${pin.relFromA}`);
      pinnedResults[pin.manifestKey] = { match: false, expected: expectedSha, actual: null };
    } else {
      const actualSha = sha256File(livePath).sha256;
      const match = actualSha === expectedSha;
      if (!match) errors.push(`V4_PINNED_SHA_MISMATCH:${pin.manifestKey}`);
      pinnedResults[pin.manifestKey] = { match, expected: expectedSha, actual: actualSha };
    }
  }

  const restoreVerified = checkRestoreManifest(
    { rootA, restoreDir: runPaths.restoreDir, manifestPath: runPaths.restoreManifest },
    errors,
  );
  const routesSummary = checkRoutesBefore(runPaths.routesBeforeJsonl, errors);

  if (Array.isArray(before.new_v5_paths_absent)) {
    for (const entry of before.new_v5_paths_absent) {
      if (entry.exists !== false) {
        errors.push(`UNEXPECTED_NEW_PATH_PRESENT:${entry.path}`);
      }
    }
  }
  if (before.noop_entrypoint?.is_noop !== true) {
    errors.push('NOOP_ENTRYPOINT_VIOLATED');
  }
  if (Array.isArray(before.inventory?.forbidden_external_skills_present) && before.inventory.forbidden_external_skills_present.length > 0) {
    errors.push('FORBIDDEN_EXTERNAL_SKILLS_PRESENT');
  }

  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    summary: Object.freeze({
      b1_bytes: b1Actual,
      b2_bytes: b2Actual,
      l_bytes: lActual,
      pinned_v4_shas: pinnedResults,
      restore_verified_count: restoreVerified,
      routes_before: routesSummary,
    }),
  });
}
