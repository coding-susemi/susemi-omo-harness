#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import { assertValidPngBuffer } from './lib/episodes-lock.mjs';
import { HarnessError, readFileBytesSafe, sha256Buffer, sha256String } from './lib/io.mjs';
import { ROOTS, normalizePosix } from './lib/paths.mjs';

export const ROUND_BUDGET_MS = 20 * 60 * 1000;
export const MATRIX_KEYS = Object.freeze(['case', 'state', 'viewport', 'dpr', 'scroll', 'theme', 'seed']);
const FORBIDDEN_BLIND_KEYS = new Set([
  'filename', 'file', 'path', 'brief', 'code', 'diff', 'image_diff',
  'hotspots', 'before', 'after', 'revision', 'commit', 'apk', 'label',
]);
const NON_EMPTY = v => typeof v === 'string' && v.trim().length > 0;
const SLOT_CHOICES = new Set(['First', 'Second']);

export function mergeHalfOpenIntervals(intervals) {
  if (!Array.isArray(intervals) || intervals.length === 0) return [];
  const valid = [];
  for (const pair of intervals) {
    if (!Array.isArray(pair) || pair.length !== 2) return null;
    const [start, end] = pair;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
    if (end > start) valid.push([start, end]);
  }
  valid.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [start, end] of valid) {
    const prev = merged.at(-1);
    if (!prev || start > prev[1]) merged.push([start, end]);
    else if (end > prev[1]) prev[1] = end;
  }
  return merged;
}

export function sumHalfOpenIntervals(intervals) {
  const merged = mergeHalfOpenIntervals(intervals);
  if (merged === null) return null;
  let total = 0;
  for (const [start, end] of merged) total += (end - start);
  return { merged, total };
}

function resolveSpanPx(pxValue, intervals) {
  if (intervals !== undefined) {
    const res = sumHalfOpenIntervals(intervals);
    return res ? { px: res.total, merged: res.merged } : { px: null, merged: null };
  }
  if (Number.isFinite(pxValue)) return { px: pxValue, merged: null };
  return { px: null, merged: null };
}

// HB3 exact occupancy check in native px [start, end) without rounding before comparison.
export function evaluateHb3Occupancy(input) {
  const reasons = [];
  const holdReasons = [];
  if (!input || typeof input !== 'object') {
    return {
      status: 'UNVERIFIED', passed: false, hard_reasons: [], hold_reasons: ['HB3_BASE_UNVERIFIED'],
      reasons: ['HB3_BASE_UNVERIFIED'], relative_drop_pct: null, visible_pct: null,
    };
  }
  const {
    baseline_kind: baselineKind = 'shipping_baseline',
    canvas_total_px: canvasTotalPx,
    before_visible_px: beforePxRaw,
    after_visible_px: afterPxRaw,
    before_intervals: beforeIntervals,
    after_intervals: afterIntervals,
    obstructed = false,
  } = input;

  if (baselineKind !== 'shipping_baseline') {
    holdReasons.push('MOCKUP_BASELINE_FORBIDDEN');
  }
  const beforeSpan = resolveSpanPx(beforePxRaw, beforeIntervals);
  const afterSpan = resolveSpanPx(afterPxRaw, afterIntervals);
  const beforePx = beforeSpan.px;
  const afterPx = afterSpan.px;

  if (!Number.isFinite(beforePx) || beforePx <= 0 || !Number.isFinite(afterPx) || afterPx < 0 ||
      !Number.isFinite(canvasTotalPx) || canvasTotalPx <= 0) {
    holdReasons.push('HB3_BASE_UNVERIFIED');
  } else {
    // Exact unrounded check: 100 * (before - after) / before > 15 <=> (before - after) * 100 > 15 * before
    if ((beforePx - afterPx) * 100 > 15 * beforePx) {
      reasons.push('HB3_RELATIVE_DROP_GT_15');
    }
    // Exact unrounded check: after / canvas < 0.40 <=> after * 100 < 40 * canvas
    if (afterPx * 100 < 40 * canvasTotalPx) {
      reasons.push('HB3_VISIBLE_FLOOR_LT_40');
    }
  }
  if (obstructed === true) {
    reasons.push('HB3_OBSTRUCTION');
  }

  const relativeDropPct = Number.isFinite(beforePx) && beforePx > 0 && Number.isFinite(afterPx)
    ? ((beforePx - afterPx) * 100) / beforePx
    : null;
  const visiblePct = Number.isFinite(canvasTotalPx) && canvasTotalPx > 0 && Number.isFinite(afterPx)
    ? (afterPx * 100) / canvasTotalPx
    : null;

  const allReasons = [...reasons, ...holdReasons];
  const status = reasons.length > 0 ? 'FAIL' : holdReasons.length > 0 ? 'UNVERIFIED' : 'PASS';
  return {
    status,
    passed: allReasons.length === 0,
    before_visible_px: beforePx,
    after_visible_px: afterPx,
    canvas_total_px: canvasTotalPx,
    before_merged_intervals: beforeSpan.merged,
    after_merged_intervals: afterSpan.merged,
    relative_drop_pct: relativeDropPct,
    visible_pct: visiblePct,
    obstructed: Boolean(obstructed),
    hard_reasons: reasons,
    hold_reasons: holdReasons,
    reasons: allReasons,
  };
}

