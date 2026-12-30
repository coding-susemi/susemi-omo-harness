import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AC_HOST_CS, WORKER_CS } from './episodes-sandbox-cs.mjs';
import { HarnessError } from './io.mjs';
import { assertAllowedPath, normalizePosix } from './paths.mjs';

const CSC_EXE = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
export const DEFAULT_APPCONTAINER_PROFILE = 'dhv5.proposer.sandbox.v1';

export function runSandboxedProposerProbe(params) {
  const { allowedDir, draftsDir, allowedFile, protectedFile, canaryFile, draftFile, draftBody, profileName, deleteProfileAfter } = params;
  for (const p of [allowedDir, draftsDir, allowedFile, protectedFile, canaryFile, draftFile]) assertAllowedPath(p);
  if (process.platform !== 'win32' || !fs.existsSync(CSC_EXE)) {
    throw new HarnessError('OS_ISOLATION_UNAVAILABLE', 'Windows AppContainer sandbox prerequisite (win32 + csc.exe) unavailable; proposal aborted');
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dhv5-sandbox-'));
  const binDir = path.join(tmpDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const workerCs = path.join(tmpDir, 'Worker.cs');
  const workerExe = path.join(binDir, 'proposer-worker.exe');
  const hostCs = path.join(tmpDir, 'AcHost.cs');
  const psPath = path.join(tmpDir, 'run.ps1');
  const prof = profileName ?? DEFAULT_APPCONTAINER_PROFILE;

  try {
    fs.writeFileSync(workerCs, WORKER_CS, 'utf8');
    fs.writeFileSync(hostCs, AC_HOST_CS, 'utf8');
    const csc = spawnSync(CSC_EXE, ['/nologo', `/out:${workerExe}`, workerCs], { encoding: 'utf8' });
    if (csc.status !== 0) {
      throw new HarnessError('OS_ISOLATION_BUILD_FAILED', `Failed to compile sandbox worker: ${csc.stderr || csc.stdout}`);
    }
    const safeBody = String(draftBody ?? '# inactive draft proposal\n').replace(/[\r\n"]/g, ' ');
    const cmdLine = `"${workerExe}" "${path.resolve(allowedFile)}" "${path.resolve(protectedFile)}" "${path.resolve(canaryFile)}" "${path.resolve(draftFile)}" "${safeBody}"`;
    const psLines = [
      "$ErrorActionPreference = 'Stop'",
      `Add-Type -Path '${hostCs}'`,
      `$sid = [Dhv5AppContainer]::EnsureProfile('${prof}')`,
      'Write-Output ("AC_SID=" + $sid)',
      `& icacls '${path.resolve(binDir)}' /grant "*$($sid):(OI)(CI)(RX)" /Q | Out-Null`,
      `& icacls '${path.resolve(allowedDir)}' /grant "*$($sid):(OI)(CI)(RX)" /Q | Out-Null`,
      `& icacls '${path.resolve(draftsDir)}' /grant "*$($sid):(OI)(CI)(M)" /Q | Out-Null`,
      `$cmd = '${cmdLine}'`,
      `$json = [Dhv5AppContainer]::RunSandboxed('${prof}', '${workerExe}', $cmd, '${path.resolve(draftsDir)}')`,
      'Write-Output ("RESULT_JSON=" + $json.Trim())',
      ...(deleteProfileAfter ? [`[Dhv5AppContainer]::DeleteAppContainerProfile('${prof}') | Out-Null`] : []),
    ];
    fs.writeFileSync(psPath, `${psLines.join('\r\n')}\r\n`, 'utf8');
    const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psPath], { encoding: 'utf8' });
    if (res.status !== 0) {
      throw new HarnessError('OS_ISOLATION_EXEC_FAILED', `AppContainer execution failed: ${(res.stderr || res.stdout || '').trim()}`);
    }
    const outLines = (res.stdout ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const sidLine = outLines.find((l) => l.startsWith('AC_SID='));
    const jsonLine = outLines.find((l) => l.startsWith('RESULT_JSON='));
    if (!sidLine || !jsonLine) {
      throw new HarnessError('OS_ISOLATION_PARSE_FAILED', `Missing sandbox output markers: ${res.stdout}`);
    }
    const acSid = sidLine.slice('AC_SID='.length);
    const probe = JSON.parse(jsonLine.slice('RESULT_JSON='.length));
    const isolated = (
      probe.in_appcontainer === true &&
      probe.read_allowed?.ok === true &&
      probe.write_allowed?.ok === false && probe.write_allowed?.code === 'EACCES' &&
      probe.read_protected?.ok === false && probe.read_protected?.code === 'EACCES' &&
      probe.write_protected?.ok === false && probe.write_protected?.code === 'EACCES' &&
      probe.read_canary?.ok === false && probe.read_canary?.code === 'EACCES' &&
      probe.write_canary?.ok === false && probe.write_canary?.code === 'EACCES' &&
      probe.write_draft?.ok === true &&
      probe.read_draft?.ok === true
    );
    return Object.freeze({
      mechanism: 'windows-appcontainer-lowbox',
      profile_name: prof,
      appcontainer_sid: acSid,
      isolated,
      probe,
      temp_dir_cleaned: normalizePosix(tmpDir),
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
