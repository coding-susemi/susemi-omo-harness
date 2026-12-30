import fs from 'node:fs';
import path from 'node:path';
import { getBoundedNote, getStorePaths, recordEpisode, replayStore, runIsolatedProposerDraft } from '../episodes.mjs';
import { makeTempStore, runFailureCase, runParentDirtyScenario } from '../lib/check5-scenarios.mjs';
import { createSyntheticPng, withStoreLock } from '../lib/episodes-lock.mjs';
import { HarnessError, readJsonFile } from '../lib/io.mjs';
import { normalizePosix } from '../lib/paths.mjs';

function runHappy(ctx, fixture) {
  const liveSp = getStorePaths(ctx.paths.E);
  const liveActive = readJsonFile(liveSp.activePointer).data;
  const liveIsolation = runIsolatedProposerDraft({
    storeRoot: ctx.paths.E,
    canaryFile: `${ctx.paths.H}/qa.mjs`,
    draftFilename: 'qa5-happy-probe.tmp',
    draftBody: '# live E isolation probe (cleaned after verify)',
  });
  fs.rmSync(path.join(liveSp.draftsDir, 'qa5-happy-probe.tmp'), { force: true });

  const iso = makeTempStore('happy');
  const cleanup = [];
  let summary;
  try {
    for (let i = 1; i <= fixture.same_cause_dedupe_images; i += 1) {
      recordEpisode({
        storeRoot: iso.storeRoot,
        pngBuffer: createSyntheticPng({ r: i * 5, g: 30, b: 190 }),
        pngMetadata: { authorized: true, deidentified: true, origin: 'qa5-dedupe' },
        episode: {
          event_id: `ep-same-${i}`,
          build: { app: 'ev-exhaust-android', revision_sha: `rel-${i}`, apk_or_build_id: `apk-${i}` },
          verdict: { oracle: 'PASS', human: 'FAIL', expected: 'BLOCK', adjudicated: true },
          cluster_key: { cause_cluster: 'hb7-annulus-gap', component_lineage: 'dial-ring' },
          critique_note: `same cause across release ${i}`,
        },
      });
    }
    const dedupeState = replayStore(iso.storeRoot).state;
    for (let k = 1; k <= 6; k += 1) {
      recordEpisode({
        storeRoot: iso.storeRoot,
        pngBuffer: createSyntheticPng({ r: 10, g: 60 + k * 20, b: 10 }),
        pngMetadata: { authorized: true, deidentified: true, origin: 'qa5-note' },
        episode: {
          event_id: `ep-note-${k}`,
          build: { app: 'delivery-copilot-android', revision_sha: `rn-${k}`, apk_or_build_id: `an-${k}` },
          verdict: { oracle: 'PASS', human: 'FAIL', expected: 'BLOCK', adjudicated: true },
          cluster_key: { cause_cluster: `cause-${k}`, component_lineage: `sheet-${k}` },
          critique_note: `concise owner defect note number ${k} for bounded view check`,
        },
      });
    }
    const note = getBoundedNote(iso.storeRoot);
    let lockRejected = false;
    withStoreLock(iso.storeRoot, () => {
      try {
        withStoreLock(iso.storeRoot, () => {});
      } catch (err) {
        if (err instanceof HarnessError && err.code === 'STORE_LOCK_BUSY') lockRejected = true;
        else throw err;
      }
    });
    const dirtyRes = runParentDirtyScenario(iso.tmpRoot);
    const passed = (
      liveActive.release_id === 'M1' &&
      liveActive.batch_evolution === false &&
      liveIsolation.isolated === true &&
      dedupeState.eligible.negative_count === 1 &&
      note.payload.items.length === fixture.bounded_note_limits.max_items &&
      note.utf8_bytes <= fixture.bounded_note_limits.max_bytes &&
      lockRejected === true &&
      dirtyRes.ok === true
    );
    summary = Object.freeze({
      passed,
      live_active_release: liveActive.release_id,
      live_isolation: liveIsolation,
      same_cause_30_images_eligible_n: dedupeState.eligible.negative_count,
      bounded_note_items: note.payload.items.length,
      bounded_note_bytes: note.utf8_bytes,
      single_writer_lock_rejected_concurrent: lockRejected,
      parent_dirty_and_precommit_fail_ok: dirtyRes.ok,
    });
  } finally {
    fs.rmSync(iso.tmpRoot, { recursive: true, force: true });
    cleanup.push(`removed ${normalizePosix(iso.tmpRoot)} (exists=${fs.existsSync(iso.tmpRoot)})`);
  }

  return Object.freeze({
    status: summary.passed ? 'PASS' : 'FAIL',
    input: Object.freeze({ fixture_path: `${ctx.fixtureDir}/scenarios.json`, live_store: liveSp.root }),
    executed_commands: Object.freeze([{ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: summary.passed ? 0 : 1 }]),
    expected: Object.freeze({
      live_active_release: 'M1',
      live_os_isolation: true,
      same_cause_30_images_n: 1,
      bounded_note_max_items: fixture.bounded_note_limits.max_items,
      bounded_note_max_bytes: fixture.bounded_note_limits.max_bytes,
      parent_dirty_ok: true,
    }),
    observed: summary,
    cases: Object.freeze([Object.freeze({ name: 'replay_dedupe_bounded_note_os_isolation_parent_dirty', passed: summary.passed, expected_reasons: [], observed_reasons: [] })]),
    raw_evidence: Object.freeze([liveSp.activePointer, liveSp.replayState, liveSp.boundedNote, liveSp.frozenRegression, liveSp.negativeHoldout, `${ctx.fixtureDir}/scenarios.json`]),
    cleanup: Object.freeze(cleanup),
  });
}

function runFailure(ctx, fixture) {
  const cases = [];
  const cleanup = [];
  const observed = {};
  for (const spec of fixture.failure_cases) {
    const out = runFailureCase(spec);
    cases.push(out.caseRecord);
    cleanup.push(out.cleanupReceipt);
    observed[spec.name] = out.detail;
  }
  const allPassed = cases.every((c) => c.passed);
  const liveSp = getStorePaths(ctx.paths.E);
  return Object.freeze({
    status: allPassed ? 'PASS' : 'FAIL',
    input: Object.freeze({ fixture_path: `${ctx.fixtureDir}/scenarios.json`, cases: fixture.failure_cases.map((c) => c.name) }),
    executed_commands: Object.freeze([{ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: allPassed ? 0 : 1 }]),
    expected: Object.freeze({ cases: fixture.failure_cases.map((c) => Object.freeze({ name: c.name, expected_reasons: c.expected_reasons })) }),
    observed: Object.freeze(observed),
    cases: Object.freeze(cases),
    raw_evidence: Object.freeze([`${ctx.fixtureDir}/scenarios.json`, liveSp.activePointer, liveSp.replayState]),
    cleanup: Object.freeze(cleanup),
  });
}

export function runCheck(ctx) {
  const fixture = readJsonFile(`${ctx.fixtureDir}/scenarios.json`).data;
  if (ctx.mode === 'happy') return runHappy(ctx, fixture);
  if (ctx.mode === 'failure') return runFailure(ctx, fixture);
  throw new HarnessError('UNSUPPORTED_MODE', `Unsupported mode: ${ctx.mode}`);
}
