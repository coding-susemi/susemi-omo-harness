import fs from 'node:fs';
import { readFileBytesSafe, readJsonFile, sha256Buffer, sha256String } from './io.mjs';
import { ROOTS, normalizePosix } from './paths.mjs';

function extractSection(text, startHeading, endHeading) {
  const startIdx = text.indexOf(startHeading);
  if (startIdx < 0) throw new Error(`MISSING_TEMPLATE_SECTION:${startHeading}`);
  const endIdx = endHeading ? text.indexOf(endHeading, startIdx + startHeading.length) : text.length;
  const sliceEnd = endIdx < 0 ? text.length : endIdx;
  const startLine = text.slice(0, startIdx).split(/\r?\n/).length;
  const slice = text.slice(startIdx, sliceEnd).trimEnd();
  const endLine = startLine + slice.split(/\r?\n/).length - 1;
  return Object.freeze({ text: slice, linesSpan: `${startLine}-${endLine}` });
}

function statImage(ctrl) {
  const buf = readFileBytesSafe(ctrl.pngPath);
  return Object.freeze({
    id: ctrl.id,
    path: normalizePosix(ctrl.pngPath),
    bytes: buf.length,
    sha256: sha256Buffer(buf),
    dimensions_px: ctrl.dimensionsPx,
  });
}

function makeCaseBlock(ctrl) {
  const meta = ctrl.neutralMetadata;
  return [
    `CASE_ID: ${ctrl.id}`,
    `SURFACE: mobile (${ctrl.archetype}, ${ctrl.surfaceMode})`,
    `VIEWPORT: ${ctrl.viewportDp.width}x${ctrl.viewportDp.height}dp @ ${ctrl.densityScale}x, fontScale=${ctrl.fontScale}, theme=${ctrl.theme}, locale=${ctrl.locale}`,
    `DESCRIPTION: ${meta.surfaceDescription}`,
    `REQUIRED_CONTENT: ${meta.requiredContent.join('; ')}`,
    `CAPTURE_PATH: ${normalizePosix(ctrl.pngPath)} (sha256=${ctrl.pngSha256})`,
  ].join('\n');
}

function buildInjectedDocMeta(filePath, role) {
  const buf = readFileBytesSafe(filePath);
  return Object.freeze({
    path: normalizePosix(filePath),
    role,
    utf8_bytes: buf.length,
    sha256: sha256Buffer(buf),
  });
}

function finalizeRecord(spec) {
  const renderedBytes = Buffer.byteLength(spec.renderedInputText, 'utf8');
  const injectedBytes = spec.injectedDocs.reduce((sum, d) => sum + d.utf8_bytes, 0);
  const rawImageBytes = spec.rawImages.reduce((sum, img) => sum + img.bytes, 0);
  return Object.freeze({
    schema: 'harness-v5-route-before-v1',
    dh_run_id: spec.runId,
    route: spec.route,
    sub_role: spec.subRole,
    call_id: spec.callId,
    v4_rehearsal_task_id: spec.v4TaskId ?? null,
    case_id: spec.caseId,
    scope: spec.scope,
    source_docs: spec.sourceDocs,
    injected_context_docs: spec.injectedDocs,
    rendered_input_text: spec.renderedInputText,
    rendered_input_utf8_bytes: renderedBytes,
    injected_context_utf8_bytes: injectedBytes,
    total_serialized_utf8_bytes: renderedBytes + injectedBytes,
    rendered_input_sha256: sha256String(spec.renderedInputText),
    raw_images: Object.freeze({
      count: spec.rawImages.length,
      total_bytes: rawImageBytes,
      items: spec.rawImages,
    }),
    merged_in_v4: spec.mergedInV4 ?? null,
  });
}

