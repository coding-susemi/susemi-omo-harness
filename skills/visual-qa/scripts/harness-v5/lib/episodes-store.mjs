import fs from 'node:fs';
import path from 'node:path';
import { appendJsonlLine, readJsonlRecords, storeVerifiedPng, withStoreLock } from './episodes-lock.mjs';
import { formatClusterKey, replayEpisodeLog } from './episodes-replay.mjs';
import { DEFAULT_APPCONTAINER_PROFILE, runSandboxedProposerProbe } from './episodes-sandbox.mjs';
import { HarnessError, sha256File, writeJsonAtomic } from './io.mjs';
import { ROOTS, assertAllowedPath, normalizePosix } from './paths.mjs';

const VALID_MODES = Object.freeze(new Set(['M1', 'M2']));
const ALLOWED_LIFECYCLE = Object.freeze(new Set(['retraction', 'cluster_merge', 'conflict', 'disclosure', 'release_record']));

export function getStorePaths(storeRoot = ROOTS.E) {
  assertAllowedPath(storeRoot);
  const root = normalizePosix(storeRoot);
  return Object.freeze({
    root,
    episodesLog: `${root}/critique_episodes.jsonl`,
    pngManifest: `${root}/png-manifest.jsonl`,
    pngDir: `${root}/png`,
    draftsDir: `${root}/drafts`,
    protectedDir: `${root}/protected`,
    frozenRegression: `${root}/protected/frozen-regression.json`,
    negativeHoldout: `${root}/protected/negative-holdout.json`,
    cacheDir: `${root}/cache`,
    replayState: `${root}/cache/replay-state.json`,
    proposerInputsDir: `${root}/cache/proposer-inputs`,
    boundedNote: `${root}/cache/proposer-inputs/bounded-note.json`,
    releasesDir: `${root}/releases`,
    activePointer: `${root}/active.json`,
  });
}

function writeReplayOutputs(sp, state) {
  const now = new Date().toISOString();
  const logSha = sha256File(sp.episodesLog).sha256;
  writeJsonAtomic(sp.replayState, { ...state, log_sha256: logSha, replayed_at_utc: now });
  writeJsonAtomic(sp.boundedNote, state.bounded_note.payload);
  writeJsonAtomic(sp.frozenRegression, { schema: 'harness-v5-frozen-regression-v1', replayed_at_utc: now, count: state.frozen_regression.length, entries: state.frozen_regression });
  writeJsonAtomic(sp.negativeHoldout, { schema: 'harness-v5-negative-holdout-v1', replayed_at_utc: now, count: state.negative_holdout.length, entries: state.negative_holdout });
  writeJsonAtomic(sp.activePointer, { schema: 'harness-v5-active-pointer-v1', ...state.active_pointer, log_sha256: logSha, updated_at_utc: now });
}

function assertUniqueEventId(events, eventId) {
  if (typeof eventId !== 'string' || !eventId.trim()) throw new HarnessError('INVALID_EVENT_ID', 'event_id must be a non-empty string');
  if (events.some((ev) => ev.event_id === eventId)) throw new HarnessError('DUPLICATE_EVENT_ID', `Event already exists: ${eventId}`);
}

export function initEvolutionStore(storeRoot = ROOTS.E) {
  const sp = getStorePaths(storeRoot);
  return withStoreLock(sp.root, () => {
    for (const d of [sp.pngDir, sp.draftsDir, sp.protectedDir, sp.cacheDir, sp.proposerInputsDir, sp.releasesDir]) {
      fs.mkdirSync(d, { recursive: true });
    }
    if (!fs.existsSync(sp.episodesLog)) fs.writeFileSync(sp.episodesLog, '', 'utf8');
    if (!fs.existsSync(sp.pngManifest)) fs.writeFileSync(sp.pngManifest, '', 'utf8');
    const state = replayEpisodeLog(readJsonlRecords(sp.episodesLog));
    writeReplayOutputs(sp, state);
    return Object.freeze({ store_paths: sp, state });
  });
}

