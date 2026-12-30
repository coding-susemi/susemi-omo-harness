#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256File, writeJsonAtomic } from './lib/io.mjs';
import { ROOTS, getRunPaths, normalizePosix, resolveRunId } from './lib/paths.mjs';

const VALID_ID_RE = /^[A-Za-z0-9_-]+$/;
const VALID_MODES = Object.freeze(new Set(['happy', 'failure']));

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let explicitRun;
  const positional = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--run') {
      explicitRun = args[i + 1];
      i += 1;
    } else {
      positional.push(args[i]);
    }
  }
  return Object.freeze({ id: positional[0], mode: positional[1], explicitRun });
}

function collectBuildInfo(checkPath) {
  const gitRes = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOTS.WS, encoding: 'utf8' });
  const qaPath = `${ROOTS.H}/qa.mjs`;
  return Object.freeze({
    node_version: process.version,
    platform: process.platform,
    arch: process.arch,
    workspace_git_head: gitRes.status === 0 ? gitRes.stdout.trim() : null,
    qa_script_path: normalizePosix(qaPath),
    qa_script_sha256: fs.existsSync(qaPath) ? sha256File(qaPath).sha256 : null,
    check_script_path: normalizePosix(checkPath),
    check_script_sha256: fs.existsSync(checkPath) ? sha256File(checkPath).sha256 : null,
  });
}

function hashRawEvidence(rawPaths) {
  const list = Array.isArray(rawPaths) ? rawPaths : [];
  return Object.freeze(list.map((p) => {
    const norm = normalizePosix(p);
    if (!fs.existsSync(p)) {
      return Object.freeze({ path: norm, exists: false, bytes: 0, sha256: null });
    }
    const stat = sha256File(p);
    return Object.freeze({ path: norm, exists: true, bytes: stat.bytes, sha256: stat.sha256 });
  }));
}

function enforceContract(mode, result, hashedEvidence) {
  const violations = [];
  if (!result || typeof result !== 'object') {
    violations.push('CHECK_RETURNED_NON_OBJECT');
    return Object.freeze(violations);
  }
  if (result.synthetic === true || result.mock === true) {
    violations.push('SYNTHETIC_PROOF_FORBIDDEN');
  }
  if (!Array.isArray(result.cases) || result.cases.length === 0) {
    violations.push('EMPTY_EXECUTION_CASES');
  }
  if (hashedEvidence.length === 0) {
    violations.push('MISSING_RAW_EVIDENCE');
  }
  for (const ev of hashedEvidence) {
    if (!ev.exists) violations.push(`MISSING_RAW_EVIDENCE_FILE:${ev.path}`);
  }
  if (result.status === 'PASS' && Array.isArray(result.cases)) {
    for (const c of result.cases) {
      if (c.passed !== true) violations.push(`PASS_WITH_FAILED_CASE:${c.name}`);
    }
  }
  if (mode === 'failure' && Array.isArray(result.cases)) {
    for (const c of result.cases) {
      if (c.isolated_copy_used !== true) violations.push(`FAILURE_CASE_UNISOLATED:${c.name}`);
      if (c.cleaned_up !== true) violations.push(`FAILURE_CASE_UNCLEANED:${c.name}`);
      if (!Array.isArray(c.expected_reasons) || c.expected_reasons.length === 0) {
        violations.push(`FAILURE_CASE_MISSING_EXPECTED_REASONS:${c.name}`);
      } else {
        const observedSet = new Set(Array.isArray(c.observed_reasons) ? c.observed_reasons : []);
        for (const reqReason of c.expected_reasons) {
          if (!observedSet.has(reqReason)) {
            violations.push(`FAILURE_CASE_MISSING_REASON:${c.name}:${reqReason}`);
          }
        }
      }
      if (c.unexpected_error) violations.push(`FAILURE_CASE_UNEXPECTED_ERROR:${c.name}`);
    }
  }
  return Object.freeze(violations);
}