export function validateBaselinePair(before, after) {
  const reasons = [];
  if (!before || !after) return { valid: false, reasons: ['UNMATCHED_STATE_MATRIX'] };
  if (before.source_kind !== 'shipping_baseline') reasons.push('MOCKUP_BASELINE_FORBIDDEN');
  if (!NON_EMPTY(before.revision) || !NON_EMPTY(after.revision)) reasons.push('BASELINE_REVISION_MISSING');
  if (!before.matrix || !after.matrix) {
    reasons.push('UNMATCHED_STATE_MATRIX');
  } else {
    for (const key of MATRIX_KEYS) {
      if (before.matrix[key] === undefined || before.matrix[key] === null ||
          after.matrix[key] === undefined || after.matrix[key] === null ||
          !equal(before.matrix[key], after.matrix[key])) {
        reasons.push('UNMATCHED_STATE_MATRIX');
        break;
      }
    }
  }
  if (!before.path || !after.path || !fs.existsSync(before.path) || !fs.existsSync(after.path)) {
    reasons.push('UNMATCHED_STATE_MATRIX');
  }
  return { valid: reasons.length === 0, reasons: [...new Set(reasons)] };
}

function loadPngBase64(filePath) {
  const buf = readFileBytesSafe(filePath);
  assertValidPngBuffer(buf);
  return { base64: buf.toString('base64'), sha256: sha256Buffer(buf), bytes: buf.length };
}

export function createAnonymousPackets(beforePath, afterPath) {
  const beforeImg = loadPngBase64(beforePath);
  const afterImg = loadPngBase64(afterPath);
  const xyMap = Object.freeze({ First: 'BEFORE', Second: 'AFTER' });
  const yxMap = Object.freeze({ First: 'AFTER', Second: 'BEFORE' });
  const xyPacket = Object.freeze({
    direction: 'XY',
    images: Object.freeze([
      Object.freeze({ slot: 'First', base64: beforeImg.base64, sha256: beforeImg.sha256 }),
      Object.freeze({ slot: 'Second', base64: afterImg.base64, sha256: afterImg.sha256 }),
    ]),
  });
  const yxPacket = Object.freeze({
    direction: 'YX',
    images: Object.freeze([
      Object.freeze({ slot: 'First', base64: afterImg.base64, sha256: afterImg.sha256 }),
      Object.freeze({ slot: 'Second', base64: beforeImg.base64, sha256: beforeImg.sha256 }),
    ]),
  });
  return Object.freeze({
    xy: xyPacket,
    yx: yxPacket,
    slot_maps: Object.freeze({ XY: xyMap, YX: yxMap }),
    artifact_hashes: Object.freeze({ BEFORE: beforeImg.sha256, AFTER: afterImg.sha256 }),
    packet_sha256: Object.freeze({
      XY: sha256String(JSON.stringify(xyPacket)),
      YX: sha256String(JSON.stringify(yxPacket)),
    }),
  });
}

