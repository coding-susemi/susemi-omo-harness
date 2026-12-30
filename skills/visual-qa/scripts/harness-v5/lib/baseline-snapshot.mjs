import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readFileBytesSafe, sha256Buffer, sha256File, walkFilesRelative, writeJsonAtomic, writeTextAtomic } from './io.mjs';
import {
  ABSENT_NEW_V5_PATHS,
  ANDROID_APP_TARGETS,
  B1_SLOTS,
  B2_EXTRA_SLOTS,
  IN_SCOPE_DETECT_REL_FILES,
  L_SLOT,
  ROOTS,
  normalizePosix,
} from './paths.mjs';

export function inspectNoopEntrypoint() {
  const indexPath = `${ROOTS.W}/index.js`;
  const pkgPath = `${ROOTS.W}/package.json`;
  const buf = readFileBytesSafe(indexPath);
  const text = buf.toString('utf8');
  const isNoop = text.includes('before_agent_start') && text.includes('=> undefined');
  return Object.freeze({
    path: normalizePosix(indexPath),
    exists: true,
    bytes: buf.length,
    sha256: sha256Buffer(buf),
    is_noop: isNoop,
    package_json: Object.freeze({ path: normalizePosix(pkgPath), ...sha256File(pkgPath) }),
  });
}

export function inspectTestRoots() {
  const tsconfigPath = `${ROOTS.D}/tsconfig.json`;
  const testingFiles = walkFilesRelative(`${ROOTS.D}/testing`).map((rel) => {
    const full = `${ROOTS.D}/testing/${rel}`;
    return Object.freeze({ rel, path: normalizePosix(full), ...sha256File(full) });
  });
  const rulesFiles = walkFilesRelative(`${ROOTS.D}/rules`);
  const androidApps = ANDROID_APP_TARGETS.map((target) => {
    const repoRoot = `${ROOTS.P}/${target.app}`;
    const testDir = `${repoRoot}/${target.testDirRel}`;
    const gradlePath = `${repoRoot}/app/build.gradle.kts`;
    const headRes = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' });
    const testFiles = fs.existsSync(testDir)
      ? fs.readdirSync(testDir).sort().map((name) => Object.freeze({ name, ...sha256File(`${testDir}/${name}`) }))
      : [];
    return Object.freeze({
      app: target.app,
      repo_root: normalizePosix(repoRoot),
      git_head: headRes.status === 0 ? headRes.stdout.trim() : null,
      build_gradle_kts: fs.existsSync(gradlePath) ? Object.freeze({ path: normalizePosix(gradlePath), ...sha256File(gradlePath) }) : null,
      test_dir: Object.freeze({ path: normalizePosix(testDir), exists: fs.existsSync(testDir), file_count: testFiles.length, files: testFiles }),
      geometry_v5_test_exists: fs.existsSync(`${testDir}/GeometryV5Test.kt`),
    });
  });
  return Object.freeze({
    web_detect: Object.freeze({
      root: normalizePosix(ROOTS.D),
      tsconfig: Object.freeze({ path: normalizePosix(tsconfigPath), ...sha256File(tsconfigPath) }),
      testing_dir: Object.freeze({ path: normalizePosix(`${ROOTS.D}/testing`), files: testingFiles }),
      rules_count: rulesFiles.length,
      geometry_v5_rule_exists: fs.existsSync(`${ROOTS.D}/rules/layout/geometry-v5.ts`),
      geometry_v5_test_exists: fs.existsSync(`${ROOTS.D}/testing/geometry-v5.test.ts`),
    }),
    android_apps: Object.freeze(androidApps),
  });
}

export function preserveInScopeOriginals(runPaths) {
  const rels = [
    ...B1_SLOTS.map((s) => s.relFromA),
    ...B2_EXTRA_SLOTS.map((s) => s.relFromA),
    L_SLOT.relFromA,
    'extensions/design-workflow/index.js',
    ...IN_SCOPE_DETECT_REL_FILES,
  ];
  const preserved = [];
  for (const relFromA of rels) {
    const srcPath = `${ROOTS.A}/${relFromA}`;
    const buf = readFileBytesSafe(srcPath);
    const restoreRel = `agent/${relFromA}`;
    const destPath = path.join(runPaths.restoreDir, restoreRel);
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.writeFileSync(destPath, buf);
    preserved.push(Object.freeze({
      rel_from_a: relFromA,
      source_path: normalizePosix(srcPath),
      restore_rel_path: restoreRel,
      restore_path: normalizePosix(destPath),
      bytes: buf.length,
      sha256: sha256Buffer(buf),
    }));
  }
  const absentNewPaths = ABSENT_NEW_V5_PATHS.map((p) => Object.freeze({
    path: normalizePosix(p),
    exists: fs.existsSync(p),
  }));
  const manifest = Object.freeze({
    schema: 'harness-v5-restore-manifest-v1',
    dh_run_id: runPaths.runId,
    captured_at_utc: new Date().toISOString(),
    preserved_count: preserved.length,
    preserved: Object.freeze(preserved),
    absent_new_paths: Object.freeze(absentNewPaths),
  });
  writeJsonAtomic(runPaths.restoreManifest, manifest);
  return manifest;
}

export function runV4RehearsalValidator(runPaths) {
  const argv = [process.execPath, 'validate-rehearsal.mjs', '--json'];
  const res = spawnSync(argv[0], argv.slice(1), { cwd: ROOTS.J, encoding: 'utf8' });
  const stdoutText = res.stdout ?? '';
  writeTextAtomic(runPaths.v4RehearsalJson, stdoutText);
  const parsed = res.status === 0 ? JSON.parse(stdoutText) : null;
  return Object.freeze({
    command: argv,
    cwd: normalizePosix(ROOTS.J),
    exit_code: res.status,
    stderr: res.stderr ?? '',
    stdout_path: normalizePosix(runPaths.v4RehearsalJson),
    stdout_sha256: sha256Buffer(Buffer.from(stdoutText, 'utf8')),
    parsed_summary: parsed
      ? Object.freeze({
          ok: parsed.ok,
          controlsPassed: parsed.controlsPassed,
          receiptsValidated: parsed.receiptsValidated,
          falsePass: parsed.falsePass,
          falseFail: parsed.falseFail,
          totalCalls: parsed.totalCalls,
          manifestSha256: parsed.manifestSha256,
        })
      : null,
  });
}
