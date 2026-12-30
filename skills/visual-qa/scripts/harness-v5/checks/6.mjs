import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { extractMarkdownLinks, readFileBytesSafe, readJsonFile, sha256File, writeJsonAtomic, writeTextAtomic } from '../lib/io.mjs';
import { FORBIDDEN_EXTERNAL_SKILL_NAMES, V4_FROZEN_REPLAY_SLOTS, normalizePosix } from '../lib/paths.mjs';

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

function extractSection(text, heading) {
  const start = text.indexOf(heading);
  if (start < 0) return '';
  const rest = text.slice(start + heading.length);
  const next = rest.search(/\n## /);
  return next < 0 ? text.slice(start) : text.slice(start, start + heading.length + next);
}

export function inspectProvenanceAndAttribution(prov, attrText, origAttrText, runId, steps) {
  const reasons = [];
  if (prov?.schema !== 'harness-v5-provenance-v1' || prov?.run_id !== runId) reasons.push('PROVENANCE_SCHEMA_MISMATCH');
  if (!nonEmpty(prov?.verified_at_utc) || Number.isNaN(Date.parse(prov.verified_at_utc))) reasons.push('PROVENANCE_MISSING_TIMESTAMP');
  if (prov?.external_installs !== 0 || prov?.verbatim_text_copied !== false) reasons.push('PROVENANCE_POLICY_VIOLATION');
  const src = Array.isArray(prov?.sources) ? prov.sources.find((s) => s.id === 'heydamir/unslop') : null;
  if (!src) {
    reasons.push('PROVENANCE_MISSING_SOURCE:heydamir/unslop');
    return reasons;
  }
  const hasCommit = HEX40.test(String(src.commit_sha ?? ''));
  const hasLicHash = HEX64.test(String(src.evidence_hashes?.license_sha256 ?? ''));
  if (src.status !== 'VERIFIED') reasons.push('PROVENANCE_NOT_VERIFIED:heydamir/unslop');
  if (!hasCommit) reasons.push('PROVENANCE_MISSING_COMMIT_SHA:heydamir/unslop');
  if (!hasLicHash) reasons.push('PROVENANCE_MISSING_LICENSE_HASH:heydamir/unslop');
  if (src.verified_fields?.t155_s1_s68_only_claim !== false) reasons.push('PROVENANCE_T155_ONLY_CLAIM_FORBIDDEN:heydamir/unslop');
  if (src.license_spdx !== 'CC-BY-4.0' || src.license_url !== 'https://creativecommons.org/licenses/by/4.0/') {
    reasons.push('PROVENANCE_INVALID_LICENSE:heydamir/unslop');
  }
  if (!nonEmpty(src.author) || !src.author.includes('Damir Sokolovsky')) reasons.push('PROVENANCE_MISSING_AUTHOR:heydamir/unslop');
  if (hasCommit && !String(src.permanent_urls?.tree ?? '').includes(src.commit_sha)) reasons.push('PROVENANCE_UNPINNED_URL:heydamir/unslop');
  if (!equal(src.verified_fields?.nine_pass_order_verified, steps)) reasons.push('PROVENANCE_NINE_STEP_MISMATCH');
  if (!HEX64.test(String(src.evidence_hashes?.skill_md_sha256 ?? '')) || !HEX64.test(String(src.evidence_hashes?.citation_cff_sha256 ?? ''))) {
    reasons.push('PROVENANCE_MISSING_FILE_HASHES:heydamir/unslop');
  }
  const attrCitesUnslop = attrText.includes('heydamir/unslop');
  if (!attrCitesUnslop) reasons.push('ATTRIBUTION_MISSING_UNSLOP');
  else if (src.status !== 'VERIFIED' || !hasCommit || !hasLicHash || !attrText.includes(src.commit_sha) ||
      !attrText.includes('Damir Sokolovsky') || !attrText.includes('https://creativecommons.org/licenses/by/4.0/')) {
    reasons.push('ATTRIBUTION_UNVERIFIED_SOURCE:heydamir/unslop');
  }
  for (const sha of new Set(origAttrText.match(/[0-9a-f]{40}/g) ?? [])) {
    if (!attrText.includes(sha)) reasons.push(`ATTRIBUTION_DROPPED_PRIOR_SHA:${sha}`);
  }
  for (const url of new Set(origAttrText.match(/https?:\/\/[^\s)]+/g) ?? [])) {
    if (!attrText.includes(url)) reasons.push(`ATTRIBUTION_DROPPED_PRIOR_URL:${url}`);
  }
  for (const notice of ['Copyright 2025 Paul Bakaus', 'Copyright (c) 2026 Jakub Krehel', 'Copyright 2026 Leonxlnx', 'Apache-2.0 §4(b)']) {
    if (!attrText.includes(notice)) reasons.push(`ATTRIBUTION_DROPPED_NOTICE:${notice}`);
  }
  return reasons;
}