// Step 1 (blind phase): send ONLY anonymous images for XY and YX.
export function buildBlindPackets(before, after) {
  const check = validateBaselinePair(before, after);
  if (!check.valid) throw new HarnessError(check.reasons[0], `Invalid baseline pair: ${check.reasons.join(',')}`);
  return createAnonymousPackets(before.path, after.path);
}

function hasForbiddenBlindLeak(packet) {
  if (!packet || typeof packet !== 'object') return true;
  for (const key of Object.keys(packet)) {
    if (FORBIDDEN_BLIND_KEYS.has(key.toLowerCase())) return true;
  }
  if (!Array.isArray(packet.images) || packet.images.length !== 2) return true;
  for (const img of packet.images) {
    if (!img || typeof img !== 'object') return true;
    const keys = Object.keys(img).sort();
    if (!equal(keys, ['base64', 'sha256', 'slot'])) return true;
  }
  return false;
}

function normalizeProxyObservations(proxies) {
  if (!proxies || typeof proxies !== 'object') {
    return { valid: true, non_blocking: true, reaction_ms_measured: false, observations: null, reasons: [] };
  }
  const reasons = [];
  if (proxies.claims_300ms_measurement === true || proxies.blocking === true) {
    reasons.push('PROXY_TIMING_CLAIM_FORBIDDEN');
  }
  return {
    valid: reasons.length === 0,
    non_blocking: true,
    reaction_ms_measured: false,
    observations: {
      first_glance: typeof proxies.first_glance === 'string' ? proxies.first_glance : null,
      next_action: typeof proxies.next_action === 'string' ? proxies.next_action : null,
      distractor: typeof proxies.distractor === 'string' ? proxies.distractor : null,
    },
    reasons,
  };
}

// Step 2 (decode & lock): restore XY and YX choices to stable BEFORE/AFTER IDs BEFORE reveal.
export function evaluateSwapVotes({ packets, xyVote, yxVote, lockedAtMs, revealedAtMs }) {
  const reasons = [];
  if (!packets || hasForbiddenBlindLeak(packets.xy) || hasForbiddenBlindLeak(packets.yx)) {
    reasons.push('BLIND_LEAK_BEFORE_LOCK');
  }
  if (!xyVote || !yxVote) {
    return {
      ok: false, outcome: 'INCOMPLETE', band: 'INCOMPLETE', decoded: null,
      reasons: [...new Set([...reasons, 'SWAP_VOTE_MISSING'])],
      proxies: null,
    };
  }
  if (!SLOT_CHOICES.has(xyVote.choice) || !SLOT_CHOICES.has(yxVote.choice)) {
    reasons.push('INVALID_SWAP_CHOICE');
  }
  if (xyVote.revealed_before_lock === true || yxVote.revealed_before_lock === true) {
    reasons.push('BLIND_LEAK_BEFORE_LOCK');
  }
  if (!Number.isSafeInteger(lockedAtMs) || !Number.isSafeInteger(revealedAtMs) || revealedAtMs < lockedAtMs) {
    reasons.push('PREMATURE_REVEAL_BEFORE_LOCK');
  }
  if (!NON_EMPTY(xyVote.session) || !NON_EMPTY(yxVote.session) || xyVote.session === yxVote.session) {
    reasons.push('SWAP_SESSION_NOT_ISOLATED');
  }
  if (!NON_EMPTY(xyVote.family) || !NON_EMPTY(yxVote.family) || xyVote.family === yxVote.family) {
    reasons.push('SWAP_FAMILY_NOT_DISJOINT');
  }
  if (xyVote.direct_image_inspection !== true || yxVote.direct_image_inspection !== true) {
    reasons.push('DIRECT_INSPECTION_REQUIRED');
  }

  const xyProxy = normalizeProxyObservations(xyVote.proxies);
  const yxProxy = normalizeProxyObservations(yxVote.proxies);
  reasons.push(...xyProxy.reasons, ...yxProxy.reasons);

  const decodedXY = packets?.slot_maps?.XY?.[xyVote.choice] ?? null;
  const decodedYX = packets?.slot_maps?.YX?.[yxVote.choice] ?? null;
  const positionPair = [xyVote.choice, yxVote.choice];

  let outcome = 'INCOMPLETE';
  let band = 'INCOMPLETE';
  if (decodedXY && decodedYX) {
    if (decodedXY !== decodedYX) {
      // Covers both (First, First) -> [BEFORE, AFTER] and (Second, Second) -> [AFTER, BEFORE].
      outcome = 'ORDER_SWAP_HOLD';
      band = 'INCOMPLETE';
      reasons.push('ORDER_SWAP_HOLD');
    } else if (decodedXY === 'BEFORE') {
      outcome = 'BEFORE_2X_SUPERIOR';
      band = 'REVISE';
      reasons.push('BEFORE_2X_REGRESSION_BLOCKED');
    } else if (decodedXY === 'AFTER') {
      outcome = 'AFTER_2X_AGREED';
      band = reasons.length === 0 ? 'PENDING_RUBRIC' : 'INCOMPLETE';
    }
  }

  return {
    ok: reasons.length === 0 && outcome === 'AFTER_2X_AGREED',
    outcome,
    band,
    position_pair: positionPair,
    decoded: { XY: decodedXY, YX: decodedYX },
    locked_at_ms: lockedAtMs,
    revealed_at_ms: revealedAtMs,
    proxies: { XY: xyProxy, YX: yxProxy },
    reasons: [...new Set(reasons)],
  };
}

