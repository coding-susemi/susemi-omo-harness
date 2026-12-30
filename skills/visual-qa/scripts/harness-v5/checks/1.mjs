import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyBaselineSnapshot } from '../lib/baseline-verify.mjs';
import { readJsonFile, sha256File } from '../lib/io.mjs';
import { B1_SLOTS, B2_EXTRA_SLOTS, L_SLOT, V4_FROZEN_REPLAY_SLOTS, normalizePosix } from '../lib/paths.mjs';

function copyFileEnsured(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function buildIsolatedCopy(ctx, prefix) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), `dhv5-qa1-${prefix}-`));
  const isoA = path.join(tmpRoot, 'agent');
  const isoQ = path.join(tmpRoot, 'run');

  const manifest = readJsonFile(ctx.runPaths.restoreManifest).data;
  const relsToCopy = new Set([
    ...B1_SLOTS.map((s) => s.relFromA),
    ...B2_EXTRA_SLOTS.map((s) => s.relFromA),
    L_SLOT.relFromA,
    ...manifest.preserved.map((p) => p.rel_from_a),
  ]);
  const frozenRootA = path.join(ctx.runPaths.restoreDir, 'agent');
  for (const rel of relsToCopy) {
    copyFileEnsured(path.join(frozenRootA, rel), path.join(isoA, rel));
  }

  copyFileEnsured(ctx.runPaths.beforeJson, path.join(isoQ, 'before.json'));
  copyFileEnsured(ctx.runPaths.routesBeforeJsonl, path.join(isoQ, 'routes-before.jsonl'));
  copyFileEnsured(ctx.runPaths.restoreManifest, path.join(isoQ, 'restore', 'manifest.json'));
  for (const item of manifest.preserved) {
    copyFileEnsured(
      path.join(ctx.runPaths.restoreDir, item.restore_rel_path),
      path.join(isoQ, 'restore', item.restore_rel_path),
    );
  }

  const isoRunPaths = Object.freeze({
    runId: ctx.runId,
    Q: normalizePosix(isoQ),
    beforeJson: normalizePosix(path.join(isoQ, 'before.json')),
    routesBeforeJsonl: normalizePosix(path.join(isoQ, 'routes-before.jsonl')),
    restoreDir: normalizePosix(path.join(isoQ, 'restore')),
    restoreManifest: normalizePosix(path.join(isoQ, 'restore', 'manifest.json')),
  });

  return Object.freeze({ tmpRoot, isoA: normalizePosix(isoA), isoRunPaths });
}

function applyMutation(isoA, spec) {
  const targetPath = path.join(isoA, spec.target_rel_from_a);
  if (spec.mutation === 'flip_1_byte_inplace') {
    const buf = fs.readFileSync(targetPath);
    const mutated = Buffer.from(buf);
    mutated[0] = mutated[0] ^ 0x01;
    fs.writeFileSync(targetPath, mutated);
    return;
  }
  if (spec.mutation === 'delete_file') {
    fs.unlinkSync(targetPath);
    return;
  }
  throw new Error(`UNSUPPORTED_MUTATION:${spec.mutation}`);
}

function verifyLiveV4PinnedReplayFiles(rootA, manifestPath) {
  const manifest = readJsonFile(manifestPath).data;
  const errors = [];
  const files = {};
  for (const pin of V4_FROZEN_REPLAY_SLOTS) {
    const livePath = `${rootA}/${pin.relFromA}`;
    const expectedSha = manifest[pin.manifestKey];
    if (!fs.existsSync(livePath)) {
      errors.push(`LIVE_MISSING_V4_FROZEN_FILE:${pin.relFromA}`);
      files[pin.manifestKey] = { match: false, expected: expectedSha, actual: null };
    } else {
      const actualSha = sha256File(livePath).sha256;
      const match = actualSha === expectedSha;
      if (!match) errors.push(`LIVE_V4_PINNED_SHA_MISMATCH:${pin.manifestKey}`);
      files[pin.manifestKey] = { match, expected: expectedSha, actual: actualSha };
    }
  }
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors), files: Object.freeze(files) });
}

