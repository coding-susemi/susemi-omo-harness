import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { analyzeProject } from './check-component-consistency.mjs';

const SCRIPT = path.resolve(import.meta.dirname, 'check-component-consistency.mjs');

function makeFixture(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hb8-cc-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body, 'utf8');
  }
  return dir;
}

function runCli(args) {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', timeout: 15000 });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (err) {
    return { exitCode: err.status ?? -1, stdout: err.stdout || '', stderr: err.stderr || '' };
  }
}

test('Compose: catches raw OutlinedTextField search divergence vs sibling HomeDiscoveryBar while ignoring URL dialog input', (t) => {
  const root = makeFixture(t, {
    'app/ui/UiTheme.kt': 'package app.ui\nval Primary = Color(0xFF00E5A0)\n',
    'app/ui/HomeScreen.kt': [
      'package app.ui',
      'import androidx.compose.runtime.Composable',
      '@Composable',
      'private fun HomeDiscoveryBar(onClick: () -> Unit) {',
      '  Surface(shape = CircleShape) { Icon(UiIcons.Search, null); Text("방송 찾기") }',
      '}',
    ].join('\n'),
    'app/ui/BroadcastDiscoveryScreen.kt': [
      'package app.ui',
      'import androidx.compose.runtime.Composable',
      '@Composable fun BroadcastDiscoveryScreen() {',
      '  OutlinedTextField(',
      '    value = searchQuery,',
      '    placeholder = { Text("방송 · 채널 검색") },',
      '    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),',
      '  )',
      '  OutlinedTextField(',
      '    value = url,',
      '    label = { Text("방송 링크") },',
      '    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),',
      '    modifier = Modifier.testTag(UiTestTags.ROOM_URL_INPUT),',
      '  )',
      '}',
    ].join('\n'),
  });

  const res = analyzeProject({ root });
  assert.equal(res.status, 'FAIL');
  assert.equal(res.summary.byRule.CROSS_SCREEN_COMPONENT_DIVERGENCE, 1);
  assert.equal(res.summary.byRule.HARDCODED_COLOR_LITERAL, 0);
  const v = res.violations[0];
  assert.equal(v.hb, 'HB8');
  assert.equal(v.role, 'search-bar');
  assert.equal(v.file, 'app/ui/BroadcastDiscoveryScreen.kt');
  assert.equal(v.line, 4);
  assert.equal(v.referenceComponent, 'HomeDiscoveryBar');
  assert.equal(v.referenceFile, 'app/ui/HomeScreen.kt');
  assert.match(v.remediation, /HomeDiscoveryBar.*app\/ui\/HomeScreen\.kt:4/);
});

test('Compose negative control: shared search bar, shared card, and theme tokens pass with CLI exit 0', (t) => {
  const root = makeFixture(t, {
    'app/ui/UiTheme.kt': 'package app.ui\nval Bg = Color(0xFF10141A)\n',
    'app/ui/SharedSearchBar.kt': '@Composable\nfun SharedSearchBar(q: String) { Surface(shape = CircleShape) { Text(q) } }\n',
    'app/ui/SharedBroadcastCard.kt': '@Composable\nfun SharedBroadcastCard(t: String) { Surface { Text(t) } }\n',
    'app/ui/HomeScreen.kt': '@Composable\nfun HomeScreen() { SharedSearchBar(""); SharedBroadcastCard("Live") }\n',
    'app/ui/ExploreScreen.kt': '@Composable\nfun ExploreScreen() { SharedSearchBar("hi"); SharedBroadcastCard("Explore") }\n',
  });

  const cli = runCli(['--root', root]);
  assert.equal(cli.exitCode, 0);
  const parsed = JSON.parse(cli.stdout);
  assert.equal(parsed.status, 'PASS');
  assert.equal(parsed.summary.totalViolations, 0);
  assert.equal(parsed.summary.sharedComponentsDetected, 2);
});

