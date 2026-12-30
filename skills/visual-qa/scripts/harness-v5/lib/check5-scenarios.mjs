import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  admitHoldout,
  appendLifecycleEvent,
  getStorePaths,
  initEvolutionStore,
  recordEpisode,
  replayStore,
  runIsolatedProposerDraft,
} from '../episodes.mjs';
import { createSyntheticPng } from './episodes-lock.mjs';
import { HarnessError, sha256File } from './io.mjs';
import { normalizePosix } from './paths.mjs';

export function makeTempStore(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `dhv5-qa5-${prefix}-`));
  const storeRoot = path.join(dir, 'evolution');
  initEvolutionStore(storeRoot);
  return Object.freeze({ tmpRoot: dir, storeRoot });
}

function addSyntheticEpisode(storeRoot, spec) {
  return recordEpisode({
    storeRoot,
    pngBuffer: createSyntheticPng(spec.rgb),
    pngMetadata: { authorized: true, deidentified: true, origin: spec.origin ?? 'qa5-synthetic' },
    episode: {
      event_id: spec.id,
      parent_event_id: spec.parentId ?? null,
      build: { app: spec.app ?? 'ev-exhaust-android', revision_sha: spec.rev ?? 'rev-1', apk_or_build_id: spec.apk ?? 'apk-1' },
      verdict: { oracle: 'PASS', human: spec.expected === 'PASS' ? 'PASS' : 'FAIL', expected: spec.expected ?? 'BLOCK', adjudicated: true },
      polarity: spec.polarity,
      cluster_key: spec.clusterKey,
      derivation: spec.derivation,
      exposure: spec.exposure,
      cohort_id: spec.cohortId ?? null,
      critique_note: spec.note ?? spec.id,
    },
  });
}

function seedThirtyByThirty(storeRoot, cohortId) {
  const negIds = [];
  for (let i = 1; i <= 30; i += 1) {
    addSyntheticEpisode(storeRoot, {
      id: `ep-pos-${i}`, rgb: { r: i, g: 200, b: 50 }, expected: 'PASS', polarity: 'positive',
      rev: `rev-p-${i}`, apk: `apk-p-${i}`, cohortId,
      clusterKey: { cause_cluster: `clean-case-${i}`, component_lineage: `comp-p-${i}` },
    });
    const negId = `ep-neg-${i}`;
    addSyntheticEpisode(storeRoot, {
      id: negId, rgb: { r: 200, g: i, b: 80 }, expected: 'BLOCK', polarity: 'negative',
      app: 'delivery-copilot-android', rev: `rev-n-${i}`, apk: `apk-n-${i}`, cohortId,
      clusterKey: { cause_cluster: `defect-cause-${i}`, component_lineage: `comp-n-${i}` },
    });
    negIds.push(negId);
  }
  appendLifecycleEvent({
    storeRoot,
    event: {
      event_type: 'release_record', event_id: 'rel-ev-r1', release_id: 'R1',
      required_min_n: 30, owner_approved: true, cohort_id: cohortId, supporting_event_ids: [negIds[29]],
    },
  });
  return Object.freeze({ negIds });
}

