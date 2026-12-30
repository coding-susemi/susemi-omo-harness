#!/usr/bin/env node
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  inspectNoopEntrypoint,
  inspectTestRoots,
  preserveInScopeOriginals,
  runV4RehearsalValidator,
} from './lib/baseline-snapshot.mjs';
import { listDirEntries, readJsonFile, sha256File, statMarkdownFile, writeJsonAtomic } from './lib/io.mjs';
import {
  B1_SLOTS,
  B2_EXTRA_SLOTS,
  DISK_HYGIENE_BACKUP_RELS,
  EXPECTED_GATES,
  FORBIDDEN_EXTERNAL_SKILL_NAMES,
  L_SLOT,
  ROOTS,
  V4_FROZEN_REPLAY_SLOTS,
  getRunPaths,
  normalizePosix,
  resolveRunId,
} from './lib/paths.mjs';
import { buildRoutesBeforeRecords, writeRoutesBeforeJsonl } from './lib/routes-before.mjs';

export function captureBaseline(explicitRunId) {
  const runId = resolveRunId(explicitRunId);
  const runPaths = getRunPaths(runId);
  fs.mkdirSync(runPaths.Q, { recursive: true });

  const b1Files = B1_SLOTS.map((slot) => statMarkdownFile(`${ROOTS.A}/${slot.relFromA}`, slot));
  const b2ExtraFiles = B2_EXTRA_SLOTS.map((slot) => statMarkdownFile(`${ROOTS.A}/${slot.relFromA}`, slot));
  const lFile = statMarkdownFile(`${ROOTS.A}/${L_SLOT.relFromA}`, L_SLOT);

  const b1Bytes = b1Files.reduce((s, f) => s + f.bytes, 0);
  const b2Bytes = b1Bytes + b2ExtraFiles.reduce((s, f) => s + f.bytes, 0);
  const lBytes = lFile.bytes;

  const manifestLoaded = readJsonFile(`${ROOTS.J}/rehearsal-manifest.json`);
  const manifest = manifestLoaded.data;
  const pinnedFiles = V4_FROZEN_REPLAY_SLOTS.map((pin) => {
    const filePath = `${ROOTS.A}/${pin.relFromA}`;
    const stat = sha256File(filePath);
    const expectedSha = manifest[pin.manifestKey];
    return Object.freeze({
      manifest_key: pin.manifestKey,
      rubric_file_key: pin.rubricFileKey,
      path: normalizePosix(filePath),
      bytes: stat.bytes,
      expected_sha256: expectedSha,
      actual_sha256: stat.sha256,
      match: stat.sha256 === expectedSha,
    });
  });

  const skillsInv = listDirEntries(`${ROOTS.A}/skills`);
  const extInv = listDirEntries(`${ROOTS.A}/extensions`);
  const allInstalledLower = new Set([
    ...skillsInv.entries.map((e) => e.name.toLowerCase()),
    ...extInv.entries.map((e) => e.name.toLowerCase()),
  ]);
  const forbiddenPresent = FORBIDDEN_EXTERNAL_SKILL_NAMES.filter((n) => allInstalledLower.has(n));

  const backups = DISK_HYGIENE_BACKUP_RELS.map((rel) => {
    const full = `${ROOTS.A}/${rel}`;
    return fs.existsSync(full)
      ? Object.freeze({ rel_from_a: rel, path: normalizePosix(full), exists: true, ...sha256File(full) })
      : Object.freeze({ rel_from_a: rel, path: normalizePosix(full), exists: false, bytes: 0, sha256: null });
  });

  const v4Validation = runV4RehearsalValidator(runPaths);
  const restoreManifest = preserveInScopeOriginals(runPaths);
  const routeRecords = buildRoutesBeforeRecords(runId);
  const routesMeta = writeRoutesBeforeJsonl(runPaths.routesBeforeJsonl, routeRecords);

  const beforeDoc = Object.freeze({
    schema: 'harness-v5-before-v1',
    dh_run_id: runId,
    captured_at_utc: new Date().toISOString(),
    gates: Object.freeze({
      b1: Object.freeze({ expected_bytes: EXPECTED_GATES.B1, actual_bytes: b1Bytes, match: b1Bytes === EXPECTED_GATES.B1, files: b1Files }),
      b2: Object.freeze({ expected_bytes: EXPECTED_GATES.B2, actual_bytes: b2Bytes, match: b2Bytes === EXPECTED_GATES.B2, slots: [...b1Files, ...b2ExtraFiles] }),
      l_delivery_loop_guard: Object.freeze({ expected_bytes: EXPECTED_GATES.L, actual_bytes: lBytes, match: lBytes === EXPECTED_GATES.L, ...lFile }),
    }),
    v4_pinned_replay_files: Object.freeze({
      manifest_path: normalizePosix(`${ROOTS.J}/rehearsal-manifest.json`),
      manifest_sha256: manifestLoaded.sha256,
      excluded_refused_memory_contract: 'oracleReceiptContract (under refused memory repo; intentionally unread)',
      files: pinnedFiles,
    }),
    v4_rehearsal_validation: v4Validation,
    routes_before: Object.freeze({ path: normalizePosix(runPaths.routesBeforeJsonl), ...routesMeta }),
    restore_manifest_path: normalizePosix(runPaths.restoreManifest),
    new_v5_paths_absent: restoreManifest.absent_new_paths,
    disk_hygiene_backups: Object.freeze({ total_bytes: backups.reduce((s, b) => s + b.bytes, 0), active_budget_contribution: 0, files: backups }),
    inventory: Object.freeze({
      skills_dir: normalizePosix(`${ROOTS.A}/skills`),
      skills_count: skillsInv.entries.length,
      skills: skillsInv.entries,
      extensions_dir: normalizePosix(`${ROOTS.A}/extensions`),
      extensions_count: extInv.entries.length,
      extensions: extInv.entries,
      forbidden_external_skills_present: forbiddenPresent,
    }),
    noop_entrypoint: inspectNoopEntrypoint(),
    test_roots: inspectTestRoots(),
  });

  writeJsonAtomic(runPaths.beforeJson, beforeDoc);

  const mismatches = [];
  if (b1Bytes !== EXPECTED_GATES.B1) mismatches.push(`B1 mismatch: expected=${EXPECTED_GATES.B1} actual=${b1Bytes}`);
  if (b2Bytes !== EXPECTED_GATES.B2) mismatches.push(`B2 mismatch: expected=${EXPECTED_GATES.B2} actual=${b2Bytes}`);
  if (lBytes !== EXPECTED_GATES.L) mismatches.push(`L mismatch: expected=${EXPECTED_GATES.L} actual=${lBytes}`);
  for (const p of pinnedFiles) {
    if (!p.match) mismatches.push(`Pinned SHA mismatch: ${p.manifest_key}`);
  }
  if (v4Validation.exit_code !== 0) mismatches.push(`v4 validate-rehearsal exit=${v4Validation.exit_code}`);
  if (forbiddenPresent.length > 0) mismatches.push(`Forbidden skills installed: ${forbiddenPresent.join(',')}`);

  return Object.freeze({ ok: mismatches.length === 0, mismatches, runPaths, beforeDoc });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runFlagIdx = process.argv.indexOf('--run');
  const explicitRun = runFlagIdx >= 0 ? process.argv[runFlagIdx + 1] : undefined;
  const result = captureBaseline(explicitRun);
  console.log(JSON.stringify({
    ok: result.ok,
    dh_run_id: result.runPaths.runId,
    b1_bytes: result.beforeDoc.gates.b1.actual_bytes,
    b2_bytes: result.beforeDoc.gates.b2.actual_bytes,
    l_bytes: result.beforeDoc.gates.l_delivery_loop_guard.actual_bytes,
    v4_exit_code: result.beforeDoc.v4_rehearsal_validation.exit_code,
    routes_count: result.beforeDoc.routes_before.count,
    mismatches: result.mismatches,
  }, null, 2));
  process.exit(result.ok ? 0 : 1);
}
