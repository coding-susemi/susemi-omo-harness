#!/usr/bin/env node
/**
 * gflow-auto-reauth.mjs
 * Runs <USER_HOME>/.local/bin/gflow.exe with automatic 1x headless session renewal
 * (`gflow auth renew`, 0 credits) whenever Flow reports an expired/unverified session.
 *
 * Usage:
 *   node gflow-auto-reauth.mjs <gflow args...>
 * Example:
 *   node gflow-auto-reauth.mjs credits user
 *   node gflow-auto-reauth.mjs auth status
 */
import { spawnSync } from "node:child_process";

const GFLOW_BIN = process.env.GFLOW_BIN || `${(process.env.USERPROFILE || process.env.HOME || "").replace(/\\/g, "/")}/.local/bin/gflow.exe`;
const args = process.argv.slice(2);

if (args.length === 0) {
  console.error("Usage: node gflow-auto-reauth.mjs <gflow args...>");
  process.exit(2);
}

const AUTH_EXPIRED_PATTERNS = [
  /not to the Flow app/i,
  /auth_migrated_fallback_not_signed_in/i,
  /session expired/i,
  /not signed in/i,
  /run gflow auth login/i,
  /unauthenticated/i,
  /cookies.*expired/i,
];

function isAuthExpiredOutput(text) {
  return AUTH_EXPIRED_PATTERNS.some((re) => re.test(text));
}

function runGflow(cmdArgs) {
  const env = { ...process.env, GFLOW_CLI_UPDATE_CHECK: "0" };
  return spawnSync(GFLOW_BIN, cmdArgs, {
    encoding: "utf8",
    env,
    windowsHide: true,
  });
}

function emit(res) {
  if (res.stdout) process.stdout.write(res.stdout);
  if (res.stderr) process.stderr.write(res.stderr);
}

const first = runGflow(args);
const combinedFirst = `${first.stdout || ""}\n${first.stderr || ""}`;
const isAuthSubcmd = args[0] === "auth" && (args[1] === "renew" || args[1] === "login" || args[1] === "logout");

if (first.status !== 0 && !isAuthSubcmd && isAuthExpiredOutput(combinedFirst)) {
  const profileIdx = args.indexOf("--profile");
  const renewArgs = ["auth", "renew"];
  if (profileIdx !== -1 && args[profileIdx + 1]) {
    renewArgs.push("--profile", args[profileIdx + 1]);
  }
  process.stderr.write("[gflow-auto-reauth] Flow session expired; running headless `gflow auth renew` (0 credits)...\n");
  const renew = runGflow(renewArgs);
  if (renew.status !== 0) {
    emit(renew);
    process.stderr.write("[gflow-auto-reauth] Headless renew failed; interactive `gflow auth login --browser chrome` is required.\n");
    process.exit(renew.status ?? 1);
  }
  process.stderr.write("[gflow-auto-reauth] Session renewed; retrying command once...\n");
  const retry = runGflow(args);
  emit(retry);
  process.exit(retry.status ?? 1);
}

emit(first);
process.exit(first.status ?? 1);