export function inspectDocs(docPaths, fixture, beforeJson, rehearsalManifest, rootA) {
  const reasons = [];
  const measured = {};
  const texts = {};
  for (const [label, info] of Object.entries(docPaths)) {
    const capSpec = fixture.byte_caps[label];
    if (!fs.existsSync(info.path)) {
      reasons.push(`MISSING_DOC:${label}`);
      continue;
    }
    const stat = sha256File(info.path);
    const txt = readFileBytesSafe(info.path).toString('utf8');
    texts[label] = txt;
    measured[label] = { path: normalizePosix(info.path), bytes: stat.bytes, cap: capSpec.cap, before: capSpec.before, delta: stat.bytes - capSpec.before, sha256: stat.sha256, crlf: txt.includes('\r\n') };
    if (stat.bytes > capSpec.cap) reasons.push(`DOC_BYTE_CAP_EXCEEDED:${label}`);
    if (txt.includes('\r\n')) reasons.push(`DOC_CRLF_FORBIDDEN:${label}`);
    for (const link of extractMarkdownLinks(txt)) {
      if (link.kind === 'refused-memory-link') reasons.push(`REFUSED_MEMORY_LINK:${label}`);
      if (link.kind === 'relative' && !fs.existsSync(path.resolve(info.realDir, link.target))) {
        reasons.push(`BROKEN_LINK:${label}:${link.target}`);
      }
    }
  }
  const fSkill = texts['F/SKILL.md'] ?? '';
  const mob5 = texts['F/references/mobile-craft-v5.md'] ?? '';
  const webChk = texts['F/references/web-craft-checklist.md'] ?? '';
  for (const [label, txt] of [['F/SKILL.md', fSkill], ['F/references/mobile-craft-v5.md', mob5], ['F/references/web-craft-checklist.md', webChk]]) {
    if (txt.includes('mobile-craft-v4')) reasons.push(`STALE_V4_MOBILE_REF:${label}`);
    if (txt.includes('commercial-rubric-v4')) reasons.push(`FROZEN_V4_RUBRIC_REF:${label}`);
    if (/ui-visual-qa-dual-oracle|reference-app-ui-forensics|memory\/agents/.test(txt)) reasons.push(`MEMORY_SKILL_REF:${label}`);
  }
  if (!fSkill.includes('references/mobile-craft-v5.md')) reasons.push('MISSING_MOBILE_V5_LINK:F/SKILL.md');
  if (!webChk.includes('./mobile-craft-v5.md')) reasons.push('MISSING_MOBILE_V5_LINK:web-craft-checklist');
  const sec3 = extractSection(fSkill, '## 3. Craft Finish Loop');
  if (!sec3) reasons.push('MISSING_SECTION_3');
  else {
    const stageIdx = ['1. **`distill`', '2. **`polish`', '3. **`critique`'].map((s) => sec3.indexOf(s));
    if (stageIdx.some((i) => i < 0) || !(stageIdx[0] < stageIdx[1] && stageIdx[1] < stageIdx[2])) reasons.push('CRAFT_LOOP_STAGE_ORDER_INVALID');
    const stepLine = fixture.canonical_nine_steps.join(' → ');
    if (!sec3.includes(stepLine)) reasons.push('NINE_STEP_ORDER_MISMATCH');
    if (!sec3.includes(fixture.triage_line)) reasons.push('MISSING_TRIAGE_LINE');
    if (!/cosmetic.*only/i.test(sec3)) reasons.push('MISSING_COSMETIC_ONLY_SCOPE');
    if (!/tastecheck/.test(sec3) || !/HB6/.test(sec3) || !/lint/i.test(sec3) || !/independent QA/i.test(sec3)) reasons.push('MISSING_ALWAYS_RUN_GATES');
    if (!/VLM-only deletion is forbidden/i.test(sec3)) reasons.push('MISSING_VLM_DELETION_BAN');
    if (!/`Copy`-only/i.test(sec3) || !/re-render and re-lint/i.test(sec3) || !/HB1/.test(sec3) || !/HB4/.test(sec3)) reasons.push('MISSING_COPY_KOREAN_GUARD');
  }
  for (const dim of fixture.required_brief_dimensions) {
    if (!mob5.includes(`**${dim}**`)) reasons.push(`MISSING_BRIEF_DIMENSION:${dim}`);
  }
  for (const disp of fixture.required_brief_dispositions) {
    if (!mob5.includes(`\`${disp}\``) || !fSkill.includes(disp)) reasons.push(`MISSING_BRIEF_DISPOSITION:${disp}`);
  }
  if (!/HIG:D4.*NOT a density mode/i.test(mob5) || !/permission, not an obligation/i.test(mob5) || !/48×48dp/.test(mob5) || !/>= 8dp/.test(mob5)) {
    reasons.push('INVALID_PLATFORM_D1_D4_AUTHORITY:mobile-craft-v5');
  }
  if (!/HIG:D4.*NOT a density mode/i.test(fSkill) || !/48×48dp/.test(fSkill) || !/>= 8dp/.test(fSkill)) {
    reasons.push('INVALID_PLATFORM_D1_D4_AUTHORITY:F/SKILL.md');
  }
  for (const sc of fixture.required_wcag_sc) {
    if (!webChk.includes(sc)) reasons.push(`MISSING_WCAG_SC:${sc}`);
  }
  const mob4Path = `${rootA}/skills/frontend/references/mobile-craft-v4.md`;
  const mob4Before = beforeJson.gates.b2.slots.find((s) => s.id === 'mobile-craft');
  const mob4Stat = fs.existsSync(mob4Path) ? sha256File(mob4Path) : null;
  if (!mob4Stat || mob4Stat.sha256 !== mob4Before?.sha256) reasons.push('MOBILE_V4_MODIFIED_ON_DISK');
  const frozenStatus = {};
  for (const slot of V4_FROZEN_REPLAY_SLOTS) {
    const full = `${rootA}/${slot.relFromA}`;
    const expected = rehearsalManifest.rubricFiles[slot.rubricFileKey]?.sha256;
    const actual = fs.existsSync(full) ? sha256File(full).sha256 : null;
    frozenStatus[slot.manifestKey] = { match: actual === expected, sha256: actual };
    if (actual !== expected) reasons.push(`FROZEN_V4_TAMPERED:${slot.relFromA}`);
  }
  const installedSkills = fs.readdirSync(`${rootA}/skills`);
  for (const banned of FORBIDDEN_EXTERNAL_SKILL_NAMES) {
    if (installedSkills.includes(banned)) reasons.push(`FORBIDDEN_EXTERNAL_SKILL_INSTALLED:${banned}`);
  }
  return { reasons, measured, frozenStatus, mobileV4Untouched: mob4Stat?.sha256 === mob4Before?.sha256 };
}

