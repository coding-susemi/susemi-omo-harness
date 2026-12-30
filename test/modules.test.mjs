import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { REPO_ROOT, flattenBundledItems, loadCatalog } from "../scripts/install.mjs";

const SHA_RE = /^[0-9a-f]{40}$/;
const GITHUB_URL_RE = /^https:\/\/github\.com\/coding-susemi\/[a-z0-9-]+$/;

test("modules.json schema, presets, and uniqueness", () => {
  const catalog = loadCatalog(REPO_ROOT);
  assert.equal(catalog.schemaVersion, 1);
  assert.equal(typeof catalog.presets.full, "string");
  assert.equal(typeof catalog.presets.lite, "string");

  const bundled = flattenBundledItems(catalog);
  assert.ok(bundled.length >= 19, `expected at least 19 bundled items, got ${bundled.length}`);

  const bundledIds = new Set();
  for (const item of bundled) {
    assert.ok(!bundledIds.has(item.id), `duplicate bundled id: ${item.id}`);
    bundledIds.add(item.id);
    assert.ok(fs.existsSync(path.join(REPO_ROOT, item.path)), `missing bundled path: ${item.path}`);
    assert.ok(Array.isArray(item.presets) && item.presets.length > 0, `empty presets on ${item.id}`);
    for (const p of item.presets) {
      assert.ok(p === "full" || p === "lite", `invalid preset ${p} on ${item.id}`);
    }
    assert.equal(typeof item.targetRel, "string");
    assert.ok(item.targetRel.length > 0);
  }

  const moduleIds = new Set();
  for (const mod of catalog.modules) {
    assert.ok(!moduleIds.has(mod.id), `duplicate module id: ${mod.id}`);
    moduleIds.add(mod.id);
    assert.notEqual(mod.id, "omo-app-mods", "omo-app-mods must be omitted");
    assert.ok(mod.displayName.startsWith("OmO "), `displayName must use OmO branding: ${mod.displayName}`);
    assert.ok(Array.isArray(mod.presets) && mod.presets.length > 0);
    assert.ok(Array.isArray(mod.synergiesWith) && mod.synergiesWith.length > 0);
    assert.equal(typeof mod.category, "string");
    assert.equal(typeof mod.summary, "string");

    if (mod.status === "active") {
      assert.match(mod.repo, GITHUB_URL_RE, `unexpected repo URL: ${mod.repo}`);
      assert.match(mod.pinnedSha, SHA_RE, `invalid SHA for ${mod.id}: ${mod.pinnedSha}`);
      assert.ok(mod.branch === "main" || mod.branch === "master", `unexpected branch for ${mod.id}: ${mod.branch}`);
    } else if (mod.id === "subculture-3d-harness") {
      assert.equal(mod.status, "pending_sync_v31a");
    } else {
      assert.fail(`unexpected non-active module: ${mod.id} (${mod.status})`);
    }
  }
});

test("Stage 1 renames reflected and Stage 2 frozen repos carry plannedRename", () => {
  const catalog = loadCatalog(REPO_ROOT);
  const byId = new Map(catalog.modules.map((m) => [m.id, m]));

  assert.equal(byId.get("omo-self-improvement-loop")?.repo, "https://github.com/coding-susemi/omo-self-improvement-loop");
  assert.equal(byId.get("omo-primary-agents")?.repo, "https://github.com/coding-susemi/omo-primary-agents");
  assert.equal(byId.get("omo-dots-reviewer")?.repo, "https://github.com/coding-susemi/omo-dots-reviewer");
  assert.equal(byId.get("omo-early-compaction")?.repo, "https://github.com/coding-susemi/omo-early-compaction");

  assert.equal(byId.get("omo-briefing")?.repo, "https://github.com/coding-susemi/piomo-briefing");
  assert.equal(byId.get("omo-briefing")?.plannedRename, "omo-briefing");

  assert.equal(byId.get("omo-oracle-advisor")?.repo, "https://github.com/coding-susemi/oracle-advisor-mod");
  assert.equal(byId.get("omo-oracle-advisor")?.plannedRename, "omo-oracle-advisor");

  assert.ok(!fs.existsSync(path.join(REPO_ROOT, "skills", "subculture-3d-harness")), "subculture-3d-harness must not be vendored yet");
});
