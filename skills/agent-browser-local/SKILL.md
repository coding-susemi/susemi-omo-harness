---
name: agent-browser-local
description: Local wiring for the agent-browser CLI (vercel-labs, pinned 0.45.1) on this Windows PC - launcher, isolated session/namespace, snapshot->@ref->assert->close loop. Use for shell-driven headless checks of local fixtures or public pages without the user's logins; use the browser (omowright) skill for signed-in sites, the user's own browser or a human handoff.
---

# agent-browser on this PC: local wiring

agent-browser is a native Rust CLI that drives a headless Chrome over CDP one shell command at a time.
`snapshot` prints the accessibility tree with `@eN` refs; you act on a ref, then read the page again.
This skill says HOW to run it here. The full command guide matches the installed version and comes from the CLI:
`agent-browser.cmd skills get core` (references: `skills get core --ref commands`).

## Provenance (pinned)

| Item | Value |
|---|---|
| Upstream | https://github.com/vercel-labs/agent-browser (Apache-2.0, `LICENSE` in the package dir) |
| npm package | `agent-browser@0.45.1` (2026-12-28), integrity `sha512-Uqhols+f/lDzeUCIfbqlAFuDg2i0BoPRLruFN+hoXJVsGENUVfB77Cgs0MI5WgtqIw3Jp+dWFqsgsI+MyaM/6Q==` |
| Native binary | `<USER_HOME>\.local\share\agent-browser-harness\node_modules\@agent-browser\cli-win32-x64-msvc\bin\agent-browser.exe`, sha256 `a90d64f8b010b0fcba570b4835ccbf8e5b6ca3b0ac9bc325ecb03fa96b19fa29` |
| Install | `npm install --prefix <USER_HOME>\.local\share\agent-browser-harness agent-browser@0.45.1 --save-exact --ignore-scripts` (local only; keep optional dependency `@agent-browser/cli-win32-x64-msvc@0.45.1` for the native launcher) |
| Browser | system Chrome `C:\Program Files\Google\Chrome\Application\chrome.exe` (pinned in the config); no Chrome for Testing download |
| Launcher | `<USER_HOME>\.local\bin\agent-browser.cmd` (on PATH) |

Command semantics below are summarized from the upstream docs and `skills get core` (Apache-2.0).

## Isolation set by the launcher

The launcher sets two variables unless the caller already set them:

- `AGENT_BROWSER_NAMESPACE=omo-harness`: daemons and state live in `%HOME%\.agent-browser\namespaces\omo-harness\{run,state}`.
  Under OmO, HOME is `<USER_HOME>\.omo-stable-500\home`; in a plain shell it is `<USER_HOME>`.
- `AGENT_BROWSER_CONFIG=<USER_HOME>\.local\share\agent-browser-harness\agent-browser.config.json`: this file replaces config discovery. It pins `executablePath` to the system Chrome and sets `idleTimeout` to `10m`.

Orca bundles its own agent-browser 0.27.0 (`...\Programs\orca\resources\agent-browser-win32-x64.exe`). It keeps `orca-tab-*` files at the top level of `<USER_HOME>\.agent-browser`. Never touch those files, never run `close --all` or `doctor --fix` without the namespace, and never attach to Orca or Chrome ports.

Each launched session gets a fresh temporary profile (`%TEMP%\agent-browser-chrome-<uuid>`), headless on a private Windows desktop, with `--remote-debugging-port=0`. `close` removes the profile, and Windows ends the whole Chrome tree when the daemon exits.

## The loop (verified 2026-11-11)

Pass one named session on every command. The default session is shared with every other agent.

```bat
set S=omo-<task>-<yyyymmdd>
agent-browser.cmd --session %S% --allow-file-access open file:///C:/path/to/fixture.html
agent-browser.cmd --session %S% snapshot -i --json
agent-browser.cmd --session %S% fill @e2 Susemi
agent-browser.cmd --session %S% click @e3
agent-browser.cmd --session %S% get text #result
agent-browser.cmd --session %S% snapshot
agent-browser.cmd --session %S% close
agent-browser.cmd session list --json
```

The last command must confirm that your named session is absent before you finish. The installation smoke returned `{"success":true,"data":{"sessions":[]}}`; other agents may legitimately have their own sessions in the same namespace. Do not close those sessions to make this list empty.

- Use `--allow-file-access` only for `file://` fixtures. Prefer `http(s)://localhost` pages that you serve and stop yourself.
- `snapshot -i --json` gives `data.refs` as `{ "e2": {"role":"textbox","name":"Name"}, ... }`. Pick the ref by role and name, then prefix it with `@`.
- Refs stay valid until the page navigates or changes a lot. Snapshot again before you reuse them.
- Assert with `get text <sel|@ref>`, `get url`, `get title` or a text `snapshot`. Use a screenshot only when the DOM cannot show the state. Save screenshots to a file and never display them in the lead terminal.
- From Git Bash, call `agent-browser.cmd ...` by name; PATH resolves it. From node, use `spawnSync('cmd.exe', ['/d','/c', '<USER_HOME>\\.local\\bin\\agent-browser.cmd', ...args])`.
- Always `close` in a `finally`. A forgotten headless session exits on its own after 10 minutes of idle time.

## When to use this instead of the browser skill

| Need | Use |
|---|---|
| A quick headless check from any shell or subagent: local fixture QA, a public page, text snapshot plus ref click, no logins | **agent-browser-local** |
| Sites the user is signed into, their open tabs, a human handoff (login, CAPTCHA, OTP), an extension popup | `browser` skill, attached engine (omowright) |
| Bot-scored or WAF targets, network interception, QA traces | `browser` skill, owned engine (CloakBrowser) |
| A 403 or WAF host, or an archive snapshot | `ultimate-browsing` |

## Do not

- Do not use `--profile Default` or any `--profile <name>`, `--auto-connect` or `--cdp <port>`. They copy or attach to the user's real Chrome and its cookies.
- Do not save secrets with `auth save` or `state save`.
- Do not run `agent-browser install`. It downloads Chrome for Testing, and the system Chrome is already pinned.
- Do not run `agent-browser upgrade`. It may switch to a global install. To upgrade, reinstall a new exact version into the prefix and update this provenance table.
- Do not run `chrome.exe --version` on Windows. It opens a window in the user's running Chrome. Read the version with `(Get-Item 'C:\Program Files\Google\Chrome\Application\chrome.exe').VersionInfo.ProductVersion` or `agent-browser.cmd doctor --quick --json`.
- The stderr warning `Chrome <ver> is behind the current stable release` is informational. It means the user's Chrome has an update pending.

## Health check

`agent-browser.cmd doctor --quick --json` checks the version, namespace socket and state dirs, Chrome path and version, config validity and active daemons. It skips the launch test, and its auto-clean is limited to the namespace.