export function recordEpisode(params) {
  const { storeRoot = ROOTS.E, pngBuffer, pngMetadata, episode } = params;
  const sp = getStorePaths(storeRoot);
  return withStoreLock(sp.root, () => {
    const pngEntry = storeVerifiedPng({ storeRoot: sp.root, pngBuffer, metadata: pngMetadata });
    const events = readJsonlRecords(sp.episodesLog);
    assertUniqueEventId(events, episode.event_id);
    if (!episode.cluster_key?.cause_cluster || !episode.cluster_key?.component_lineage) {
      throw new HarnessError('INVALID_CLUSTER_KEY', 'cluster_key must include cause_cluster and component_lineage');
    }
    const row = Object.freeze({
      schema: 'harness-v5-episode-event-v1',
      event_type: 'episode',
      event_id: episode.event_id,
      parent_event_id: episode.parent_event_id ?? null,
      timestamp_utc: episode.timestamp_utc ?? new Date().toISOString(),
      build: Object.freeze({
        app: episode.build?.app ?? 'unknown',
        revision_sha: episode.build?.revision_sha ?? 'unknown',
        apk_or_build_id: episode.build?.apk_or_build_id ?? 'unknown',
      }),
      verdict: Object.freeze({
        oracle: episode.verdict?.oracle ?? 'PASS',
        human: episode.verdict?.human ?? 'FAIL',
        expected: episode.verdict?.expected ?? 'BLOCK',
        adjudicated: Boolean(episode.verdict?.adjudicated),
      }),
      polarity: episode.polarity ?? (episode.verdict?.expected === 'BLOCK' ? 'negative' : 'positive'),
      cluster_key: Object.freeze({ cause_cluster: episode.cluster_key.cause_cluster, component_lineage: episode.cluster_key.component_lineage }),
      image_sha256: pngEntry.image_sha256,
      derivation: Object.freeze({
        original_event_id: episode.derivation?.original_event_id ?? null,
        original_image_sha256: episode.derivation?.original_image_sha256 ?? null,
        kind: episode.derivation?.kind ?? 'original',
      }),
      exposure: Object.freeze({
        proposer: Boolean(episode.exposure?.proposer),
        search: Boolean(episode.exposure?.search),
        report: Boolean(episode.exposure?.report),
      }),
      cohort_id: episode.cohort_id ?? null,
      critique_note: String(episode.critique_note ?? ''),
    });
    appendJsonlLine(sp.episodesLog, row);
    const state = replayEpisodeLog([...events, row]);
    writeReplayOutputs(sp, state);
    return Object.freeze({ event: row, png: pngEntry, state });
  });
}

export function appendLifecycleEvent(params) {
  const { storeRoot = ROOTS.E, event } = params;
  const sp = getStorePaths(storeRoot);
  if (!ALLOWED_LIFECYCLE.has(event?.event_type)) {
    throw new HarnessError('INVALID_LIFECYCLE_EVENT_TYPE', `Unsupported lifecycle event_type: ${event?.event_type}`);
  }
  return withStoreLock(sp.root, () => {
    const events = readJsonlRecords(sp.episodesLog);
    assertUniqueEventId(events, event.event_id);
    const row = Object.freeze({ schema: 'harness-v5-episode-event-v1', timestamp_utc: event.timestamp_utc ?? new Date().toISOString(), ...event });
    appendJsonlLine(sp.episodesLog, row);
    if (event.event_type === 'release_record') writeJsonAtomic(path.join(sp.releasesDir, `${event.release_id}.json`), row);
    const state = replayEpisodeLog([...events, row]);
    writeReplayOutputs(sp, state);
    return Object.freeze({ event: row, state });
  });
}

