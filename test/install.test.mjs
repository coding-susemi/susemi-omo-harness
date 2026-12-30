import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { REPO_ROOT } from "../scripts/install.mjs";

const INSTALL_SCRIPT = path.join(REPO_ROOT, "scripts", "install.mjs");

function runCli(args) {
  return execFileSync(process.execPath, [INSTALL_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    windowsHide: true
  });
}

test("install.mjs --list reports bundled components and modules", () => {
  const out = runCli(["--list", "--json"]);
  const data = JSON.parse(out);
  assert.equal(data.mode, "list");
  assert.ok(data.bundled.some((b) => b.id === "rule:workflow-routing"));
  assert.ok(data.bundled.some((b) => b.id === "runtime:py-headless"));
  assert.ok(data.bundled.some((b) => b.id === "skill:super-stitch"));
  assert.ok(data.modules.some((m) => m.id === "omo-self-improvement-loop"));
  assert.ok(!data.modules.some((m) => m.id === "omo-app-mods"));
});

test("install.mjs --dry-run does not create files in temp target", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "susemi-omo-dry-"));
  try {
    const out = runCli(["--preset", "lite", "--target", tmpDir, "--dry-run", "--json"]);
    const data = JSON.parse(out);
    assert.equal(data.mode, "dry-run");
    assert.ok(data.created > 0);
    assert.equal(fs.readdirSync(tmpDir).length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("install.mjs --apply installs, creates .bak-<ts> on overwrite, and passes --check with 0 drift", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "susemi-omo-apply-"));
  try {
    const seededRule = path.join(tmpDir, ".omo", "rules", "workflow-routing.md");
    fs.mkdirSync(path.dirname(seededRule), { recursive: true });
    fs.writeFileSync(seededRule, "# stale local rule\n", "utf8");

    const applyOut = runCli([
      "--only",
      "rules,py-headless,template:omo-cmd,skill:delivery-loop-guard",
      "--target",
      tmpDir,
      "--apply",
      "--json"
    ]);
    const applied = JSON.parse(applyOut);
    assert.equal(applied.mode, "apply");
    assert.equal(applied.updated, 1);
    assert.equal(applied.backups.length, 1);
    assert.match(path.basename(applied.backups[0]), /^workflow-routing\.md\.bak-/);
    assert.equal(fs.readFileSync(applied.backups[0], "utf8"), "# stale local rule\n");

    const checkOut = runCli([
      "--only",
      "rules,py-headless,template:omo-cmd,skill:delivery-loop-guard",
      "--target",
      tmpDir,
      "--check",
      "--json"
    ]);
    const checked = JSON.parse(checkOut);
    assert.equal(checked.mode, "check");
    assert.equal(checked.ok, true);
    assert.equal(checked.missing.length, 0);
    assert.equal(checked.drifted.length, 0);
    assert.equal(checked.matched, checked.totalFiles);

    fs.writeFileSync(path.join(tmpDir, "py-headless", "sitecustomize.py"), "# tampered\n", "utf8");
    let driftExit = 0;
    try {
      runCli(["--only", "py-headless", "--target", tmpDir, "--check", "--json"]);
    } catch (err) {
      driftExit = err.status;
      const driftData = JSON.parse(err.stdout);
      assert.equal(driftData.ok, false);
      assert.deepEqual(driftData.drifted, ["py-headless/sitecustomize.py"]);
    }
    assert.equal(driftExit, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("install.mjs --preset full --apply and --check succeeds cleanly on temp target", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "susemi-omo-full-"));
  try {
    const applied = JSON.parse(runCli(["--preset", "full", "--target", tmpDir, "--apply", "--json"]));
    assert.equal(applied.mode, "apply");
    assert.ok(applied.totalFiles >= 600);
    const checked = JSON.parse(runCli(["--preset", "full", "--target", tmpDir, "--check", "--json"]));
    assert.equal(checked.ok, true);
    assert.equal(checked.matched, applied.totalFiles);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
