import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { compareArtifacts, evaluateHb3Occupancy } from '../compare.mjs';
import { FAULT_MUTATORS, makeCleanSpec } from '../fixtures/9/controls.mjs';
import { extractMarkdownLinks, readJsonFile, sha256File } from '../lib/io.mjs';
import { B1_SLOTS, B2_EXTRA_SLOTS, L_SLOT, normalizePosix } from '../lib/paths.mjs';

function auditEntrypointsAndBudgets(paths, budgets) {
  const { A, Q } = paths;
  const errors = [];
  const b1Measured = {};
  let b1Sum = 0;
  for (const slot of B1_SLOTS) {
    const file = `${A}/${slot.relFromA}`;
    const bytes = fs.statSync(file).size;
    b1Measured[slot.id] = { path: normalizePosix(file), bytes, ceiling: slot.plannedAfterCeilingBytes };
    b1Sum += bytes;
    if (bytes > slot.plannedAfterCeilingBytes) errors.push(`B1_CAP_EXCEEDED:${slot.id}`);
  }
  if (b1Sum > budgets.B1) errors.push('B1_TOTAL_EXCEEDED');

  let b2ExtraSum = 0;
  const b2Measured = {};
  for (const slot of B2_EXTRA_SLOTS) {
    const rels = slot.plannedV5RelFromA ?? [slot.relFromA];
    let slotBytes = 0;
    const parts = {};
    for (const rel of rels) {
      const file = `${A}/${rel}`;
      if (!fs.existsSync(file)) {
        errors.push(`B2_FILE_MISSING:${rel}`);
        continue;
      }
      const bytes = fs.statSync(file).size;
      parts[rel.split('/').at(-1)] = bytes;
      slotBytes += bytes;
    }
    b2Measured[slot.id] = { bytes: slotBytes, ceiling: slot.plannedAfterCeilingBytes, parts };
    b2ExtraSum += slotBytes;
    if (slotBytes > slot.plannedAfterCeilingBytes) errors.push(`B2_SLOT_EXCEEDED:${slot.id}`);
  }
  const qptBytes = b2Measured['qa-pass-templates']?.parts?.['qa-pass-templates-v5.md'] ?? 0;
  if (qptBytes > budgets['V/references/qa-pass-templates-v5.md']) errors.push('QA_PASS_TEMPLATES_V5_CAP_EXCEEDED');

  const lBytes = fs.statSync(`${A}/${L_SLOT.relFromA}`).size;
  const b2Slots = b1Sum + b2ExtraSum;
  const b2Charged = b2Slots + lBytes;
  if (b2Slots > budgets.B2_13_slots) errors.push('B2_13_SLOTS_EXCEEDED');
  if (b2Charged > budgets.B2_charged_with_L) errors.push('B2_CHARGED_EXCEEDED');

  const activeFiles = [
    `${A}/extensions/design-workflow/WORKFLOW.md`,
    `${A}/skills/visual-qa/SKILL.md`,
    `${A}/skills/super-stitch/SKILL.md`,
    `${A}/skills/frontend/SKILL.md`,
    `${A}/skills/visual-qa/references/qa-pass-templates-v5.md`,
  ];
  const linksChecked = [];
  for (const file of activeFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const links = extractMarkdownLinks(text);
    for (const link of links) {
      if (link.kind === 'refused-memory-link') errors.push(`REFUSED_MEMORY_LINK:${path.basename(file)}:${link.target}`);
      if (link.kind === 'relative') {
        const target = link.target.split('#')[0];
        const resolved = path.resolve(path.dirname(file), target);
        if (!fs.existsSync(resolved)) errors.push(`BROKEN_LINK:${path.basename(file)}:${link.target}`);
        if (/commercial-rubric-v4|hig-checklist-a-j|qa-pass-templates\.md|mobile-craft-v4/.test(target)) {
          errors.push(`ACTIVE_V4_LINK:${path.basename(file)}:${link.target}`);
        }
      }
    }
    if (/ui-visual-qa-dual-oracle|reference-app-ui-forensics|until PASS|memory\/agents/i.test(text)) {
      errors.push(`FORBIDDEN_LEGACY_PHRASE:${path.basename(file)}`);
    }
    linksChecked.push({ file: normalizePosix(file), link_count: links.length });
  }

  // Verify the 3 frozen v4 replay files match Q/before.json pins byte-for-byte.
  const before = readJsonFile(`${Q}/before.json`).data;
  const frozenV4 = [];
  for (const item of before.v4_pinned_replay_files.files) {
    const actual = sha256File(item.path);
    const match = actual.sha256 === item.expected_sha256 && actual.bytes === item.bytes;
    frozenV4.push({ path: item.path, bytes: actual.bytes, match });
    if (!match) errors.push(`FROZEN_V4_CHANGED:${path.basename(item.path)}`);
  }

  return {
    passed: errors.length === 0,
    errors,
    b1: b1Sum,
    b2_13_slots: b2Slots,
    b2_charged_with_L: b2Charged,
    l_bytes: lBytes,
    b1_measured: b1Measured,
    b2_measured: b2Measured,
    links_checked: linksChecked,
    frozen_v4: frozenV4,
  };
}