export function admitHoldout(params) {
  const { storeRoot = ROOTS.E, mode = 'M1', targetEventId, targetBucket, eventId } = params;
  const normalizedMode = String(mode).toUpperCase();
  if (!VALID_MODES.has(normalizedMode) || normalizedMode !== 'M2') {
    throw new HarnessError('HOLDOUT_ADMIT_DISABLED_IN_M1', 'holdout_admit is disabled in M1; only explicit M2 invocation is permitted');
  }
  const sp = getStorePaths(storeRoot);
  return withStoreLock(sp.root, () => {
    const events = readJsonlRecords(sp.episodesLog);
    assertUniqueEventId(events, eventId);
    const cur = replayEpisodeLog(events);
    const ep = events.find((e) => e.event_type === 'episode' && e.event_id === targetEventId);
    if (!ep) throw new HarnessError('TARGET_EPISODE_NOT_FOUND', `Episode not found: ${targetEventId}`);
    if (cur.retracted_ids.includes(ep.event_id)) throw new HarnessError('TARGET_EPISODE_RETRACTED', `Episode retracted: ${targetEventId}`);
    if (ep.verdict?.adjudicated !== true || ep.verdict?.expected !== 'BLOCK') {
      throw new HarnessError('EPISODE_NOT_ADJUDICATED_FAILURE', `Episode is not an adjudicated failure: ${targetEventId}`);
    }
    const q = cur.quarantined_episodes.find((item) => item.event_id === ep.event_id);
    if (q?.reasons.includes('QUARANTINED_CONFLICT_COMPONENT')) {
      throw new HarnessError('QUARANTINED_CONFLICT_COMPONENT', `Episode component has conflict: ${targetEventId}`);
    }
    const isExposed = Boolean(q?.reasons.includes('QUARANTINED_EXPOSED_COMPONENT') || q?.reasons.includes('COHORT_BURNED'));
    if (targetBucket === 'negative_holdout' && isExposed) {
      throw new HarnessError('QUARANTINED_EXPOSED_COMPONENT', `Exposed/burned component cannot enter negative_holdout: ${targetEventId}`);
    }
    if (targetBucket !== 'negative_holdout' && targetBucket !== 'frozen_regression') {
      throw new HarnessError('INVALID_TARGET_BUCKET', `Invalid targetBucket: ${targetBucket}`);
    }
    const canon = cur.merged_clusters[formatClusterKey(ep.cluster_key)] ?? formatClusterKey(ep.cluster_key);
    const bucketList = targetBucket === 'negative_holdout' ? cur.negative_holdout : cur.frozen_regression;
    if (bucketList.some((x) => x.cluster_key === canon || x.image_sha256 === ep.image_sha256)) {
      throw new HarnessError('DUPLICATE_HOLDOUT_CLUSTER_OR_HASH', `Duplicate cluster/hash already admitted: ${canon}`);
    }
    const row = Object.freeze({
      schema: 'harness-v5-episode-event-v1',
      event_type: 'holdout_admit',
      event_id: eventId,
      target_event_id: targetEventId,
      target_bucket: targetBucket,
      mode: 'M2',
      timestamp_utc: new Date().toISOString(),
    });
    appendJsonlLine(sp.episodesLog, row);
    const state = replayEpisodeLog([...events, row]);
    writeReplayOutputs(sp, state);
    return Object.freeze({ event: row, state });
  });
}

export function replayStore(storeRoot = ROOTS.E) {
  const sp = getStorePaths(storeRoot);
  return withStoreLock(sp.root, () => {
    const state = replayEpisodeLog(readJsonlRecords(sp.episodesLog));
    writeReplayOutputs(sp, state);
    return Object.freeze({ store_paths: sp, state });
  });
}

export function getBoundedNote(storeRoot = ROOTS.E) {
  const sp = getStorePaths(storeRoot);
  return replayEpisodeLog(readJsonlRecords(sp.episodesLog)).bounded_note;
}

export function runIsolatedProposerDraft(params) {
  const { storeRoot = ROOTS.E, canaryFile, draftFilename = 'candidate-inactive.diff', draftBody, profileName, deleteProfileAfter } = params;
  const sp = getStorePaths(storeRoot);
  const res = runSandboxedProposerProbe({
    allowedDir: sp.proposerInputsDir,
    draftsDir: sp.draftsDir,
    allowedFile: sp.boundedNote,
    protectedFile: sp.negativeHoldout,
    canaryFile: canaryFile ?? `${ROOTS.H}/qa.mjs`,
    draftFile: path.join(sp.draftsDir, draftFilename),
    draftBody: draftBody ?? '# inactive draft generated under OS AppContainer sandbox\n',
    profileName: profileName ?? DEFAULT_APPCONTAINER_PROFILE,
    deleteProfileAfter: Boolean(deleteProfileAfter),
  });
  if (!res.isolated) {
    throw new HarnessError('PROPOSER_ISOLATION_VERIFICATION_FAILED', 'OS sandbox failed isolation checks; proposal aborted', res);
  }
  return res;
}
