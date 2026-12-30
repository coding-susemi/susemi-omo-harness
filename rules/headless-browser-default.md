---
alwaysApply: true
---
# Headless Background Browser Default (No Desktop Window Popups)

Agent browser work MUST run in the background (headless) so it never pops windows over the owner's desktop or steals input focus.

## Mandatory Routing Priority

1. **Non-login local/public pages, UI QA, screenshots, HTML verification, and research** (`localhost`, `127.0.0.1`, `file://`, public docs/sites):
   - **1st choice**: `agent-browser-local` (`<USER_HOME>\.local\bin\agent-browser.cmd --session <unique-id> ...`). Runs headless on an isolated private Windows desktop with zero visible windows and zero focus theft. Always `close` your own session when done.
   - **2nd choice**: `browser` (`omowright`) **owned headless engine** with a throwaway temp profile (`omowright.connectPipe({ browserArgs: ["--headless=new", "--no-first-run", "--user-data-dir=<temp>"] })`) or `ultimate-browsing` Tier 1 (`insane-search`) / Tier 1.5 (`Agent-Reach`) / Tier 2a headless.

2. **Signed-in sites (Owner Login Required — Parallel Background Headless Daemon)**:
   - **1st choice (Shared Parallel Headless Daemon — Zero Visible Windows, Multi-Agent Safe)**:
     Use the shared helper at `<USER_HOME>/.local/share/omo-agent-browser/shared-logged-in-browser.mjs` backed by the persistent profile `<USER_HOME>/.omo-agent-chrome-profile`:
     ```js
     const { connectSharedLoggedInBrowser } = await import(
       "file:///<USER_HOME>/.local/share/omo-agent-browser/shared-logged-in-browser.mjs"
     );
     const { openTab, release } = await connectSharedLoggedInBrowser();
     try {
       const page = await openTab("https://example.com");
       // work in your own isolated tab; cookies/logins are shared live across parallel agents
     } finally {
       await release(); // closes ONLY your own tabs & CDP socket; keeps daemon & profile intact for other agents
     }
     ```
   - **CRITICAL GUARDRAILS for `<USER_HOME>/.omo-agent-chrome-profile`**:
     - **NEVER `rmSync` / delete** `<USER_HOME>/.omo-agent-chrome-profile`.
     - **NEVER kill the shared Chrome PID** when releasing your own session; always use `release()` so parallel lanes keep working cleanly.
     - If a target site is not signed in yet (or needs 2FA/CAPTCHA), ask the owner to double-click the Desktop shortcut `에이전트 전용 로그인 크롬` (`<USER_HOME>\.local\bin\omo-agent-login-browser.cmd` — it safely stops only the headless daemon first, opens a visible Chrome window for 1-time login, and after closing it the next agent call auto-restarts the shared headless daemon with the saved session).

3. **Forbidden by default**:
   - Do **NOT** use `connectBrowserSkill()` (the attached BrowserSkill Agent Window inside the owner's live Chrome), headed `connectPipe()` without `--headless`, or `chrome.exe --version` for local QA, screenshots, or public web reading.
   - Even when `ultimate-browsing` Phase 0 mentions "`browser` skill, attached engine", treat that as **fallback-only** on this workstation; route non-login pages to `agent-browser-local` and signed-in pages to `connectSharedLoggedInBrowser()` first.

4. **Allowed exceptions for visible browser windows ONLY when**:
   - The owner explicitly requested opening a page/report visibly on their screen, OR
   - A site strictly cannot use the persistent headless profile (e.g., active live tab handoff / hardware security key / explicit owner fallback approval for `connectBrowserSkill({ focused: false })`).
