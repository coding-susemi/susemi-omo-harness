import { buildIsolationGraph, formatClusterKey } from './episodes-graph.mjs';

export { formatClusterKey };

const MAX_BOUNDED_NOTE_ITEMS = 5;
const MAX_BOUNDED_NOTE_BYTES = 2048;

function stageForMinN(minN) {
  if (minN < 10) return 'Shadow';
  if (minN < 20) return 'Advisory';
  if (minN < 30) return 'Canary';
  return 'Eligible';
}

function buildBoundedNote(graph, conflictedClusters, eligible) {
  const latestByCluster = new Map();
  for (const ep of graph.episodes) {
    if (graph.retractedIds.has(ep.event_id)) continue;
    const canon = graph.merge.resolve(formatClusterKey(ep.cluster_key));
    if (conflictedClusters.has(canon) || ep.verdict?.expected !== 'BLOCK') continue;
    const prev = latestByCluster.get(canon);
    if (!prev || String(ep.timestamp_utc) >= String(prev.timestamp_utc)) {
      latestByCluster.set(canon, { ep, canon });
    }
  }
  const sorted = [...latestByCluster.values()].sort((a, b) =>
    String(b.ep.timestamp_utc).localeCompare(String(a.ep.timestamp_utc)) || a.canon.localeCompare(b.canon),
  );
  const items = [];
  const header = {
    schema: 'harness-v5-m1-bounded-note-v1',
    mode: 'M1_ON_DEMAND_BOUNDED_NOTE',
    aggregates: {
      total_episodes: graph.episodes.length,
      active_episodes: graph.episodes.length - graph.retractedIds.size,
      retracted_count: graph.retractedIds.size,
      burned_cohorts_count: graph.burnedCohorts.size,
      eligible_min_n: eligible.min_n,
      stage: eligible.stage,
    },
    items: [],
  };
  for (const { ep, canon } of sorted) {
    if (items.length >= MAX_BOUNDED_NOTE_ITEMS) break;
    const candidateItem = Object.freeze({
      cluster_key: canon,
      event_id: ep.event_id,
      timestamp_utc: ep.timestamp_utc,
      app: ep.build?.app ?? 'unknown',
      note: String(ep.critique_note ?? '').slice(0, 140),
    });
    const trial = JSON.stringify({ ...header, items: [...items, candidateItem] });
    if (Buffer.byteLength(trial, 'utf8') > MAX_BOUNDED_NOTE_BYTES) break;
    items.push(candidateItem);
  }
  const payload = Object.freeze({ ...header, items: Object.freeze(items) });
  return Object.freeze({
    payload,
    utf8_bytes: Buffer.byteLength(JSON.stringify(payload), 'utf8'),
    max_items: MAX_BOUNDED_NOTE_ITEMS,
    max_bytes: MAX_BOUNDED_NOTE_BYTES,
  });
}

function projectHoldouts(events, graph) {
  const frozenRegression = [];
  const negativeHoldout = [];
  const seenFrozen = new Set();
  const seenHoldout = new Set();
  const seenHash = new Set();
  for (const ev of events) {
    if (ev.event_type !== 'holdout_admit') continue;
    const ep = graph.episodesById.get(ev.target_event_id);
    if (!ep || graph.retractedIds.has(ep.event_id)) continue;
    if (ep.verdict?.adjudicated !== true || ep.verdict?.expected !== 'BLOCK') continue;
    const canon = graph.merge.resolve(formatClusterKey(ep.cluster_key));
    const root = graph.uf.find(`ep:${ep.event_id}`);
    if (graph.conflictedRoots.has(root) || seenHash.has(ep.image_sha256)) continue;
    const exposed = graph.exposedRoots.has(root) || graph.burnedRoots.has(root);
    if (ev.target_bucket === 'negative_holdout' && !exposed && !seenHoldout.has(canon)) {
      seenHoldout.add(canon);
      seenHash.add(ep.image_sha256);
      negativeHoldout.push(Object.freeze({ event_id: ep.event_id, cluster_key: canon, image_sha256: ep.image_sha256 }));
    } else if (ev.target_bucket === 'frozen_regression' && exposed && !seenFrozen.has(canon)) {
      seenFrozen.add(canon);
      seenHash.add(ep.image_sha256);
      frozenRegression.push(Object.freeze({ event_id: ep.event_id, cluster_key: canon, image_sha256: ep.image_sha256 }));
    }
  }
  return Object.freeze({ frozenRegression: Object.freeze(frozenRegression), negativeHoldout: Object.freeze(negativeHoldout) });
}