// Step 3 (post-lock reveal): invoke V/scripts/visual-qa.mjs image-diff and hand off to Pass A & Pass B.
export function runVisualQaImageDiff(beforePath, afterPath, visualQaScript = `${ROOTS.V}/scripts/visual-qa.mjs`) {
  const run = spawnSync(process.execPath, [visualQaScript, 'image-diff', beforePath, afterPath], {
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (run.error || run.status !== 0) {
    throw new HarnessError('IMAGE_DIFF_FAILED', run.error?.message ?? (run.stderr || 'image-diff failed').trim());
  }
  const diff = JSON.parse(run.stdout);
  return Object.freeze({
    command: [process.execPath, normalizePosix(visualQaScript), 'image-diff', normalizePosix(beforePath), normalizePosix(afterPath)],
    exit_code: run.status,
    diff,
  });
}

// Round / clock / recapture / session-isolation / exhaustion evaluator (delivery-loop-guard + visual-qa Step 4).
export function evaluateRoundBudget(schedule) {
  const reasons = [];
  if (!schedule || typeof schedule !== 'object') {
    return { exhausted: true, max_rounds: 0, round_budget_ms: ROUND_BUDGET_MS, reasons: ['ROUND_SCHEDULE_MISSING'] };
  }
  const surfaceRisk = schedule.surface_risk === 'low-risk' ? 'low-risk' : 'product';
  const maxRounds = surfaceRisk === 'low-risk' ? 2 : 3;
  const budgetMs = Number.isSafeInteger(schedule.round_budget_ms) ? schedule.round_budget_ms : ROUND_BUDGET_MS;
  const events = Array.isArray(schedule.events) ? schedule.events : [];
  if (events.length === 0) {
    return { exhausted: true, max_rounds: maxRounds, round_budget_ms: budgetMs, reasons: ['ROUND_SCHEDULE_MISSING'] };
  }

  let currentRound = 0;
  let activeRoundStart = null;
  let maxElapsedMs = 0;
  const revisionSessions = new Set();

  for (const ev of events) {
    if (ev.kind === 'initial_dispatch') {
      currentRound = 1;
      activeRoundStart = ev.started_ms;
      if (NON_EMPTY(ev.session)) revisionSessions.add(ev.session);
      const elapsed = ev.finished_ms - activeRoundStart;
      if (elapsed > maxElapsedMs) maxElapsedMs = elapsed;
      if (elapsed > budgetMs) reasons.push('ROUND_TIME_EXHAUSTED');
    } else if (ev.kind === 'evidence_recapture') {
      if (activeRoundStart === null) {
        reasons.push('ROUND_SCHEDULE_MISSING');
        continue;
      }
      if (ev.clock_reset === true || (Number.isSafeInteger(ev.round_started_ms) && ev.round_started_ms !== activeRoundStart)) {
        reasons.push('RECAPTURE_CLOCK_RESET_FORBIDDEN');
      }
      const elapsed = ev.finished_ms - activeRoundStart;
      if (elapsed > maxElapsedMs) maxElapsedMs = elapsed;
      if (elapsed > budgetMs) reasons.push('ROUND_TIME_EXHAUSTED');
    } else if (ev.kind === 'revision_review') {
      currentRound += 1;
      activeRoundStart = ev.started_ms;
      if (!NON_EMPTY(ev.session) || revisionSessions.has(ev.session)) {
        reasons.push('REVISION_SESSION_REUSED');
      } else {
        revisionSessions.add(ev.session);
      }
      if (currentRound > maxRounds) reasons.push('ROUND_BUDGET_EXHAUSTED');
      const elapsed = ev.finished_ms - activeRoundStart;
      if (elapsed > maxElapsedMs) maxElapsedMs = elapsed;
      if (elapsed > budgetMs) reasons.push('ROUND_TIME_EXHAUSTED');
    } else {
      reasons.push('INVALID_ROUND_EVENT');
    }
  }

  const deduped = [...new Set(reasons)];
  return {
    surface_risk: surfaceRisk,
    max_rounds: maxRounds,
    rounds_used: currentRound,
    round_budget_ms: budgetMs,
    max_elapsed_ms: maxElapsedMs,
    exhausted: deduped.some(r => r === 'ROUND_BUDGET_EXHAUSTED' || r === 'ROUND_TIME_EXHAUSTED'),
    reasons: deduped,
  };
}

// Full comparison synthesizer: combines 1:1 baseline lock, blind swap, HB3, image-diff, Step 5, rubric, and round budget.
export function compareArtifacts(spec) {
  const { before, after, packets: providedPackets, xyVote, yxVote, lockedAtMs, revealedAtMs, hb3, rubric, step5, roundBudget, visualQaScript } = spec;
  const hardReasons = [];
  const majorReasons = [];
  const holdReasons = [];

  const baseline = validateBaselinePair(before, after);
  if (!baseline.valid) holdReasons.push(...baseline.reasons);

  let packets = providedPackets ?? null;
  if (!packets && before?.path && after?.path && fs.existsSync(before.path) && fs.existsSync(after.path)) {
    packets = createAnonymousPackets(before.path, after.path);
  }

  const swap = packets
    ? evaluateSwapVotes({ packets, xyVote, yxVote, lockedAtMs, revealedAtMs })
    : { ok: false, outcome: 'UNMATCHED', band: 'INCOMPLETE', decoded: null, reasons: [], proxies: null };
  for (const r of swap.reasons) {
    if (r === 'BEFORE_2X_REGRESSION_BLOCKED') majorReasons.push(r);
    else holdReasons.push(r);
  }

  const hb3Result = evaluateHb3Occupancy(hb3);
  hardReasons.push(...hb3Result.hard_reasons);
  holdReasons.push(...hb3Result.hold_reasons);

  // Confirmed hard failures from rubric (HB1-HB7) must ALWAYS be preserved alongside HOLD/INCOMPLETE.
  const confirmedRubricHards = Array.isArray(rubric?.hard_defects) ? rubric.hard_defects : [];
  for (const defect of confirmedRubricHards) {
    hardReasons.push(typeof defect === 'string' ? defect : defect.rule);
  }
  if (Number.isInteger(rubric?.hard) && rubric.hard > 0 && confirmedRubricHards.length === 0) {
    hardReasons.push('RUBRIC_HARD_FAIL');
  }

  // Step 5 dual approval check (when a concrete reference / mockup target is active).
  let step5Result = null;
  if (step5) {
    const s5Reasons = [];
    const sameRev = NON_EMPTY(step5.revision) && step5.revision === after?.revision &&
      step5.pixel?.revision === step5.revision && step5.code?.revision === step5.revision;
    const disjoint = NON_EMPTY(step5.pixel?.family) && NON_EMPTY(step5.code?.family) &&
      step5.pixel.family !== step5.code.family;
    if (!sameRev) s5Reasons.push('STEP5_REVISION_MISMATCH');
    if (!disjoint) s5Reasons.push('STEP5_FAMILY_NOT_DISJOINT');
    if (step5.pixel?.approved !== true || step5.code?.approved !== true) {
      s5Reasons.push('STEP5_DUAL_APPROVAL_REQUIRED');
    }
    step5Result = { approved: s5Reasons.length === 0, reasons: s5Reasons };
    holdReasons.push(...s5Reasons);
  }

  // Round/time exhaustion & recapture clock check.
  const budgetResult = roundBudget ? evaluateRoundBudget(roundBudget) : null;
  if (budgetResult) holdReasons.push(...budgetResult.reasons);

  // AFTER 2x agreement NEVER auto-passes: require explicit rubric + preservation + coverage gate.
  if (swap.outcome === 'AFTER_2X_AGREED') {
    if (!rubric || rubric.passed !== true || rubric.preservation_intact !== true || rubric.coverage_complete !== true) {
      if (rubric?.major > 0) majorReasons.push('RUBRIC_MAJOR_DEFECT');
      else if (confirmedRubricHards.length === 0 && !(rubric?.hard > 0)) {
        holdReasons.push('AFTER_2X_REQUIRES_RUBRIC_GATE');
      }
    }
  } else if (swap.outcome === 'BEFORE_2X_SUPERIOR') {
    // Regression blocked: if cited hard regression exists it stays hard FAIL, else REVISE.
    if (Array.isArray(rubric?.cited_regressions)) {
      for (const reg of rubric.cited_regressions) {
        if (/^HB[1-7]/.test(reg)) hardReasons.push(reg);
      }
    }
  }

  // Post-lock reveal: run real visual-qa.mjs image-diff and prepare identical handoff for Pass A & Pass B.
  let imageDiffHandoff = null;
  const lockValidForReveal = baseline.valid && !holdReasons.includes('PREMATURE_REVEAL_BEFORE_LOCK') &&
    !holdReasons.includes('BLIND_LEAK_BEFORE_LOCK');
  if (lockValidForReveal) {
    const diffRun = runVisualQaImageDiff(before.path, after.path, visualQaScript);
    const pairPayload = Object.freeze({
      before_path: normalizePosix(before.path),
      after_path: normalizePosix(after.path),
      before_sha256: packets.artifact_hashes.BEFORE,
      after_sha256: packets.artifact_hashes.AFTER,
      image_diff: diffRun.diff,
    });
    imageDiffHandoff = Object.freeze({
      command: diffRun.command,
      exit_code: diffRun.exit_code,
      passA: pairPayload,
      passB: pairPayload,
    });
  }

  const uniqueHard = [...new Set(hardReasons)];
  const uniqueMajor = [...new Set(majorReasons)];
  const uniqueHold = [...new Set(holdReasons)];
  const allReasons = [...new Set([...uniqueHard, ...uniqueMajor, ...uniqueHold])];

  // Hard FAIL preservation: never erase confirmed hard FAIL behind HOLD/INCOMPLETE/timeout.
  let verdict;
  let band;
  let holdBand = null;
  let overall;
  if (uniqueHard.length > 0) {
    verdict = 'FAIL';
    band = 'BLOCKED';
    if (uniqueHold.length > 0) holdBand = 'INCOMPLETE';
    overall = 'NEEDS WORK';
  } else if (uniqueHold.length > 0) {
    verdict = 'HOLD';
    band = 'INCOMPLETE';
    holdBand = 'INCOMPLETE';
    overall = 'NEEDS HUMAN REVIEW';
  } else if (uniqueMajor.length > 0) {
    verdict = 'REVISE';
    band = 'REVISE';
    overall = 'NEEDS WORK';
  } else {
    verdict = 'PASS';
    band = 'CLEAR';
    overall = 'GOOD';
  }

  return Object.freeze({
    schema: 'harness-v5-compare-v1',
    verdict,
    band,
    hold_band: holdBand,
    overall,
    hard_fail_preserved: uniqueHard.length > 0,
    can_pass: verdict === 'PASS' && band === 'CLEAR' && uniqueHold.length === 0,
    can_promote: verdict === 'PASS' && band === 'CLEAR' && uniqueHold.length === 0,
    confirmed_hard_failures: uniqueHard,
    major_reasons: uniqueMajor,
    hold_reasons: uniqueHold,
    reasons: allReasons,
    baseline,
    swap,
    hb3: hb3Result,
    step5: step5Result,
    round_budget: budgetResult,
    image_diff_handoff: imageDiffHandoff,
  });
}