test('Web/React/HTML: catches raw search input, filter chip, content card, and hardcoded hex while ignoring href anchors', (t) => {
  const root = makeFixture(t, {
    'src/theme/tokens.css': ':root { --brand: #112233; }\n',
    'src/components/SharedSearchBar.tsx': 'export function SharedSearchBar() { return <input type="search" />; }\n',
    'src/components/FilterChip.tsx': 'export const FilterChip = () => <button className="filter-chip" />;\n',
    'src/components/SharedItemCard.tsx': 'export function SharedItemCard() { return <div className="content-card" />; }\n',
    'src/pages/HomePage.tsx': 'export function HomePage() { return <><SharedSearchBar /><FilterChip /><SharedItemCard /></>; }\n',
    'src/pages/ExplorePage.tsx': [
      'export function ExplorePage() {',
      '  return (',
      '    <div>',
      '      <a href="#top">Top</a>',
      '      <input type="search" placeholder="Search streams" />',
      '      <button className="filter-chip">Live</button>',
      '      <div className="content-card" style={{ color: "#ff00aa" }} />',
      '    </div>',
      '  );',
      '}',
    ].join('\n'),
    'src/pages/legacy.html': '<a href="#anchor">A</a>\n<input placeholder="검색" class="bg-[#abcdef]" />\n',
  });

  const res = analyzeProject({ root });
  assert.equal(res.status, 'FAIL');
  const divRoles = res.violations.filter(v => v.rule === 'CROSS_SCREEN_COMPONENT_DIVERGENCE').map(v => `${v.file}:${v.role}`);
  assert.deepEqual(divRoles.sort(), [
    'src/pages/ExplorePage.tsx:content-card',
    'src/pages/ExplorePage.tsx:filter-chip',
    'src/pages/ExplorePage.tsx:search-bar',
    'src/pages/legacy.html:search-bar',
  ]);
  const colorFinds = res.violations.filter(v => v.rule === 'HARDCODED_COLOR_LITERAL').map(v => v.found.toLowerCase());
  assert.deepEqual(colorFinds.sort(), ['#abcdef', '#ff00aa']);
  assert.match(res.violations.find(v => v.found === '#ff00aa').remediation, /src\/theme\/tokens\.css/);
});

test('B1 regression (Web tag isolation): adjacent <input type="search"> followed by <input type="url"> still catches search and ignores url/email', (t) => {
  const root = makeFixture(t, {
    'src/components/SharedSearchBar.tsx': 'export function SharedSearchBar() { return <input type="search" />; }\n',
    'src/pages/ExplorePage.tsx': [
      'export function ExplorePage() {',
      '  return (',
      '    <div>',
      '      <input type="search" placeholder="검색" />',
      '      <input type="url" placeholder="방송 링크" />',
      '      <input type="email" />',
      '    </div>',
      '  );',
      '}',
    ].join('\n'),
    'src/pages/inline.html': '<input type="search" placeholder="찾기" /><input type="url" />\n',
  });

  const res = analyzeProject({ root });
  assert.equal(res.status, 'FAIL');
  assert.equal(res.summary.byRule.CROSS_SCREEN_COMPONENT_DIVERGENCE, 2);
  assert.deepEqual(res.violations.map(v => `${v.file}:${v.line}`).sort(), [
    'src/pages/ExplorePage.tsx:4',
    'src/pages/inline.html:1',
  ]);
});

