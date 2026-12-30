// Bun imports the actual TypeScript SDK, not a test reimplementation. The parent serves each fresh document.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import { ALL_RULES, collectPageSnapshot, detectPage, STYLE_PROPS } from '../../../../../frontend/scripts/detect/index.ts';
import { MeasurementError, preparePageScript } from '../../../../../frontend/scripts/detect/render/renderer.ts';
import { readJsonFile, sha256String, writeJsonAtomic } from '../../lib/io.mjs';

const [origin, mode, out] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || !['happy', 'failure'].includes(mode))
  throw new Error('Invalid local fixture request');
const fixture = import.meta.dir;
const matrix = readJsonFile(`${fixture}/matrix.json`).data;
const failures = readJsonFile(`${fixture}/scenarios.json`).data;
const run = `omo-geometry-${randomUUID()}`;
const commands = [];
const captures = [];
const raw = [];
const cases = [];
const cleanup = [];
const rules = ALL_RULES.filter((rule) => rule.meta.id.startsWith('geometry-v5-'));
const ids = ['geometry-v5-corners', 'geometry-v5-hit', 'geometry-v5-inset', 'geometry-v5-label'];
const script = `(${collectPageSnapshot.toString()})(${JSON.stringify(STYLE_PROPS)},20000)`;

function browser(args, input) {
  const homeDir = process.env.USERPROFILE || process.env.HOME || '';
  const argv = ['cmd.exe', '/d', '/c', `${homeDir}\\.local\\bin\\agent-browser.cmd`, ...args, '--json'];
  const result = spawnSync(argv[0], argv.slice(1), {
    input, encoding: 'utf8', timeout: 20000, maxBuffer: 8_000_000, windowsHide: true,
  });
  commands.push({ argv, cwd: process.cwd(), exit_code: result.status, stdin_sha256: input && sha256String(input) });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`browser ${args.join(' ')}: ${result.stderr} ${result.stdout}`);
  const response = JSON.parse(result.stdout);
  if (!response.success) throw new Error(response.error);
  return response.data;
}
const send = (args, input) => browser(['--session', run, ...args], input);

const renderer = {
  async render(req) {
    const { width, height } = req.viewport;
    send(['set', 'viewport', String(width), String(height)]);
    send(['set', 'media', req.theme]);
    send(['open', req.target.url]);
    const prep = preparePageScript(req);
    const result = send(['eval', '--stdin'], `${prep}.then(() => (${script}))`).result;
    if (result.url !== req.target.url) throw new Error(`Unexpected URL: ${result.url}`);
    const name = `${out}/${mode}-${req.case_id}`;
    const png = `${name}.png`;
    send(['screenshot', png]);
    if (!existsSync(png)) throw new Error('No browser capture');
    const status = result.elements.find((el) => el.selector === '#status');
    const capture = {
      case_id: req.case_id, png, status: status?.text, stress_settled: status?.attributes['data-stress-settled'] === 'true',
      page: result.url, viewport: result.viewport, scriptErrors: result.scriptErrors,
    };
    captures.push(capture);
    writeJsonAtomic(`${name}.json`, { capture, result, preparation: prep });
    raw.push(png, `${name}.json`);
    return result;
  },
  async close() {
    try {
      send(['close']);
    } finally {
      const { sessions } = browser(['session', 'list']);
      const absent = Array.isArray(sessions) && !JSON.stringify(sessions).includes(run);
      cleanup.push({ session: run, absent });
      if (!absent) throw new Error(`Session not closed: ${run}`);
    }
  },
};

async function execute(spec) {
  const requested = spec ? [matrix[0]] : matrix;
  const target = { kind: 'url', url: `${origin}/${spec?.name ?? 'none'}` };
  let receipts;
  let reasons;
  let measurementError = false;
  try {
    const findings = await detectPage(target, {
      cases: requested, renderer, rules, onReceipts: (r) => { receipts = r; },
    });
    reasons = findings.map((f) => f.message);
  } catch (error) {
    if (!(error instanceof MeasurementError)) throw error;
    reasons = [error.message];
    measurementError = true;
  }
  const report = `${out}/${mode}-${spec?.name ?? 'receipts'}.json`;
  writeJsonAtomic(report, { receipts, reasons, measurementError });
  raw.push(report);
  if (!receipts || !equal(receipts.requested, receipts.observed) ||
      !equal(requested, receipts.requested.map(({ case_id, ...row }) => row)) ||
      new Set(receipts.requested.map((row) => row.case_id)).size !== requested.length ||
      receipts.executed.length !== requested.length * ids.length) throw new Error(`Incomplete matrix: ${report}`);
  for (const row of receipts.observed) {
    const executed = receipts.executed.filter((r) => r.case_id === row.case_id);
    const capture = captures.find((c) => c.case_id === row.case_id);
    const issues = executed.flatMap((r) => r.samples.filter((s) => s.status !== 'PASS')
      .map((s) => [r.ruleId, s.reason, s.status]));
    const expectedIssues = spec ? [[spec.rule, spec.reason, spec.exit === 2 ? 'UNMEASURED' : 'FAIL']] : [];
    const sample = (id, selector) => executed.find((r) => r.ruleId === `geometry-v5-${id}`)
      ?.samples.find((s) => s.selector === selector)?.metrics;
    const corner = sample('corners', '#save');
    const svg = sample('hit', '#face')?.probe;
    const label = sample('label', '#save');
    const inset = sample('inset', '#row');
    const passed = equal(executed.map((r) => r.ruleId).sort(), ids) && equal(expectedIssues, issues) &&
      equal(reasons, spec ? [spec.reason] : []) && measurementError === (spec?.exit === 2) &&
      capture.stress_settled === row.stress && capture.status.includes('저장했습니다') === (row.state === 'saved') &&
      corner?.maxDistance === (spec?.name === 'shift' ? 2 : 0) &&
      corner?.outerF === 56 / 1998 && corner?.innerF === 48 / 1998 &&
      svg?.visible.width === 16 && svg.visible.height === 16 && svg.target.width === 48 &&
      svg.visible.x - svg.target.x === 16 && svg.visible.y - svg.target.y === 16 &&
      label?.fragments === 2 && label.lines === 1 && label.centerError <= 1 &&
      (label.scrollWidth > label.clientWidth) === (spec?.name === 'clip') &&
      inset?.left === 16 && inset.right === (spec?.name === 'inset' ? 18 : 16);
    cases.push({
      name: spec?.name ?? row.case_id, case_id: row.case_id, passed, report,
      expected_reasons: spec ? [spec.reason] : [], observed_reasons: reasons,
      issues, measurementError, observed: row, rules: executed.map((r) => r.ruleId),
      isolated_copy_used: capture.page === target.url, metrics: { corner, label, inset, svg },
    });
  }
}

try {
  send(['open', `${origin}/none`]);
  if (mode === 'happy') await execute();
  else for (const spec of failures.filter((entry) => entry.name !== 'disabled')) await execute(spec);
} finally {
  await renderer.close();
  writeJsonAtomic(`${out}/${mode}-browser.json`, { commands, captures, cleanup, cases, raw });
}