export function inspectTriageBranch(run, steps) {
  const reasons = [];
  const prefix = run.branch === 'clean' ? 'CLEAN_SKIPPED' : 'TRIAGE_SKIPPED';
  if (run.tastecheck_executed !== true) reasons.push(`${prefix}_TASTECHECK`);
  if (run.hb6_asset_check_executed !== true) reasons.push(`${prefix}_HB6_CHECK`);
  if (run.lint_executed !== true) reasons.push(`${prefix}_LINT`);
  if (run.critique_executed !== true) reasons.push(`${prefix}_CRITIQUE`);
  if (run.independent_qa_executed !== true) reasons.push(`${prefix}_INDEPENDENT_QA`);
  const exec = Array.isArray(run.passes_executed) ? run.passes_executed : [];
  const flagged = Array.isArray(run.flagged_passes) ? run.flagged_passes : [];
  if (run.branch === 'clean') {
    if (run.cosmetic_edits_applied !== 0 || exec.length !== 0) reasons.push('CLEAN_APPLIED_COSMETIC_EDITS');
  } else if (run.branch === 'light') {
    const orderedFlagged = [...flagged].sort((a, b) => steps.indexOf(a) - steps.indexOf(b));
    if (flagged.length === 0 || flagged.some((p) => !steps.includes(p)) || !equal(exec, orderedFlagged)) {
      reasons.push('LIGHT_BRANCH_ORDER_MISMATCH');
    }
  } else if (run.branch === 'heavy') {
    if (!equal(exec, steps)) reasons.push('HEAVY_BRANCH_ORDER_MISMATCH');
  } else {
    reasons.push(`UNKNOWN_TRIAGE_BRANCH:${String(run.branch)}`);
  }
  if (exec.includes('Copy')) {
    if (run.downstream_states_rerendered !== true) reasons.push('COPY_MISSING_DOWNSTREAM_RERENDER');
    if (run.downstream_states_relinted !== true) reasons.push('COPY_MISSING_DOWNSTREAM_RELINT');
    if (run.korean_wrapping_hb1_pass !== true) reasons.push('COPY_KOREAN_WRAPPING_HB1');
    if (run.button_collapse_hb4_pass !== true) reasons.push('COPY_KOREAN_WRAPPING_HB4');
  }
  for (const rem of Array.isArray(run.removals) ? run.removals : []) {
    if (rem.deleted_by === 'vlm_only') reasons.push('VLM_ONLY_DELETION_FORBIDDEN');
    if (rem.hb6_protected === true) reasons.push('HB6_APPROVED_ASSET_DELETED');
    if (rem.required_content_cleared !== true) reasons.push('REQUIRED_CONTENT_NOT_CLEARED');
    if (!nonEmpty(rem.rule) || !nonEmpty(rem.region)) reasons.push('REMOVAL_MISSING_CITATION');
  }
  if (!Array.isArray(run.citations) || run.citations.length === 0) reasons.push('MISSING_CITATION_BASIS');
  else {
    for (const c of run.citations) {
      if (!nonEmpty(c.capture) || !nonEmpty(c.state) || !nonEmpty(c.rule) || !nonEmpty(c.component_region) || !nonEmpty(c.basis)) {
        reasons.push('INCOMPLETE_CITATION_BASIS');
      }
    }
  }
  return reasons;
}

