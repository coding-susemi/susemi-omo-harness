import fs from 'node:fs';
import path from 'node:path';
import { ROUND_BUDGET_MS } from '../../compare.mjs';
import { createSyntheticPng } from '../../lib/episodes-lock.mjs';

const T0 = Date.parse('2026-12-23T05:00:00Z');

export function writePairPngs(dir) {
  const beforePath = path.join(dir, 'before.png');
  const afterPath = path.join(dir, 'after.png');
  fs.writeFileSync(beforePath, createSyntheticPng({ width: 16, height: 16, r: 20, g: 80, b: 160 }));
  fs.writeFileSync(afterPath, createSyntheticPng({ width: 16, height: 16, r: 40, g: 120, b: 200 }));
  return { beforePath, afterPath };
}

export function makeCleanSpec(dir) {
  const { beforePath, afterPath } = writePairPngs(dir);
  const matrix = {
    case: 'rider-home',
    state: 'default',
    viewport: '360x800dp',
    dpr: 2,
    scroll: 0,
    theme: 'dark',
    seed: 'fixture-seed-1',
  };
  return {
    before: {
      id: 'BEFORE',
      source_kind: 'shipping_baseline',
      revision: 'ship-commit-aa9653d8',
      path: beforePath,
      matrix: { ...matrix },
    },
    after: {
      id: 'AFTER',
      revision: 'cand-commit-9f12c001',
      path: afterPath,
      matrix: { ...matrix },
    },
    // XY: First=BEFORE, Second=AFTER; YX: First=AFTER, Second=BEFORE -> (Second, First) => AFTER 2x
    xyVote: {
      choice: 'Second',
      session: 'sess-xy-1',
      family: 'alpha',
      direct_image_inspection: true,
      revealed_before_lock: false,
      proxies: {
        first_glance: 'Primary map and active CTA',
        next_action: 'Accept delivery',
        distractor: 'None',
        claims_300ms_measurement: false,
      },
    },
    yxVote: {
      choice: 'First',
      session: 'sess-yx-1',
      family: 'beta',
      direct_image_inspection: true,
      revealed_before_lock: false,
      proxies: {
        first_glance: 'Primary map and active CTA',
        next_action: 'Accept delivery',
        distractor: 'None',
        claims_300ms_measurement: false,
      },
    },
    lockedAtMs: T0 + 10_000,
    revealedAtMs: T0 + 11_000,
    hb3: {
      baseline_kind: 'shipping_baseline',
      canvas_total_px: 1000,
      before_intervals: [[0, 300], [200, 600]], // merged -> [0, 600) = 600px
      after_intervals: [[0, 510]], // 510px -> exact 15% drop, 51% visible
      obstructed: false,
    },
    rubric: {
      passed: true,
      hard: 0,
      major: 0,
      hard_defects: [],
      preservation_intact: true,
      coverage_complete: true,
    },
    step5: {
      revision: 'cand-commit-9f12c001',
      pixel: { revision: 'cand-commit-9f12c001', family: 'alpha', approved: true },
      code: { revision: 'cand-commit-9f12c001', family: 'beta', approved: true },
    },
    roundBudget: {
      surface_risk: 'product',
      round_budget_ms: ROUND_BUDGET_MS,
      events: [
        { kind: 'initial_dispatch', session: 'round-1-sess', started_ms: T0, finished_ms: T0 + 300_000 },
        { kind: 'evidence_recapture', round_started_ms: T0, finished_ms: T0 + 600_000, clock_reset: false },
      ],
    },
  };
}

export const FAULT_MUTATORS = Object.freeze({
  hb3_600_to_509_drop_gt_15: (s) => {
    s.hb3.after_intervals = [[0, 509]];
  },
  hb3_visible_below_40pct: (s) => {
    s.hb3.before_intervals = [[0, 420]];
    s.hb3.after_intervals = [[0, 399]];
  },
  hb3_obstruction: (s) => {
    s.hb3.after_intervals = [[0, 550]];
    s.hb3.obstructed = true;
  },
  hb3_zero_denominator_unverified: (s) => {
    s.hb3.before_intervals = [];
    s.hb3.after_intervals = [[0, 500]];
  },
  swap_first_first_order_hold: (s) => {
    s.xyVote.choice = 'First';
    s.yxVote.choice = 'First';
  },
  swap_second_second_order_hold: (s) => {
    s.xyVote.choice = 'Second';
    s.yxVote.choice = 'Second';
  },
  swap_before_2x_blocks_regression: (s) => {
    s.xyVote.choice = 'First';
    s.yxVote.choice = 'Second';
  },
  swap_after_2x_alone_no_auto_pass: (s) => {
    s.rubric = null;
  },
  mockup_baseline_substitution: (s) => {
    s.before.source_kind = 'approved_mockup';
    s.hb3.baseline_kind = 'approved_mockup';
  },
  unmatched_added_state: (s) => {
    s.after.matrix.state = 'ime-open';
  },
  blind_leak_before_lock: (s) => {
    s.xyVote.revealed_before_lock = true;
  },
  premature_reveal_before_lock: (s) => {
    s.revealedAtMs = s.lockedAtMs - 1;
  },
  recapture_clock_reset_rejected: (s) => {
    s.roundBudget.events[1].clock_reset = true;
  },
  revision_session_reused: (s) => {
    s.roundBudget.events.push({
      kind: 'revision_review',
      session: 'round-1-sess',
      started_ms: T0 + 700_000,
      finished_ms: T0 + 900_000,
    });
  },
  round_budget_exhausted_no_pass: (s) => {
    s.roundBudget.surface_risk = 'low-risk';
    s.roundBudget.events.push(
      { kind: 'revision_review', session: 'round-2-sess', started_ms: T0 + 700_000, finished_ms: T0 + 900_000 },
      { kind: 'revision_review', session: 'round-3-sess', started_ms: T0 + 1_000_000, finished_ms: T0 + 1_200_000 },
    );
  },
  round_time_exhausted_no_pass: (s) => {
    s.roundBudget.events[1].finished_ms = T0 + ROUND_BUDGET_MS + 1;
  },
  step5_single_oracle_only_rejected: (s) => {
    s.step5.code.approved = false;
  },
  proxy_300ms_claim_rejected: (s) => {
    s.xyVote.proxies.claims_300ms_measurement = true;
  },
  hb_fail_and_hold_co_preserved: (s) => {
    s.xyVote.choice = 'First';
    s.yxVote.choice = 'First';
    s.rubric.passed = false;
    s.rubric.hard = 1;
    s.rubric.hard_defects = ['HB1'];
  },
  hb_fail_and_exhaustion_co_preserved: (s) => {
    s.hb3.after_intervals = [[0, 509]];
    s.roundBudget.events[1].finished_ms = T0 + ROUND_BUDGET_MS + 1;
  },
});