function runHappy(ctx, fixture) {
  const manifestPath = `${ctx.paths.J}/rehearsal-manifest.json`;
  const frozenRootA = normalizePosix(path.join(ctx.runPaths.restoreDir, 'agent'));
  const baselineCheck = verifyBaselineSnapshot({
    rootA: frozenRootA,
    runPaths: ctx.runPaths,
    rehearsalManifestPath: manifestPath,
  });
  const livePinned = verifyLiveV4PinnedReplayFiles(ctx.paths.A, manifestPath);
  const allErrors = Object.freeze([...baselineCheck.errors, ...livePinned.errors]);

  const v4Argv = [process.execPath, 'validate-rehearsal.mjs', '--json'];
  const v4Res = spawnSync(v4Argv[0], v4Argv.slice(1), { cwd: ctx.paths.J, encoding: 'utf8' });
  const v4Parsed = v4Res.status === 0 ? JSON.parse(v4Res.stdout) : null;
  const v4Ok = v4Res.status === 0 && v4Parsed?.ok === true;

  const passed = baselineCheck.ok && livePinned.ok && v4Ok;
  return Object.freeze({
    status: passed ? 'PASS' : 'FAIL',
    input: Object.freeze({
      fixture_path: `${ctx.fixtureDir}/scenarios.json`,
      before_json: ctx.runPaths.beforeJson,
      routes_before_jsonl: ctx.runPaths.routesBeforeJsonl,
      restore_manifest: ctx.runPaths.restoreManifest,
      frozen_restore_root_a: frozenRootA,
      rehearsal_manifest: manifestPath,
    }),
    executed_commands: Object.freeze([
      Object.freeze({ argv: v4Argv, cwd: ctx.paths.J, exit_code: v4Res.status }),
    ]),
    expected: Object.freeze({
      b1_bytes: fixture.expected_gates.b1_bytes,
      b2_bytes: fixture.expected_gates.b2_bytes,
      l_bytes: fixture.expected_gates.l_bytes,
      required_routes: fixture.required_routes,
      live_v4_pinned_shas_match: true,
      v4_validate_rehearsal_exit: 0,
      baseline_errors: [],
    }),
    observed: Object.freeze({
      baseline_ok: baselineCheck.ok,
      live_v4_pinned_ok: livePinned.ok,
      live_v4_pinned_shas: livePinned.files,
      baseline_errors: allErrors,
      baseline_summary: baselineCheck.summary,
      v4_validate_rehearsal_exit: v4Res.status,
      v4_validate_rehearsal_ok: v4Parsed?.ok ?? false,
    }),
    cases: Object.freeze([
      Object.freeze({
        name: 'original_baseline_and_v4_replay_match',
        passed,
        expected_reasons: Object.freeze([]),
        observed_reasons: allErrors,
      }),
    ]),
    raw_evidence: Object.freeze([
      ctx.runPaths.beforeJson,
      ctx.runPaths.routesBeforeJsonl,
      ctx.runPaths.restoreManifest,
      ctx.runPaths.v4RehearsalJson,
      manifestPath,
    ]),
    cleanup: Object.freeze(['no temp dirs created in happy mode']),
  });
}

function runFailure(ctx, fixture) {
  const manifestPath = `${ctx.paths.J}/rehearsal-manifest.json`;
  const cases = [];
  const cleanup = [];
  const observedByCase = {};

  for (const spec of fixture.failure_cases) {
    const iso = buildIsolatedCopy(ctx, spec.name);
    let checkRes;
    try {
      applyMutation(iso.isoA, spec);
      checkRes = verifyBaselineSnapshot({
        rootA: iso.isoA,
        runPaths: iso.isoRunPaths,
        rehearsalManifestPath: manifestPath,
      });
    } finally {
      fs.rmSync(iso.tmpRoot, { recursive: true, force: true });
    }
    const cleanedUp = !fs.existsSync(iso.tmpRoot);
    cleanup.push(`removed ${normalizePosix(iso.tmpRoot)} (exists=${!cleanedUp})`);

    const observedSet = new Set(checkRes.errors);
    const expectedSet = new Set(spec.expected_reasons);
    const allExpectedPresent = spec.expected_reasons.every((r) => observedSet.has(r));
    const unexpectedReasons = checkRes.errors.filter((r) => !expectedSet.has(r));
    const casePassed = !checkRes.ok && allExpectedPresent && unexpectedReasons.length === 0 && cleanedUp;

    observedByCase[spec.name] = Object.freeze({
      rejected: !checkRes.ok,
      observed_reasons: checkRes.errors,
      unexpected_reasons: unexpectedReasons,
    });
    cases.push(Object.freeze({
      name: spec.name,
      passed: casePassed,
      isolated_copy_used: true,
      cleaned_up: cleanedUp,
      expected_reasons: spec.expected_reasons,
      observed_reasons: checkRes.errors,
      unexpected_reasons: unexpectedReasons,
    }));
  }

  const allPassed = cases.every((c) => c.passed);
  return Object.freeze({
    status: allPassed ? 'PASS' : 'FAIL',
    input: Object.freeze({
      fixture_path: `${ctx.fixtureDir}/scenarios.json`,
      injected_cases: fixture.failure_cases.map((c) => c.name),
    }),
    executed_commands: Object.freeze([
      Object.freeze({ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: allPassed ? 0 : 1 }),
    ]),
    expected: Object.freeze({
      cases: fixture.failure_cases.map((c) => Object.freeze({ name: c.name, expected_reasons: c.expected_reasons })),
    }),
    observed: Object.freeze(observedByCase),
    cases: Object.freeze(cases),
    raw_evidence: Object.freeze([
      `${ctx.fixtureDir}/scenarios.json`,
      ctx.runPaths.beforeJson,
      ctx.runPaths.restoreManifest,
      ctx.runPaths.routesBeforeJsonl,
    ]),
    cleanup: Object.freeze(cleanup),
  });
}

export function runCheck(ctx) {
  const fixture = readJsonFile(`${ctx.fixtureDir}/scenarios.json`).data;
  if (ctx.mode === 'happy') return runHappy(ctx, fixture);
  if (ctx.mode === 'failure') return runFailure(ctx, fixture);
  throw new Error(`UNSUPPORTED_MODE:${ctx.mode}`);
}