function determineExitCode(declaredStatus, violations) {
  if (declaredStatus === 'INCOMPLETE') return 2;
  if (declaredStatus === 'PASS' && violations.length === 0) return 0;
  return 1;
}

export async function runQa(cliInput) {
  const { id, mode, explicitRun } = cliInput;
  if (!id || !VALID_ID_RE.test(id) || !VALID_MODES.has(mode)) {
    throw new Error('USAGE: node qa.mjs <ID> happy|failure [--run <DH_RUN_ID>]');
  }

  const runId = resolveRunId(explicitRun);
  const runPaths = getRunPaths(runId);
  const checkPath = `${ROOTS.H}/checks/${id}.mjs`;
  const fixtureDir = `${ROOTS.H}/fixtures/${id}`;
  const outDir = `${runPaths.Q}/${id}`;
  const outPath = `${outDir}/${mode}.json`;

  if (!fs.existsSync(checkPath)) {
    throw new Error(`MISSING_CHECK_MODULE:${checkPath}`);
  }
  if (!fs.existsSync(fixtureDir) || !fs.statSync(fixtureDir).isDirectory()) {
    throw new Error(`MISSING_FIXTURE_DIR:${fixtureDir}`);
  }

  const mod = await import(pathToFileURL(checkPath).href);
  if (typeof mod.runCheck !== 'function') {
    throw new Error(`CHECK_MISSING_RUN_CHECK_EXPORT:${checkPath}`);
  }

  const ctx = Object.freeze({
    id,
    mode,
    runId,
    paths: Object.freeze({ ...ROOTS, Q: runPaths.Q }),
    runPaths,
    fixtureDir: normalizePosix(fixtureDir),
    outDir: normalizePosix(outDir),
    argv: Object.freeze([...process.argv]),
  });

  const startedAtUtc = new Date().toISOString();
  const checkResult = await mod.runCheck(ctx);
  const finishedAtUtc = new Date().toISOString();

  const hashedEvidence = hashRawEvidence(checkResult?.raw_evidence);
  const violations = enforceContract(mode, checkResult, hashedEvidence);
  const exitCode = determineExitCode(checkResult?.status, violations);
  const finalStatus = exitCode === 0 ? 'PASS' : exitCode === 2 ? 'INCOMPLETE' : 'FAIL';

  const record = Object.freeze({
    schema: 'harness-v5-qa-result-v1',
    id,
    mode,
    run_id: runId,
    status: finalStatus,
    exit_code: exitCode,
    started_at_utc: startedAtUtc,
    timestamp_utc: finishedAtUtc,
    command: Object.freeze({ argv: process.argv, cwd: normalizePosix(process.cwd()) }),
    executed_commands: Array.isArray(checkResult?.executed_commands) ? checkResult.executed_commands : [],
    build_info: collectBuildInfo(checkPath),
    input: Object.freeze({ fixture_dir: normalizePosix(fixtureDir), ...(checkResult?.input ?? {}) }),
    expected: checkResult?.expected ?? null,
    observed: checkResult?.observed ?? null,
    cases: Array.isArray(checkResult?.cases) ? checkResult.cases : [],
    contract_violations: violations,
    raw_evidence: hashedEvidence,
    cleanup: Array.isArray(checkResult?.cleanup) ? checkResult.cleanup : [],
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  writeJsonAtomic(outPath, record);
  return Object.freeze({ outPath: normalizePosix(outPath), record });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const cliInput = parseCliArgs(process.argv);
    const { outPath, record } = await runQa(cliInput);
    console.log(JSON.stringify({
      id: record.id,
      mode: record.mode,
      run_id: record.run_id,
      status: record.status,
      exit_code: record.exit_code,
      out_path: outPath,
      cases_count: record.cases.length,
      contract_violations: record.contract_violations,
    }, null, 2));
    process.exit(record.exit_code);
  } catch (err) { // no-excuse-ok: catch
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`QA_RUNNER_ERROR: ${msg}`);
    process.exit(1);
  }
}