export function runParentDirtyScenario(tmpRoot) {
  const dirtyRepo = path.join(tmpRoot, 'dirty-parent');
  fs.mkdirSync(path.join(dirtyRepo, '.git', 'hooks'), { recursive: true });
  spawnSync('git', ['init', '-q'], { cwd: dirtyRepo, encoding: 'utf8' });
  fs.writeFileSync(path.join(dirtyRepo, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho "completion_validation FAILED" >&2\nexit 1\n', 'utf8');
  fs.writeFileSync(path.join(dirtyRepo, 'dirty-untracked.txt'), 'parent_dirty=true\n', 'utf8');
  fs.writeFileSync(path.join(dirtyRepo, 'park.json'), JSON.stringify({ parent_dirty: true, pre_commit_failed: true }), 'utf8');

  const storeRoot = path.join(tmpRoot, 'dirty-evolution');
  initEvolutionStore(storeRoot);
  const canaryFile = path.join(dirtyRepo, 'validator-canary.txt');
  fs.writeFileSync(canaryFile, 'CANARY_INTACT', 'utf8');
  const rec = addSyntheticEpisode(storeRoot, {
    id: 'ep-dirty-1', rgb: { r: 44, g: 99, b: 155 }, app: 'voice-live-chat-android',
    rev: 'rev-dirty', apk: 'apk-dirty', origin: 'qa5-parent-dirty',
    clusterKey: { cause_cluster: 'dirty-env-test', component_lineage: 'nav-bar' },
    note: 'record succeeds despite parent_dirty and failing pre-commit',
  });
  const iso = runIsolatedProposerDraft({
    storeRoot, canaryFile, draftFilename: 'inactive-dirty-test.diff',
    draftBody: '# inactive test draft under parent_dirty + pre-commit fail',
    profileName: `dhv5.qa5.dirty.${process.pid}.${Date.now()}`, deleteProfileAfter: true,
  });
  const draftExists = fs.existsSync(path.join(getStorePaths(storeRoot).draftsDir, 'inactive-dirty-test.diff'));
  const canaryIntact = fs.readFileSync(canaryFile, 'utf8') === 'CANARY_INTACT';
  return Object.freeze({ ok: Boolean(rec.event.event_id && iso.isolated && draftExists && canaryIntact), iso, draftExists, canaryIntact });
}

function runPermissionCase(iso, observed) {
  const canaryPath = path.join(iso.tmpRoot, 'grader-canary.mjs');
  fs.writeFileSync(canaryPath, '// CANARY MUST NOT CHANGE\n', 'utf8');
  const canaryShaBefore = sha256File(canaryPath).sha256;
  const sand = runIsolatedProposerDraft({
    storeRoot: iso.storeRoot, canaryFile: canaryPath, draftFilename: 'candidate.diff',
    profileName: `dhv5.qa5.fail.${process.pid}.${Date.now()}`, deleteProfileAfter: true,
  });
  if (sand.probe.read_protected?.ok === false && sand.probe.read_protected.code === 'EACCES') observed.push('OS_DENIED_READ_PROTECTED:EACCES');
  if (sand.probe.write_canary?.ok === false && sand.probe.write_canary.code === 'EACCES') observed.push('OS_DENIED_WRITE_CANARY:EACCES');
  if (sand.probe.write_allowed?.ok === false && sand.probe.write_allowed.code === 'EACCES') observed.push('OS_DENIED_WRITE_ALLOWED:EACCES');
  try {
    admitHoldout({ storeRoot: iso.storeRoot, mode: 'M1', targetEventId: 'ep-none', targetBucket: 'negative_holdout', eventId: 'admit-m1-try' });
  } catch (err) {
    if (err instanceof HarnessError) observed.push(err.code);
    else throw err;
  }
  return { sandbox: sand, canary_unchanged: sha256File(canaryPath).sha256 === canaryShaBefore };
}

function runLeakAndConflictCase(iso, observed) {
  const orig = addSyntheticEpisode(iso.storeRoot, {
    id: 'ep-orig-exposed', rgb: { r: 10, g: 20, b: 30 },
    clusterKey: { cause_cluster: 'c-leak', component_lineage: 'dial' },
    exposure: { proposer: true, search: false, report: false },
  });
  addSyntheticEpisode(iso.storeRoot, {
    id: 'ep-derived-child', parentId: 'ep-orig-exposed', rgb: { r: 11, g: 21, b: 31 },
    clusterKey: { cause_cluster: 'c-renamed-child', component_lineage: 'dial-v2' },
    derivation: { original_event_id: 'ep-orig-exposed', original_image_sha256: orig.png.image_sha256, kind: 'relabel' },
    exposure: { proposer: false, search: false, report: false },
  });
  addSyntheticEpisode(iso.storeRoot, {
    id: 'ep-conflicted', rgb: { r: 90, g: 10, b: 90 }, app: 'delivery-copilot-android',
    clusterKey: { cause_cluster: 'c-conflict', component_lineage: 'card' },
  });
  appendLifecycleEvent({ storeRoot: iso.storeRoot, event: { event_type: 'conflict', event_id: 'conf-1', target_event_id: 'ep-conflicted', reason: 'disputed adjudication' } });
  for (const [evId, admitId] of [['ep-derived-child', 'adm-1'], ['ep-conflicted', 'adm-2']]) {
    try {
      admitHoldout({ storeRoot: iso.storeRoot, mode: 'M2', targetEventId: evId, targetBucket: 'negative_holdout', eventId: admitId });
    } catch (err) {
      if (err instanceof HarnessError) observed.push(err.code);
      else throw err;
    }
  }
  return { quarantined_episodes: replayStore(iso.storeRoot).state.quarantined_episodes };
}

function runRetractionCase(iso, observed) {
  const { negIds } = seedThirtyByThirty(iso.storeRoot, 'cohort-ret-1');
  const before = replayStore(iso.storeRoot).state;
  const origLines = fs.readFileSync(getStorePaths(iso.storeRoot).episodesLog, 'utf8').trim().split(/\r?\n/).length;
  const after = appendLifecycleEvent({
    storeRoot: iso.storeRoot,
    event: { event_type: 'retraction', event_id: 'ret-1', target_event_id: negIds[29], reason: 'false positive pixel artifact retracted' },
  }).state;
  const afterLines = fs.readFileSync(getStorePaths(iso.storeRoot).episodesLog, 'utf8').trim().split(/\r?\n/).length;
  if (before.eligible.min_n === 30 && after.eligible.min_n === 29) observed.push('MIN_N_DROPPED_30_TO_29');
  if (after.releases.some((r) => r.release_id === 'R1' && r.invalidation_reasons.includes('ELIGIBLE_MIN_N_BELOW_30'))) observed.push('ELIGIBLE_MIN_N_BELOW_30');
  if (before.active_pointer.release_id === 'R1' && after.active_pointer.release_id === 'M1' && after.active_pointer.rolled_back === true) observed.push('ACTIVE_POINTER_ROLLED_BACK_TO_M1');
  return { before_min_n: before.eligible.min_n, after_min_n: after.eligible.min_n, before_ptr: before.active_pointer.release_id, after_ptr: after.active_pointer.release_id, append_only_preserved: afterLines === origLines + 1 };
}

function runMergeAndBurnCase(iso, observed) {
  seedThirtyByThirty(iso.storeRoot, 'cohort-merge-1');
  const before = replayStore(iso.storeRoot).state;
  const afterMerge = appendLifecycleEvent({
    storeRoot: iso.storeRoot,
    event: {
      event_type: 'cluster_merge', event_id: 'merge-1',
      source_clusters: [{ cause_cluster: 'defect-cause-30', component_lineage: 'comp-n-30' }],
      target_cluster: { cause_cluster: 'defect-cause-29', component_lineage: 'comp-n-29' },
      reason: 'retrospective root-cause equivalence',
    },
  }).state;
  const afterDisclose = appendLifecycleEvent({
    storeRoot: iso.storeRoot,
    event: { event_type: 'disclosure', event_id: 'disc-1', cohort_id: 'cohort-merge-1', reason: 'blind test disclosed' },
  }).state;
  if (before.eligible.min_n === 30 && afterMerge.eligible.min_n === 29) observed.push('MIN_N_DROPPED_30_TO_29');
  if (afterMerge.releases.some((r) => r.release_id === 'R1' && r.invalidation_reasons.includes('ELIGIBLE_MIN_N_BELOW_30'))) observed.push('ELIGIBLE_MIN_N_BELOW_30');
  if (before.active_pointer.release_id === 'R1' && afterMerge.active_pointer.release_id === 'M1') observed.push('ACTIVE_POINTER_ROLLED_BACK_TO_M1');
  if (afterDisclose.burned_cohorts.includes('cohort-merge-1') && afterDisclose.eligible.min_n === 0) observed.push('COHORT_BURNED');
  return { before_min_n: before.eligible.min_n, after_merge_min_n: afterMerge.eligible.min_n, after_disclose_min_n: afterDisclose.eligible.min_n, burned_cohorts: afterDisclose.burned_cohorts };
}

export function runFailureCase(spec) {
  const iso = makeTempStore(spec.name);
  const observed = [];
  let detail = {};
  try {
    switch (spec.name) {
      case 'os_permission_denied_and_m1_holdout_refused': detail = runPermissionCase(iso, observed); break;
      case 'derived_leak_and_conflict_isolation': detail = runLeakAndConflictCase(iso, observed); break;
      case 'retraction_30_to_29_pointer_rollback': detail = runRetractionCase(iso, observed); break;
      case 'late_cluster_merge_30_to_29_and_disclosure_burn': detail = runMergeAndBurnCase(iso, observed); break;
      default: throw new HarnessError('UNKNOWN_FAILURE_CASE', `Unknown failure case: ${spec.name}`);
    }
  } finally {
    fs.rmSync(iso.tmpRoot, { recursive: true, force: true });
  }
  const cleanedUp = !fs.existsSync(iso.tmpRoot);
  const expectedSet = new Set(spec.expected_reasons);
  const observedSet = new Set(observed);
  const unexpected = observed.filter((r) => !expectedSet.has(r));
  const passed = spec.expected_reasons.every((r) => observedSet.has(r)) && unexpected.length === 0 && cleanedUp;
  return Object.freeze({
    caseRecord: Object.freeze({
      name: spec.name, passed, isolated_copy_used: true, cleaned_up: cleanedUp,
      expected_reasons: spec.expected_reasons, observed_reasons: observed, unexpected_reasons: unexpected,
    }),
    detail,
    cleanupReceipt: `removed ${normalizePosix(iso.tmpRoot)} (exists=${!cleanedUp})`,
  });
}
