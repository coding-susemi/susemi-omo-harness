import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { REPO_ROOT, scanRepository } from "../scripts/secret-and-pii-scan.mjs";

const SCAN_SCRIPT = path.join(REPO_ROOT, "scripts", "secret-and-pii-scan.mjs");

test("secret-and-pii-scan.mjs reports 0 hits on the actual repository", () => {
  const out = execFileSync(process.execPath, [SCAN_SCRIPT, "--json"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    windowsHide: true
  });
  const report = JSON.parse(out);
  assert.equal(report.hits, 0, `unexpected hits: ${JSON.stringify(report.findings)}`);
  assert.ok(report.scannedFiles >= 600);
});

test("secret-and-pii-scan.mjs blocks injected secrets, personal paths, personal emails, and forbidden files (exit 1)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "susemi-omo-scan-"));
  try {
    const fakeSk = ["sk", "proj", "0123456789abcdefghijklmno"].join("-");
    const fakeGh = ["ghp", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5"].join("_");
    const fakeWinPath = ["C:", "Users", "demo_owner", "secret.txt"].join("\\");
    const fakeEmail = ["private.person99", "gmail.com"].join("@");

    fs.writeFileSync(
      path.join(tmpDir, "leak.txt"),
      [
        `api_key=${fakeSk}`,
        `token=${fakeGh}`,
        `path=${fakeWinPath}`,
        `contact=${fakeEmail}`
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(path.join(tmpDir, "auth.json"), "{}\n", "utf8");
    fs.writeFileSync(path.join(tmpDir, "bridge.secret"), "nope\n", "utf8");
    fs.writeFileSync(path.join(tmpDir, "SKILL.md.bak-20261230"), "backup\n", "utf8");

    let exitCode = 0;
    let payload = null;
    try {
      execFileSync(process.execPath, [SCAN_SCRIPT, "--root", tmpDir, "--no-git", "--json"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        windowsHide: true
      });
    } catch (err) {
      exitCode = err.status;
      payload = JSON.parse(err.stdout);
    }

    assert.equal(exitCode, 1);
    assert.ok(payload.hits >= 7, `expected at least 7 hits, got ${payload.hits}`);
    const rules = new Set(payload.findings.map((f) => f.rule));
    assert.ok(rules.has("openai_or_sk_token"));
    assert.ok(rules.has("github_token"));
    assert.ok(rules.has("windows_user_path"));
    assert.ok(rules.has("personal_email"));
    assert.ok(rules.has("forbidden_auth_file"));
    assert.ok(rules.has("forbidden_bridge_secret"));
    assert.ok(rules.has("forbidden_backup_file"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("secret-and-pii-scan.mjs catches blocked snowflake and personal handle hashes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "susemi-omo-hash-"));
  try {
    const syntheticSnowflake = "987654321012345678";
    const syntheticHandle = "privatehandle99";
    fs.writeFileSync(
      path.join(tmpDir, "sample.md"),
      `owner=${syntheticSnowflake} nick=${syntheticHandle}\n`,
      "utf8"
    );

    const sfHash = crypto.createHash("sha256").update(syntheticSnowflake).digest("hex");
    const handleHash = crypto.createHash("sha256").update(syntheticHandle).digest("hex");

    const report = scanRepository({
      rootDir: tmpDir,
      useGit: false,
      extraSnowflakeHashes: [sfHash],
      extraHandleHashes: [handleHash]
    });

    assert.equal(report.hits, 2);
    const rules = new Set(report.findings.map((f) => f.rule));
    assert.ok(rules.has("blocked_discord_snowflake"));
    assert.ok(rules.has("blocked_personal_handle"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