test('B2 regression (Compose same primitive divergent shape without named ref): fails across 2 screens then passes after extracting SharedSearchBar', (t) => {
  const root = makeFixture(t, {
    'app/ui/HomeScreen.kt': '@Composable fun HomeScreen() { OutlinedTextField(value = searchQuery, shape = CircleShape, onValueChange = {}) }\n',
    'app/ui/ExploreScreen.kt': '@Composable fun ExploreScreen() { OutlinedTextField(value = searchQuery, shape = RoundedCornerShape(4.dp), onValueChange = {}) }\n',
  });
  const before = analyzeProject({ root });
  assert.equal(before.status, 'FAIL');
  assert.equal(before.summary.byRule.CROSS_SCREEN_COMPONENT_DIVERGENCE, 1);
  assert.match(before.violations[0].message, /CircleShape/);
  assert.match(before.violations[0].message, /RoundedCornerShape\(4\.dp\)/);
  assert.match(before.violations[0].remediation, /SharedSearchBar/);

  fs.writeFileSync(path.join(root, 'app/ui/SharedSearchBar.kt'), '@Composable fun SharedSearchBar(q: String) { OutlinedTextField(value = q, shape = CircleShape, onValueChange = {}) }\n', 'utf8');
  fs.writeFileSync(path.join(root, 'app/ui/HomeScreen.kt'), '@Composable fun HomeScreen() { SharedSearchBar(searchQuery) }\n', 'utf8');
  fs.writeFileSync(path.join(root, 'app/ui/ExploreScreen.kt'), '@Composable fun ExploreScreen() { SharedSearchBar(searchQuery) }\n', 'utf8');
  const after = analyzeProject({ root });
  assert.equal(after.status, 'PASS');
  assert.equal(after.summary.totalViolations, 0);
});

test('B2 regression (Web same primitive divergent class + filter-chip/content-card fallback; single-screen raw does not blanket-fail)', (t) => {
  const root = makeFixture(t, {
    'src/pages/HomePage.tsx': [
      'export function HomePage() {',
      '  return (<><input type="search" className="pill-search" /><button className="filter-chip chip-a">A</button><div className="content-card card-a" /></>);',
      '}',
    ].join('\n'),
    'src/pages/ExplorePage.tsx': [
      'export function ExplorePage() {',
      '  return (<><input type="search" className="rect-search" /><button className="filter-chip chip-b">B</button><div className="content-card card-b" /></>);',
      '}',
    ].join('\n'),
  });
  const res = analyzeProject({ root });
  assert.equal(res.status, 'FAIL');
  assert.deepEqual(res.violations.map(v => v.role).sort(), ['content-card', 'filter-chip', 'search-bar']);

  const singleScreen = makeFixture(t, {
    'app/ui/SettingsScreen.kt': '@Composable fun SettingsScreen() { FilterChip(selected = true, onClick = {}); OutlinedTextField(value = url, label = { Text("방송 링크") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri)) }\n',
  });
  assert.equal(analyzeProject({ root: singleScreen }).status, 'PASS');
});

test('Color allowlist: respects brand files, inline hb8-allow-color comments, and --brand-allowlist JSON', (t) => {
  const root = makeFixture(t, {
    'app/ui/UiTheme.kt': 'val Brand = Color(0xFF00AAFF)\n',
    'app/ui/OmoBrandCredit.kt': '@Composable fun OmoBrandCredit() { val c = Color(0xFF141B24) }\n',
    'app/ui/AccountScreen.kt': [
      '@Composable fun AccountScreen() {',
      '  val googleRed = Color(0xFFEA4335) // hb8-allow-color: Google G brand mark',
      '  val googleBlue = Color(0xFF4285F4)',
      '  val stray = Color(0xFF998877)',
      '}',
    ].join('\n'),
    'brand-allowlist.json': JSON.stringify({ hex: ['0xFF4285F4'], files: [] }),
  });

  const cli = runCli(['--root', root, '--brand-allowlist', path.join(root, 'brand-allowlist.json')]);
  assert.equal(cli.exitCode, 1);
  const parsed = JSON.parse(cli.stdout);
  assert.equal(parsed.summary.totalViolations, 1);
  assert.equal(parsed.violations[0].found, '0xFF998877');
});

test('CLI errors cleanly with exit 2 on missing root and exits 0 on --help', () => {
  assert.equal(runCli(['--help']).exitCode, 0);
  const missing = runCli([]);
  assert.equal(missing.exitCode, 2);
  assert.equal(JSON.parse(missing.stderr).error, 'MISSING_ROOT');
});
