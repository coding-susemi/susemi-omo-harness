export function formatClusterKey(ck) {
  if (typeof ck === 'string') return ck;
  return `${ck.cause_cluster}::${ck.component_lineage}`;
}

class UnionFind {
  constructor() {
    this.parent = new Map();
  }
  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let cur = x;
    while (this.parent.get(cur) !== cur) cur = this.parent.get(cur);
    let node = x;
    while (this.parent.get(node) !== cur) {
      const next = this.parent.get(node);
      this.parent.set(node, cur);
      node = next;
    }
    return cur;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  }
}

function buildClusterMergeMap(events) {
  const direct = new Map();
  for (const ev of events) {
    if (ev.event_type !== 'cluster_merge') continue;
    const target = formatClusterKey(ev.target_cluster);
    for (const src of ev.source_clusters ?? []) {
      const srcKey = formatClusterKey(src);
      if (srcKey !== target) direct.set(srcKey, target);
    }
  }
  const resolve = (key) => {
    const seen = new Set();
    let cur = key;
    while (direct.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = direct.get(cur);
    }
    return cur;
  };
  const resolved = {};
  for (const src of direct.keys()) resolved[src] = resolve(src);
  return Object.freeze({ resolve, map: Object.freeze(resolved) });
}

export function buildIsolationGraph(events) {
  const episodes = [];
  const episodesById = new Map();
  const retractedIds = new Set();
  const burnedCohorts = new Set();
  const merge = buildClusterMergeMap(events);
  const uf = new UnionFind();

  for (const ev of events) {
    if (ev.event_type === 'episode') {
      episodes.push(ev);
      episodesById.set(ev.event_id, ev);
      uf.find(`ep:${ev.event_id}`);
    } else if (ev.event_type === 'retraction' && ev.target_event_id) {
      retractedIds.add(ev.target_event_id);
    } else if (ev.event_type === 'disclosure' && ev.cohort_id) {
      burnedCohorts.add(ev.cohort_id);
    }
  }

  for (const ep of episodes) {
    const epNode = `ep:${ep.event_id}`;
    const canon = merge.resolve(formatClusterKey(ep.cluster_key));
    uf.union(epNode, `cl:${canon}`);
    if (ep.image_sha256) uf.union(epNode, `sha:${ep.image_sha256}`);
    if (ep.parent_event_id) uf.union(epNode, `ep:${ep.parent_event_id}`);
    if (ep.derivation?.original_event_id) uf.union(epNode, `ep:${ep.derivation.original_event_id}`);
    if (ep.derivation?.original_image_sha256) uf.union(epNode, `sha:${ep.derivation.original_image_sha256}`);
    if (ep.cohort_id) uf.union(epNode, `cohort:${ep.cohort_id}`);
  }

  const exposedRoots = new Set();
  const conflictedRoots = new Set();
  const burnedRoots = new Set();

  for (const ep of episodes) {
    const root = uf.find(`ep:${ep.event_id}`);
    const exp = ep.exposure ?? {};
    if (exp.proposer || exp.search || exp.report) exposedRoots.add(root);
    if (ep.cohort_id && burnedCohorts.has(ep.cohort_id)) burnedRoots.add(root);
  }
  for (const ev of events) {
    if (ev.event_type === 'conflict') {
      if (ev.target_event_id) conflictedRoots.add(uf.find(`ep:${ev.target_event_id}`));
      if (ev.cluster_key) conflictedRoots.add(uf.find(`cl:${merge.resolve(formatClusterKey(ev.cluster_key))}`));
    } else if (ev.event_type === 'disclosure') {
      if (ev.cohort_id) {
        const r = uf.find(`cohort:${ev.cohort_id}`);
        exposedRoots.add(r);
        burnedRoots.add(r);
      }
      for (const id of ev.event_ids ?? []) exposedRoots.add(uf.find(`ep:${id}`));
      for (const ck of ev.cluster_keys ?? []) exposedRoots.add(uf.find(`cl:${merge.resolve(formatClusterKey(ck))}`));
    }
  }

  return Object.freeze({ episodes, episodesById, retractedIds, burnedCohorts, merge, uf, exposedRoots, conflictedRoots, burnedRoots });
}