function runIsolatedFailure(ctx, spec, fixture, live, origAttrText, beforeJson, rehearsalManifest) {
  fs.mkdirSync(ctx.outDir, { recursive: true });
  const root = fs.mkdtempSync(path.join(ctx.outDir, `qa6-isolated-${spec.name}-`));
  const copyProv = path.join(root, 'provenance.json');
  const copyAttr = path.join(root, 'ATTRIBUTION.md');
  const copySkill = path.join(root, 'SKILL.md');
  const copyScen = path.join(root, 'scenarios.json');
  const restoreAll = () => {
    fs.copyFileSync(live.provenance, copyProv);
    fs.copyFileSync(live.attribution, copyAttr);
    fs.copyFileSync(live.fSkill, copySkill);
    fs.copyFileSync(live.fixture, copyScen);
  };
  let cleanReasons = [];
  let observed = [];
  let restoredReasons = [];
  let cleanHash = '';
  let mutatedHash = '';
  let restoredHash = '';
  try {
    restoreAll();
    const docPaths = {
      'F/SKILL.md': { path: copySkill, realDir: path.dirname(live.fSkill) },
      'F/references/mobile-craft-v5.md': { path: live.mob5, realDir: path.dirname(live.mob5) },
      'F/references/web-craft-checklist.md': { path: live.webChk, realDir: path.dirname(live.webChk) },
      'W/ATTRIBUTION.md': { path: copyAttr, realDir: path.dirname(live.attribution) },
    };
    const evaluate = () => {
      if (spec.mutation === 'unverified_attribution') {
        return inspectProvenanceAndAttribution(readJsonFile(copyProv).data, readFileBytesSafe(copyAttr).toString('utf8'), origAttrText, ctx.runId, fixture.canonical_nine_steps);
      }
      if (spec.mutation === 'doc_cap_and_step_order_violation') {
        return inspectDocs(docPaths, fixture, beforeJson, rehearsalManifest, ctx.paths.A).reasons;
      }
      const scen = readJsonFile(copyScen).data;
      const key = spec.mutation === 'clean_skips_checks' ? 'clean' : spec.mutation === 'copy_korean_wrapping_hb1_hb4' ? 'light' : 'heavy';
      return inspectTriageBranch(scen.triage_branches[key], fixture.canonical_nine_steps);
    };
    const targetCopy = spec.mutation === 'unverified_attribution' ? copyProv : spec.mutation === 'doc_cap_and_step_order_violation' ? copySkill : copyScen;
    cleanHash = sha256File(targetCopy).sha256;
    cleanReasons = evaluate();
    if (spec.mutation === 'unverified_attribution') {
      const p = readJsonFile(copyProv).data;
      p.sources[0].status = 'UNVERIFIED';
      p.sources[0].commit_sha = '';
      p.sources[0].evidence_hashes.license_sha256 = '';
      p.sources[0].verified_fields.t155_s1_s68_only_claim = true;
      writeJsonAtomic(copyProv, p);
    } else if (spec.mutation === 'clean_skips_checks') {
      const s = readJsonFile(copyScen).data;
      const c = s.triage_branches.clean;
      c.tastecheck_executed = false;
      c.hb6_asset_check_executed = false;
      c.lint_executed = false;
      c.critique_executed = false;
      c.independent_qa_executed = false;
      writeJsonAtomic(copyScen, s);
    } else if (spec.mutation === 'copy_korean_wrapping_hb1_hb4') {
      const s = readJsonFile(copyScen).data;
      const l = s.triage_branches.light;
      l.downstream_states_rerendered = false;
      l.downstream_states_relinted = false;
      l.korean_wrapping_hb1_pass = false;
      l.button_collapse_hb4_pass = false;
      writeJsonAtomic(copyScen, s);
    } else if (spec.mutation === 'vlm_only_asset_deletion') {
      const s = readJsonFile(copyScen).data;
      s.triage_branches.heavy.removals.push({ target: 'cockpit-hero-webp', deleted_by: 'vlm_only', required_content_cleared: false, hb6_protected: true, rule: 'HB6', region: 'cockpit-hero' });
      writeJsonAtomic(copyScen, s);
    } else if (spec.mutation === 'doc_cap_and_step_order_violation') {
      const t = readFileBytesSafe(copySkill).toString('utf8').replace('Icons → Copy', 'Copy → Icons');
      writeTextAtomic(copySkill, `${t}\n<!-- ${'x'.repeat(1500)} -->\n`);
    }
    mutatedHash = sha256File(targetCopy).sha256;
    observed = evaluate();
    restoreAll();
    restoredHash = sha256File(targetCopy).sha256;
    restoredReasons = evaluate();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  const cleanedUp = !fs.existsSync(root);
  const expected = spec.expected_reasons;
  const passed = cleanedUp && cleanReasons.length === 0 && restoredReasons.length === 0 &&
    restoredHash === cleanHash && mutatedHash !== cleanHash &&
    equal([...expected].sort(), [...observed].sort());
  return {
    name: spec.name, passed, isolated_copy_used: true, cleaned_up: cleanedUp, temp_dir: normalizePosix(root),
    clean_sha256: cleanHash, mutated_sha256: mutatedHash, restored_sha256: restoredHash,
    expected_reasons: expected, observed_reasons: observed,
    missing_reasons: expected.filter((r) => !observed.includes(r)),
    unexpected_reasons: observed.filter((r) => !expected.includes(r)),
  };
}

export function runCheck(ctx) {
  const live = {
    fixture: `${ctx.fixtureDir}/scenarios.json`,
    provenance: `${ctx.paths.Q}/provenance.json`,
    attribution: `${ctx.paths.W}/ATTRIBUTION.md`,
    origAttribution: `${ctx.runPaths.restoreDir}/agent/extensions/design-workflow/ATTRIBUTION.md`,
    fSkill: `${ctx.paths.F}/SKILL.md`,
    mob5: `${ctx.paths.F}/references/mobile-craft-v5.md`,
    mob4: `${ctx.paths.F}/references/mobile-craft-v4.md`,
    webChk: `${ctx.paths.F}/references/web-craft-checklist.md`,
    beforeJson: ctx.runPaths.beforeJson,
    rehearsalManifest: `${ctx.paths.J}/rehearsal-manifest.json`,
  };
  const fixture = readJsonFile(live.fixture).data;
  const prov = readJsonFile(live.provenance).data;
  const attrText = readFileBytesSafe(live.attribution).toString('utf8');
  const origAttrText = readFileBytesSafe(live.origAttribution).toString('utf8');
  const beforeJson = readJsonFile(live.beforeJson).data;
  const rehearsalManifest = readJsonFile(live.rehearsalManifest).data;
  const docPaths = {
    'F/SKILL.md': { path: live.fSkill, realDir: path.dirname(live.fSkill) },
    'F/references/mobile-craft-v5.md': { path: live.mob5, realDir: path.dirname(live.mob5) },
    'F/references/web-craft-checklist.md': { path: live.webChk, realDir: path.dirname(live.webChk) },
    'W/ATTRIBUTION.md': { path: live.attribution, realDir: path.dirname(live.attribution) },
  };
  const provReasons = inspectProvenanceAndAttribution(prov, attrText, origAttrText, ctx.runId, fixture.canonical_nine_steps);
  const docs = inspectDocs(docPaths, fixture, beforeJson, rehearsalManifest, ctx.paths.A);
  const branchResults = Object.fromEntries(
    Object.entries(fixture.triage_branches).map(([k, v]) => [k, inspectTriageBranch(v, fixture.canonical_nine_steps)]),
  );
  let cases = [];
  if (ctx.mode === 'happy') {
    cases = [
      { name: 'provenance_and_attribution', passed: provReasons.length === 0, expected_reasons: [], observed_reasons: provReasons },
      { name: 'docs_caps_links_and_platform_authority', passed: docs.reasons.length === 0, expected_reasons: [], observed_reasons: docs.reasons },
      ...Object.entries(branchResults).map(([k, reasons]) => ({
        name: `triage_branch_${k}`, passed: reasons.length === 0, expected_reasons: [], observed_reasons: reasons,
      })),
    ];
  } else {
    cases = fixture.failure_cases.map((spec) => runIsolatedFailure(ctx, spec, fixture, live, origAttrText, beforeJson, rehearsalManifest));
  }
  const allPassed = cases.length > 0 && cases.every((c) => c.passed);
  return {
    status: allPassed ? 'PASS' : 'FAIL',
    input: live,
    executed_commands: [{ argv: ctx.argv, cwd: normalizePosix(process.cwd()), exit_code: allPassed ? 0 : 1 }],
    expected: ctx.mode === 'happy'
      ? { byte_caps: fixture.byte_caps, canonical_nine_steps: fixture.canonical_nine_steps, triage_line: fixture.triage_line, branches: Object.keys(fixture.triage_branches) }
      : { cases: fixture.failure_cases.map((c) => ({ name: c.name, expected_reasons: c.expected_reasons })) },
    observed: {
      measured_docs: docs.measured,
      frozen_v4_status: docs.frozenStatus,
      mobile_v4_untouched: docs.mobileV4Untouched,
      provenance_reasons: provReasons,
      doc_reasons: docs.reasons,
      triage_branches: Object.fromEntries(Object.entries(fixture.triage_branches).map(([k, v]) => [k, { passes_executed: v.passes_executed, citations: v.citations.length, reasons: branchResults[k] }])),
    },
    cases,
    raw_evidence: [live.fixture, live.provenance, live.attribution, live.fSkill, live.mob5, live.mob4, live.webChk, live.beforeJson, live.rehearsalManifest],
    cleanup: ctx.mode === 'happy'
      ? ['no temp dirs created in happy mode']
      : cases.map((c) => ({ path: c.temp_dir, removed: c.cleaned_up })),
  };
}