export function buildRoutesBeforeRecords(runId) {
  const tplPath = `${ROOTS.V}/references/qa-pass-templates.md`;
  const rubricPath = `${ROOTS.V}/references/commercial-rubric-v4.md`;
  const higPath = `${ROOTS.V}/references/hig-checklist-a-j.md`;
  const mobileCraftPath = `${ROOTS.F}/references/mobile-craft-v4.md`;
  const vSkillPath = `${ROOTS.V}/SKILL.md`;

  const tplBuf = readFileBytesSafe(tplPath);
  const tplText = tplBuf.toString('utf8');
  const tplSha = sha256Buffer(tplBuf);
  const vSkillBuf = readFileBytesSafe(vSkillPath);
  const vSkillText = vSkillBuf.toString('utf8');
  const vSkillSha = sha256Buffer(vSkillBuf);

  const passASec = extractSection(tplText, '## Pass A —', '## Pass B —');
  const passBSec = extractSection(tplText, '## Pass B —', '## Step 5 —');
  const step5PixelSec = extractSection(tplText, '### 5.1 Pixel-Compare', '### 5.2 Code-Level');
  const step5CodeSec = extractSection(tplText, '### 5.2 Code-Level', '## Synthesized Verdict Report Template');
  const step6Sec = extractSection(vSkillText, '## Step 6 — Before/After Mode', null);

  const manifest = readJsonFile(`${ROOTS.J}/rehearsal-manifest.json`).data;
  const callLog = readJsonFile(`${ROOTS.J}/call-log.json`).data;
  const taskIdMap = new Map();
  for (const entry of callLog.entries) {
    if (entry.kind === 'review') taskIdMap.set(`${entry.control}:${entry.pass}`, entry.task_id);
  }

  const docRubric = buildInjectedDocMeta(rubricPath, 'commercial-rubric-v4');
  const docHig = buildInjectedDocMeta(higPath, 'hig-checklist-a-j');
  const docMobile = buildInjectedDocMeta(mobileCraftPath, 'mobile-craft-v4');

  const records = [];
  for (const ctrl of manifest.controls) {
    const img = statImage(ctrl);
    const caseBlock = makeCaseBlock(ctrl);
    const passARendered = `${passASec.text}\n\n--- FIXED CASE CONTEXT ---\n${caseBlock}\n`;
    records.push(finalizeRecord({
      runId,
      route: 'Pass A',
      subRole: 'pass-a',
      callId: `${runId}:before:pass-a:${ctrl.id}`,
      v4TaskId: taskIdMap.get(`${ctrl.id}:A`) ?? null,
      caseId: ctrl.id,
      scope: Object.freeze({
        surface: 'mobile',
        archetype: ctrl.archetype,
        viewport_dp: ctrl.viewportDp,
        density_scale: ctrl.densityScale,
        font_scale: ctrl.fontScale,
        theme: ctrl.theme,
        hig_section: 'G-J (33 items)',
        rubric: 'commercial-rubric-v4.md',
      }),
      sourceDocs: Object.freeze([Object.freeze({ path: normalizePosix(tplPath), sha256: tplSha, lines_span: passASec.linesSpan })]),
      injectedDocs: Object.freeze([docRubric, docHig, docMobile]),
      renderedInputText: passARendered,
      rawImages: Object.freeze([img]),
    }));

    const passBRendered = `${passBSec.text}\n\n--- FIXED CASE CONTEXT ---\n${caseBlock}\n`;
    records.push(finalizeRecord({
      runId,
      route: 'Pass B',
      subRole: 'pass-b',
      callId: `${runId}:before:pass-b:${ctrl.id}`,
      v4TaskId: taskIdMap.get(`${ctrl.id}:B`) ?? null,
      caseId: ctrl.id,
      scope: Object.freeze({
        surface: 'mobile',
        archetype: ctrl.archetype,
        viewport_dp: ctrl.viewportDp,
        density_scale: ctrl.densityScale,
        font_scale: ctrl.fontScale,
        theme: ctrl.theme,
        hig_section: 'A-F (49 items)',
        rubric: 'commercial-rubric-v4.md',
      }),
      sourceDocs: Object.freeze([Object.freeze({ path: normalizePosix(tplPath), sha256: tplSha, lines_span: passBSec.linesSpan })]),
      injectedDocs: Object.freeze([docRubric, docHig, docMobile]),
      renderedInputText: passBRendered,
      rawImages: Object.freeze([img]),
    }));
  }

  const pos1 = manifest.controls.find((c) => c.id === 'pos1-main-b1');
  const pos1Img = statImage(pos1);
  const pos1Block = makeCaseBlock(pos1);
  records.push(finalizeRecord({
    runId,
    route: 'Step 5',
    subRole: 'step5-pixel',
    callId: `${runId}:before:step5-pixel:${pos1.id}`,
    caseId: pos1.id,
    scope: Object.freeze({ surface: 'mobile', archetype: pos1.archetype, oracle: 'pixel-compare', rubric: 'commercial-rubric-v4.md' }),
    sourceDocs: Object.freeze([Object.freeze({ path: normalizePosix(tplPath), sha256: tplSha, lines_span: step5PixelSec.linesSpan })]),
    injectedDocs: Object.freeze([docRubric]),
    renderedInputText: `${step5PixelSec.text}\n\n--- FIXED CASE CONTEXT ---\n${pos1Block}\n`,
    rawImages: Object.freeze([pos1Img]),
  }));

  records.push(finalizeRecord({
    runId,
    route: 'Step 5',
    subRole: 'step5-code',
    callId: `${runId}:before:step5-code:${pos1.id}`,
    caseId: pos1.id,
    scope: Object.freeze({ surface: 'mobile', archetype: pos1.archetype, oracle: 'code-fidelity', rubric: 'commercial-rubric-v4.md' }),
    sourceDocs: Object.freeze([Object.freeze({ path: normalizePosix(tplPath), sha256: tplSha, lines_span: step5CodeSec.linesSpan })]),
    injectedDocs: Object.freeze([docMobile]),
    renderedInputText: `${step5CodeSec.text}\n\n--- FIXED CASE CONTEXT ---\n${pos1Block}\n`,
    rawImages: Object.freeze([pos1Img]),
  }));

  const neg1 = manifest.controls.find((c) => c.id === 'neg1-offer-coexist');
  const neg2 = manifest.controls.find((c) => c.id === 'neg2-r09v2-spacing');
  const pairImgs = Object.freeze([statImage(neg1), statImage(neg2)]);
  const baRendered = [
    step6Sec.text,
    '',
    '--- EMBEDDED PASS B BEFORE/AFTER DIRECTIVE ---',
    passBSec.text,
    '',
    '--- FIXED BEFORE/AFTER PAIR ---',
    `BEFORE_CASE: ${makeCaseBlock(neg1)}`,
    `AFTER_CASE: ${makeCaseBlock(neg2)}`,
    '',
  ].join('\n');

  records.push(finalizeRecord({
    runId,
    route: 'Before/After',
    subRole: 'before-after-merged-v4',
    callId: `${runId}:before:before-after:${neg1.id}__vs__${neg2.id}`,
    v4TaskId: taskIdMap.get(`${neg2.id}:B`) ?? null,
    caseId: `${neg1.id}__vs__${neg2.id}`,
    scope: Object.freeze({
      surface: 'mobile',
      archetype: neg1.archetype,
      before_case: neg1.id,
      after_case: neg2.id,
      viewport_dp: neg1.viewportDp,
      theme: neg1.theme,
      font_scale: neg1.fontScale,
    }),
    sourceDocs: Object.freeze([
      Object.freeze({ path: normalizePosix(vSkillPath), sha256: vSkillSha, lines_span: step6Sec.linesSpan }),
      Object.freeze({ path: normalizePosix(tplPath), sha256: tplSha, lines_span: passBSec.linesSpan }),
    ]),
    injectedDocs: Object.freeze([docRubric, docHig, docMobile]),
    renderedInputText: baRendered,
    rawImages: pairImgs,
    mergedInV4: Object.freeze({
      parent_route: 'Pass B',
      parent_call_id: `${runId}:before:pass-b:${neg2.id}`,
      step6_only_utf8_bytes: Buffer.byteLength(step6Sec.text, 'utf8'),
      dedupe_note: 'In v4 Before/After pairs are handed to Pass A/B; compare Step 6 + Pass B span and deduplicated total without double-counting.',
    }),
  }));

  return Object.freeze(records);
}

export function writeRoutesBeforeJsonl(filePath, records) {
  const lines = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(filePath, lines, 'utf8');
  return Object.freeze({ count: records.length, bytes: Buffer.byteLength(lines, 'utf8'), sha256: sha256String(lines) });
}