function runHappyCase(name, ctx, fixture) {
  if (name === 'entrypoints_and_budget_integration') {
    const audit = auditEntrypointsAndBudgets(ctx.paths, fixture.budgets);
    return {
      name,
      passed: audit.passed,
      observed: audit,
      expected_reasons: [],
      observed_reasons: audit.errors,
    };
  }
  const tmpDir = normalizePosix(fs.mkdtempSync(path.join(os.tmpdir(), 'dhv5-qa9-happy-')));
  let result;
  try {
    const spec = makeCleanSpec(tmpDir);
    if (name === 'hb3_600_to_510_exact_15pct_pass') {
      const hb3 = evaluateHb3Occupancy(spec.hb3);
      result = {
        passed: hb3.passed && hb3.status === 'PASS' && hb3.before_visible_px === 600 &&
          hb3.after_visible_px === 510 && hb3.relative_drop_pct === 15,
        observed: hb3,
      };
    } else if (name === 'hb3_exact_40pct_floor_pass') {
      const hb3 = evaluateHb3Occupancy({
        baseline_kind: 'shipping_baseline',
        canvas_total_px: 1000,
        before_visible_px: 450,
        after_visible_px: 400,
        obstructed: false,
      });
      result = {
        passed: hb3.passed && hb3.status === 'PASS' && hb3.visible_pct === 40,
        observed: hb3,
      };
    } else if (name === 'evidence_recapture_keeps_clock_within_budget') {
      spec.roundBudget.events.push({
        kind: 'revision_review',
        session: 'round-2-sess',
        started_ms: spec.roundBudget.events[0].started_ms + 700_000,
        finished_ms: spec.roundBudget.events[0].started_ms + 900_000,
      });
      const cmp = compareArtifacts(spec);
      result = {
        passed: cmp.verdict === 'PASS' && cmp.band === 'CLEAR' && cmp.round_budget.rounds_used === 2 &&
          cmp.round_budget.exhausted === false && cmp.reasons.length === 0,
        observed: cmp,
      };
    } else if (name === 'after_2x_with_rubric_and_image_diff') {
      const cmp = compareArtifacts(spec);
      const hasBothDiffs = cmp.image_diff_handoff?.exit_code === 0 &&
        cmp.image_diff_handoff?.passA?.image_diff?.dimensionsMatch === true &&
        cmp.image_diff_handoff?.passB?.image_diff?.dimensionsMatch === true &&
        Array.isArray(cmp.image_diff_handoff?.passA?.image_diff?.hotspots);
      result = {
        passed: cmp.verdict === 'PASS' && cmp.band === 'CLEAR' && cmp.overall === 'GOOD' &&
          cmp.swap.outcome === 'AFTER_2X_AGREED' && cmp.swap.proxies.XY.non_blocking === true &&
          cmp.swap.proxies.XY.reaction_ms_measured === false && hasBothDiffs && cmp.reasons.length === 0,
        observed: cmp,
      };
    } else {
      throw new Error(`UNKNOWN_HAPPY_CASE:${name}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const cleanedUp = !fs.existsSync(tmpDir);
  return {
    name,
    passed: result.passed && cleanedUp,
    temp_dir: tmpDir,
    cleaned_up: cleanedUp,
    expected_reasons: [],
    observed_reasons: result.observed?.reasons ?? [],
    observed: result.observed,
  };
}

function runFailureCase(caseSpec) {
  const { name, expected_reasons: expectedReasons, expected_verdict: expectedVerdict, expected_band: expectedBand, expected_hold_band: expectedHoldBand } = caseSpec;
  const tmpDir = normalizePosix(fs.mkdtempSync(path.join(os.tmpdir(), 'dhv5-qa9-fail-')));
  let clean;
  let actual;
  try {
    const cleanSpec = makeCleanSpec(tmpDir);
    clean = compareArtifacts(cleanSpec);
    const mutSpec = makeCleanSpec(tmpDir);
    const mutator = FAULT_MUTATORS[name];
    if (typeof mutator !== 'function') throw new Error(`MISSING_FAULT_MUTATOR:${name}`);
    mutator(mutSpec);
    actual = compareArtifacts(mutSpec);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const cleanedUp = !fs.existsSync(tmpDir);
  const observedReasons = actual.reasons;
  const unexpectedReasons = observedReasons.filter(r => !expectedReasons.includes(r));
  const missingReasons = expectedReasons.filter(r => !observedReasons.includes(r));
  const holdBandOk = expectedHoldBand ? actual.hold_band === expectedHoldBand && actual.hard_fail_preserved === true : true;
  const passed = cleanedUp &&
    clean.verdict === 'PASS' && clean.band === 'CLEAR' &&
    actual.can_pass === false && actual.can_promote === false &&
    actual.verdict === expectedVerdict && actual.band === expectedBand && holdBandOk &&
    unexpectedReasons.length === 0 && missingReasons.length === 0 &&
    equal([...expectedReasons].sort(), [...observedReasons].sort());

  return {
    name,
    passed,
    isolated_copy_used: true,
    cleaned_up: cleanedUp,
    temp_dir: tmpDir,
    clean_verdict: clean.verdict,
    verdict: actual.verdict,
    band: actual.band,
    hold_band: actual.hold_band,
    hard_fail_preserved: actual.hard_fail_preserved,
    can_pass: actual.can_pass,
    can_promote: actual.can_promote,
    expected_reasons: expectedReasons,
    observed_reasons: observedReasons,
    unexpected_reasons: unexpectedReasons,
    missing_reasons: missingReasons,
  };
}

export function runCheck(ctx) {
  const { paths, fixtureDir, mode } = ctx;
  const specPath = `${fixtureDir}/scenarios.json`;
  const { data: fixture } = readJsonFile(specPath);
  const rawEvidence = [
    specPath,
    `${fixtureDir}/controls.mjs`,
    `${paths.H}/compare.mjs`,
    `${paths.W}/WORKFLOW.md`,
    `${paths.V}/SKILL.md`,
    `${paths.S}/SKILL.md`,
    `${paths.F}/SKILL.md`,
    `${paths.V}/references/qa-pass-templates-v5.md`,
    `${paths.V}/references/oracle-receipt-v5.md`,
    `${paths.V}/scripts/visual-qa.mjs`,
    `${paths.Q}/before.json`,
  ];

  const cases = mode === 'happy'
    ? fixture.happy_cases.map(name => runHappyCase(name, ctx, fixture))
    : fixture.failure_cases.map(spec => runFailureCase(spec));

  const passed = cases.length > 0 && cases.every(c => c.passed === true);
  return {
    status: passed ? 'PASS' : 'FAIL',
    input: { fixture: specPath, scope: fixture.scope },
    executed_commands: [{ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: passed ? 0 : 1 }],
    expected: mode === 'happy'
      ? { cases: fixture.happy_cases.length, budgets: fixture.budgets }
      : { cases: fixture.failure_cases.length, all_rejected_exact: true },
    observed: {
      total_cases: cases.length,
      passed_cases: cases.filter(c => c.passed).length,
      failed_cases: cases.filter(c => !c.passed).map(c => c.name),
      ...(mode === 'happy' ? { entrypoint_audit: cases[0]?.observed } : {
        isolated: cases.filter(c => c.isolated_copy_used).length,
        removed: cases.filter(c => c.cleaned_up).length,
      }),
    },
    cases,
    raw_evidence: rawEvidence,
    cleanup: cases.filter(c => c.temp_dir).map(c => ({ path: c.temp_dir, removed: c.cleaned_up })),
  };
}
