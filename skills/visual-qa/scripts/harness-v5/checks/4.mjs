import { execFile } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { isDeepStrictEqual as equal, promisify } from 'node:util';
import { readJsonFile, sha256File, sha256String, writeJsonAtomic } from '../lib/io.mjs';

const invoke = promisify(execFile);
const sdk = [
  'types.ts', 'detect.ts', 'lint.ts', 'cli.ts', 'render/renderer.ts', 'render/webview.ts',
  'snapshot/collect.ts', 'snapshot/style-props.ts', 'rules/index.ts', 'rules/layout/geometry-v5.ts',
  'testing/geometry-v5.test.ts',
];

export async function runCheck(ctx) {
  const { paths: { D }, fixtureDir, mode } = ctx;
  fs.mkdirSync(ctx.outDir, { recursive: true });
  const out = fs.mkdtempSync(`${ctx.outDir}/${mode}-`);
  const files = ['control.html', 'matrix.json', 'scenarios.json', 'measure.mjs', 'disabled.json']
    .map((name) => `${fixtureDir}/${name}`);
  const control = fs.readFileSync(files[0], 'utf8');
  const matrix = readJsonFile(files[1]).data;
  const specs = readJsonFile(files[2]).data;
  const input = { fixture: files[0], control_sha256: sha256String(control), detector: D };
  const raw = [...files, ...sdk.map((name) => `${D}/${name}`)];
  const commands = [];
  const cleanup = [];
  const cases = [];
  const observed = { document_hashes: {}, errors: [] };
  const expected = mode === 'happy' ? { matrix, tests: 'bun', rules_per_case: 4 } : { single_faults: specs };
  const run = async (args, name) => {
    const log = `${out}/${name}.json`;
    let result;
    try {
      result = { ...await invoke('bun', args, { cwd: D, windowsHide: true, timeout: 180000, maxBuffer: 8_000_000 }), code: 0 };
    } catch (error) {
      if (!(error instanceof Error && typeof error.code === 'number')) throw error;
      result = error;
    }
    const entry = { argv: ['bun', ...args], cwd: D, exit_code: result.code };
    commands.push(entry);
    writeJsonAtomic(log, { ...entry, stdout: result.stdout, stderr: result.stderr });
    raw.push(log);
    return result;
  };
  const server = createServer((req, res) => {
    const name = req.url.slice(1);
    if (name !== 'none' && !specs.some((s) => s.name === name)) return res.writeHead(404).end();
    const copy = control.replace('data-fault="none"', `data-fault="${name}"`);
    observed.document_hashes[name] = sha256String(copy);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(copy);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    if (mode === 'happy') {
      const tests = await run(['test', 'testing/geometry-v5.test.ts'], 'bun-test');
      const output = tests.stdout + tests.stderr;
      const count = Number(/(\d+) pass\b/.exec(output)?.[1]);
      observed.tests = { passed: count, exit_code: tests.code };
      cases.push({ name: 'geometry-v5.test.ts', passed: tests.code === 0 && count > 0 && /\b0 fail\b/.test(output) });
      const cli = await run(['cli.ts', '--json', '--receipts', '--cases', files[1], '--reflow', `${origin}/none`], 'webview-cli');
      const report = JSON.parse(cli.stderr.trim());
      const expectedRows = matrix.concat([320, 375, 768, 1024, 1440].map((width) =>
        ({ width, height: 800, stress: width === 320, theme: 'system', state: 'default' })));
      observed.webview = { cases: report.observed.length, executions: report.executed.length, exit_code: cli.code };
      cases.push({
        name: 'webview-cli',
        passed: cli.code === 0 && equal(JSON.parse(cli.stdout), []) &&
          equal(expectedRows, report.requested.map(({ case_id, ...conditions }) => conditions)) &&
          equal(report.requested, report.observed) && report.executed.length === expectedRows.length * 4,
      });
    } else {
      const disabled = specs.find((s) => s.name === 'disabled');
      const config = `${out}/isolated-config.json`;
      fs.copyFileSync(files[4], config, fs.constants.COPYFILE_EXCL);
      let cli;
      try {
        cli = await run(['cli.ts', '--json', '--config', config, `${origin}/none`], 'disabled-cli');
      } finally {
        fs.unlinkSync(config);
        cleanup.push({ config, removed: !fs.existsSync(config) });
      }
      const reasons = cli.stderr.trim().split(/\r?\n/).map((s) => s.replace(/^frontend-detect: /, ''));
      cases.push({
        name: disabled.name, measured_exit: cli.code, expected_reasons: [disabled.reason], observed_reasons: reasons,
        passed: cli.code === disabled.exit && reasons.length === 1 && reasons[0] === disabled.reason && !cli.stdout.trim(),
        isolated_copy_used: config !== files[4], config: files[4],
      });
    }
    const driver = await run([files[3], origin, mode, out], 'driver');
    const path = `${out}/${mode}-browser.json`;
    if (fs.existsSync(path)) {
      const browser = readJsonFile(path).data;
      raw.push(path, ...browser.raw);
      commands.push(...browser.commands);
      cleanup.push(...browser.cleanup);
      observed.captures = browser.captures;
      observed.executions = browser.cases.reduce((sum, c) => sum + c.rules.length, 0);
      for (const row of browser.cases) {
        if (mode === 'happy') {
          cases.push(row);
          continue;
        }
        const spec = specs.find((s) => s.name === row.name);
        const cli = await run(['cli.ts', '--json', `${origin}/${row.name}`], `${row.name}-cli`);
        const cliReasons = cli.code === 2 ?
          cli.stderr.trim().split(/\r?\n/).map((s) => s.replace(/^frontend-detect: /, '')) :
          JSON.parse(cli.stdout).map((f) => f.message);
        const hash = observed.document_hashes[row.name];
        cases.push({
          ...row, measured_exit: cli.code, cli_reasons: cliReasons,
          passed: row.passed && cli.code === spec.exit && equal(cliReasons, row.expected_reasons),
          isolated_copy_used: row.isolated_copy_used && Boolean(hash) && hash !== input.control_sha256,
        });
      }
    }
    if (driver.code !== 0) observed.errors.push(`Browser driver: ${driver.stderr}`);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    observed.errors.push(error.message);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    cleanup.push({ origin, stopped: !server.listening });
  }
  const clean = !server.listening && cleanup.some((c) => c.absent) && sha256File(input.fixture).sha256 === input.control_sha256;
  const expectedCount = mode === 'happy' ? matrix.length + 2 : specs.length;
  const matched = mode === 'happy' ? matrix.length === 8 && observed.executions === 32 :
    specs.length === 6 && specs.every((s) => cases.filter((c) => c.name === s.name).length === 1);
  const passed = clean && matched && cases.length === expectedCount && cases.every((c) => c.passed);
  return {
    status: observed.errors.length ? 'INCOMPLETE' : passed ? 'PASS' : 'FAIL',
    input, expected, observed, raw_evidence: raw, executed_commands: commands, cleanup,
    cases: cases.map((c) => ({ ...c, cleaned_up: clean })),
  };
}