function projectReleasesAndPointer(events, graph, minN) {
  const releases = [];
  const invalidated = [];
  let lastValid = null;
  let latestId = null;
  for (const ev of events) {
    if (ev.event_type !== 'release_record') continue;
    latestId = ev.release_id;
    const reasons = [];
    const reqMinN = ev.required_min_n ?? 30;
    if (minN < reqMinN) reasons.push(`ELIGIBLE_MIN_N_BELOW_${reqMinN}`);
    if (ev.cohort_id && graph.burnedCohorts.has(ev.cohort_id)) reasons.push(`COHORT_BURNED:${ev.cohort_id}`);
    for (const id of ev.supporting_event_ids ?? []) {
      if (graph.retractedIds.has(id)) reasons.push(`SUPPORTING_EVENT_RETRACTED:${id}`);
      if (graph.conflictedRoots.has(graph.uf.find(`ep:${id}`))) reasons.push(`SUPPORTING_EVENT_CONFLICTED:${id}`);
    }
    const valid = reasons.length === 0 && ev.owner_approved === true;
    const rec = Object.freeze({ release_id: ev.release_id, valid, owner_approved: Boolean(ev.owner_approved), invalidation_reasons: Object.freeze(reasons) });
    releases.push(rec);
    if (valid) lastValid = rec;
    else invalidated.push(rec);
  }
  const invIds = Object.freeze(invalidated.map((r) => r.release_id));
  if (lastValid) {
    const rolledBack = latestId !== lastValid.release_id;
    return Object.freeze({
      releases: Object.freeze(releases),
      activePointer: Object.freeze({ release_id: lastValid.release_id, status: rolledBack ? 'ROLLED_BACK_TO_LAST_VALID' : 'ACTIVE_APPROVED_RELEASE', batch_evolution: false, rolled_back: rolledBack, invalidated_releases: invIds }),
    });
  }
  return Object.freeze({
    releases: Object.freeze(releases),
    activePointer: Object.freeze({ release_id: 'M1', status: latestId ? 'ROLLED_BACK_TO_M1' : 'FROZEN_M1_BASELINE', batch_evolution: false, rolled_back: Boolean(latestId), invalidated_releases: invIds }),
  });
}

export function replayEpisodeLog(events) {
  const graph = buildIsolationGraph(events);
  const clusterPolarities = new Map();
  const clusterActive = new Map();
  for (const ep of graph.episodes) {
    if (graph.retractedIds.has(ep.event_id)) continue;
    const canon = graph.merge.resolve(formatClusterKey(ep.cluster_key));
    const polarity = ep.polarity ?? (ep.verdict?.expected === 'BLOCK' ? 'negative' : 'positive');
    if (!clusterPolarities.has(canon)) clusterPolarities.set(canon, new Set());
    clusterPolarities.get(canon).add(polarity);
    if (!clusterActive.has(canon)) clusterActive.set(canon, []);
    clusterActive.get(canon).push({ ep, polarity });
  }
  const conflictedClusters = new Set();
  for (const [canon, pols] of clusterPolarities.entries()) {
    const root = graph.uf.find(`cl:${canon}`);
    if (pols.size > 1 || graph.conflictedRoots.has(root)) {
      conflictedClusters.add(canon);
      graph.conflictedRoots.add(root);
    }
  }
  const quarantined = [];
  for (const ep of graph.episodes) {
    const root = graph.uf.find(`ep:${ep.event_id}`);
    const reasons = [];
    if (graph.exposedRoots.has(root)) reasons.push('QUARANTINED_EXPOSED_COMPONENT');
    if (graph.conflictedRoots.has(root)) reasons.push('QUARANTINED_CONFLICT_COMPONENT');
    if (graph.burnedRoots.has(root)) reasons.push('COHORT_BURNED');
    if (reasons.length > 0) quarantined.push(Object.freeze({ event_id: ep.event_id, reasons }));
  }
  const eligiblePos = [];
  const eligibleNeg = [];
  for (const [canon, rows] of clusterActive.entries()) {
    const root = graph.uf.find(`cl:${canon}`);
    if (graph.exposedRoots.has(root) || graph.conflictedRoots.has(root) || graph.burnedRoots.has(root)) continue;
    const adj = rows.filter((r) => r.ep.verdict?.adjudicated === true);
    if (adj.length === 0) continue;
    if (adj[0].polarity === 'positive') eligiblePos.push(canon);
    else eligibleNeg.push(canon);
  }
  eligiblePos.sort();
  eligibleNeg.sort();
  const minN = Math.min(eligiblePos.length, eligibleNeg.length);
  const eligible = Object.freeze({
    positive_count: eligiblePos.length,
    negative_count: eligibleNeg.length,
    min_n: minN,
    stage: stageForMinN(minN),
    positive_clusters: Object.freeze(eligiblePos),
    negative_clusters: Object.freeze(eligibleNeg),
  });
  const holdouts = projectHoldouts(events, graph);
  const rel = projectReleasesAndPointer(events, graph, minN);
  const boundedNote = buildBoundedNote(graph, conflictedClusters, eligible);

  return Object.freeze({
    schema: 'harness-v5-replay-state-v1',
    events_count: events.length,
    episodes_count: graph.episodes.length,
    retracted_ids: Object.freeze([...graph.retractedIds].sort()),
    merged_clusters: graph.merge.map,
    burned_cohorts: Object.freeze([...graph.burnedCohorts].sort()),
    quarantined_episodes: Object.freeze(quarantined),
    eligible,
    frozen_regression: holdouts.frozenRegression,
    negative_holdout: holdouts.negativeHoldout,
    releases: rel.releases,
    active_pointer: rel.activePointer,
    bounded_note: boundedNote,
  });
}
