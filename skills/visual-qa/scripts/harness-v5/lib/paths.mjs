import fs from 'node:fs';
import path from 'node:path';

const HOME = (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/');
const A = `${HOME}/.omo-stable-500/home/.omo/agent`;
const W = `${A}/extensions/design-workflow`;
const V = `${A}/skills/visual-qa`;
const F = `${A}/skills/frontend`;
const S = `${A}/skills/super-stitch`;
const L = `${A}/skills/delivery-loop-guard`;
const D = `${F}/scripts/detect`;
const P = `${HOME}/orca/projects`;
const WS = `${P}/기타 작업`;
const J = `${WS}/.omo/evidence/design-harness-v4/rehearsal`;
const E = `${A}/design-harness-evolution`;
const H = `${V}/scripts/harness-v5`;
const EV5 = `${WS}/.omo/evidence/design-harness-v5`;

export const ROOTS = Object.freeze({ A, W, V, F, S, L, D, P, WS, J, E, H, EV5 });

export const REFUSED_MEMORY_ROOT = `${HOME}/.omo-stable-500/home/.omo/memory`;

export const EXPECTED_GATES = Object.freeze({
  B1: 51973,
  B2: 134714,
  L: 2976,
});

export const B1_SLOTS = Object.freeze([
  Object.freeze({ id: 'workflow', relFromA: 'extensions/design-workflow/WORKFLOW.md', expectedBeforeBytes: 7680, plannedAfterCeilingBytes: 7300 }),
  Object.freeze({ id: 'visual-qa', relFromA: 'skills/visual-qa/SKILL.md', expectedBeforeBytes: 14072, plannedAfterCeilingBytes: 13400 }),
  Object.freeze({ id: 'frontend', relFromA: 'skills/frontend/SKILL.md', expectedBeforeBytes: 20513, plannedAfterCeilingBytes: 19500 }),
  Object.freeze({ id: 'super-stitch', relFromA: 'skills/super-stitch/SKILL.md', expectedBeforeBytes: 9708, plannedAfterCeilingBytes: 9300 }),
]);

export const B2_EXTRA_SLOTS = Object.freeze([
  Object.freeze({ id: 'attribution', relFromA: 'extensions/design-workflow/ATTRIBUTION.md', expectedBeforeBytes: 4246, plannedAfterCeilingBytes: 4246, plannedV5RelFromA: null }),
  Object.freeze({ id: 'commercial-rubric', relFromA: 'skills/visual-qa/references/commercial-rubric-v4.md', expectedBeforeBytes: 9578, plannedAfterCeilingBytes: 9300, plannedV5RelFromA: ['skills/visual-qa/references/commercial-rubric-v5.md'] }),
  Object.freeze({ id: 'hig-checklist', relFromA: 'skills/visual-qa/references/hig-checklist-a-j.md', expectedBeforeBytes: 15273, plannedAfterCeilingBytes: 14900, plannedV5RelFromA: ['skills/visual-qa/references/hig-checklist-v5.md'] }),
  Object.freeze({ id: 'qa-pass-templates', relFromA: 'skills/visual-qa/references/qa-pass-templates.md', expectedBeforeBytes: 13363, plannedAfterCeilingBytes: 13200, plannedV5RelFromA: ['skills/visual-qa/references/qa-pass-templates-v5.md', 'skills/visual-qa/references/oracle-receipt-v5.md'] }),
  Object.freeze({ id: 'behaviour-evidence', relFromA: 'skills/visual-qa/references/behaviour-evidence.md', expectedBeforeBytes: 9614, plannedAfterCeilingBytes: 9614, plannedV5RelFromA: null }),
  Object.freeze({ id: 'browser-setup', relFromA: 'skills/visual-qa/references/browser-setup.md', expectedBeforeBytes: 5838, plannedAfterCeilingBytes: 5838, plannedV5RelFromA: null }),
  Object.freeze({ id: 'mobile-craft', relFromA: 'skills/frontend/references/mobile-craft-v4.md', expectedBeforeBytes: 10033, plannedAfterCeilingBytes: 9800, plannedV5RelFromA: ['skills/frontend/references/mobile-craft-v5.md'] }),
  Object.freeze({ id: 'web-craft-checklist', relFromA: 'skills/frontend/references/web-craft-checklist.md', expectedBeforeBytes: 8365, plannedAfterCeilingBytes: 7871, plannedV5RelFromA: null }),
  Object.freeze({ id: 'stitch-guardrails', relFromA: 'skills/super-stitch/references/stitch-guardrails-v4.md', expectedBeforeBytes: 6431, plannedAfterCeilingBytes: 6431, plannedV5RelFromA: null }),
]);

export const L_SLOT = Object.freeze({
  id: 'delivery-loop-guard',
  relFromA: 'skills/delivery-loop-guard/SKILL.md',
  expectedBeforeBytes: 2976,
  plannedAfterCeilingBytes: 2976,
});

export const V4_FROZEN_REPLAY_SLOTS = Object.freeze([
  Object.freeze({ manifestKey: 'rubricSha256', rubricFileKey: 'commercialRubric', relFromA: 'skills/visual-qa/references/commercial-rubric-v4.md' }),
  Object.freeze({ manifestKey: 'higSha256', rubricFileKey: 'higChecklist', relFromA: 'skills/visual-qa/references/hig-checklist-a-j.md' }),
  Object.freeze({ manifestKey: 'qaPassTemplatesSha256', rubricFileKey: 'qaPassTemplates', relFromA: 'skills/visual-qa/references/qa-pass-templates.md' }),
]);

export const IN_SCOPE_DETECT_REL_FILES = Object.freeze([
  'skills/frontend/scripts/detect/types.ts',
  'skills/frontend/scripts/detect/detect.ts',
  'skills/frontend/scripts/detect/lint.ts',
  'skills/frontend/scripts/detect/cli.ts',
  'skills/frontend/scripts/detect/render/renderer.ts',
  'skills/frontend/scripts/detect/render/webview.ts',
  'skills/frontend/scripts/detect/snapshot/collect.ts',
  'skills/frontend/scripts/detect/snapshot/style-props.ts',
  'skills/frontend/scripts/detect/rules/index.ts',
]);

export const DISK_HYGIENE_BACKUP_RELS = Object.freeze([
  'skills/visual-qa/SKILL.md.bak-20261222',
  'extensions/design-workflow/ATTRIBUTION.md.bak-jakub-scale-20261110',
  'extensions/design-workflow/WORKFLOW.md.bak-20261222',
  'extensions/design-workflow/WORKFLOW.md.bak-jakub-scale-20261110',
]);

export const ANDROID_APP_TARGETS = Object.freeze([
  Object.freeze({ app: 'ev-exhaust-android', testDirRel: 'app/src/test/java/com/evexhaust/android/ui' }),
  Object.freeze({ app: 'delivery-copilot-android', testDirRel: 'app/src/test/kotlin/com/deliverycopilot/app' }),
  Object.freeze({ app: 'voice-live-chat-android', testDirRel: 'app/src/test/java/com/voicelivechat/android/ui' }),
]);

export const ABSENT_NEW_V5_PATHS = Object.freeze([
  `${V}/references/commercial-rubric-v5.md`,
  `${V}/references/hig-checklist-v5.md`,
  `${V}/references/qa-pass-templates-v5.md`,
  `${V}/references/oracle-receipt-v5.md`,
  `${F}/references/mobile-craft-v5.md`,
  `${D}/rules/layout/geometry-v5.ts`,
  `${D}/testing/geometry-v5.test.ts`,
  `${P}/ev-exhaust-android/app/src/test/java/com/evexhaust/android/ui/GeometryV5Test.kt`,
  `${P}/delivery-copilot-android/app/src/test/kotlin/com/deliverycopilot/app/GeometryV5Test.kt`,
  `${P}/voice-live-chat-android/app/src/test/java/com/voicelivechat/android/ui/GeometryV5Test.kt`,
  `${E}/active.json`,
  `${E}/critique_episodes.jsonl`,
  `${E}/png-manifest.jsonl`,
  `${H}/contracts/expected-v5.json`,
  `${H}/contracts/executors.json`,
]);

export const FORBIDDEN_EXTERNAL_SKILL_NAMES = Object.freeze([
  'unslop',
  'hallmark',
  'impeccable',
  'dimensional-drawing',
  'awesome-design-md',
]);

export const REQUIRED_ROUTES = Object.freeze(['Pass A', 'Pass B', 'Step 5', 'Before/After']);

const RUN_ID_RE = /^[A-Za-z0-9._-]+$/;

export function normalizePosix(p) {
  return path.resolve(p).replace(/\\/g, '/');
}

export function assertAllowedPath(targetPath) {
  const normalized = normalizePosix(targetPath).toLowerCase();
  const refused = normalizePosix(REFUSED_MEMORY_ROOT).toLowerCase();
  if (normalized === refused || normalized.startsWith(`${refused}/`)) {
    throw new Error(`REFUSED_PATH_ACCESS_FORBIDDEN:${targetPath}`);
  }
}

export function assertSafeRunId(runId) {
  if (typeof runId !== 'string' || !RUN_ID_RE.test(runId)) {
    throw new Error(`INVALID_DH_RUN_ID:${String(runId)}`);
  }
  return runId;
}

export function resolveRunId(explicitRunId) {
  if (explicitRunId) return assertSafeRunId(explicitRunId);
  if (process.env.DH_RUN_ID) return assertSafeRunId(process.env.DH_RUN_ID);
  const pinnedPath = `${H}/run-id.json`;
  if (fs.existsSync(pinnedPath)) {
    const parsed = JSON.parse(fs.readFileSync(pinnedPath, 'utf8'));
    if (parsed && typeof parsed.dh_run_id === 'string') {
      return assertSafeRunId(parsed.dh_run_id);
    }
  }
  throw new Error('MISSING_DH_RUN_ID: set DH_RUN_ID, pass --run, or pin H/run-id.json');
}

export function getRunPaths(runId, baseE = E) {
  const safeId = assertSafeRunId(runId);
  const Q = `${baseE}/runs/${safeId}`;
  return Object.freeze({
    runId: safeId,
    Q,
    beforeJson: `${Q}/before.json`,
    routesBeforeJsonl: `${Q}/routes-before.jsonl`,
    restoreDir: `${Q}/restore`,
    restoreManifest: `${Q}/restore/manifest.json`,
    v4RehearsalJson: `${Q}/v4-validate-rehearsal.json`,
  });
}
