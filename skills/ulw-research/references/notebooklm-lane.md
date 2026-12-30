# NotebookLM secondary lane - lane contract

This file is the decision-complete contract for the local NotebookLM lane of the
`ulw-research` skill. Read it at startup, and read §§9–9b again before Phase 6.
It is a delta against the bundled skill: the bundled `SKILL.md` and every file under
`references/` keep their authority. Where this contract and an upstream rule disagree,
the upstream rule wins and the lane is disabled for the affected action.

The lane talks to Google NotebookLM through the installed `nlm` CLI only. It never
uses the MCP server, legacy NotebookLM skills or interactive browser automation.
Use the run's topic notebook (§3.1) or an explicitly authorized existing notebook.

## 0. What this lane is and is not

| The lane is | The lane is not |
| --- | --- |
| Default deep web discovery, compact follow-up and verified report archival. | A source of record: an answer is a lead, never evidence. |
| A presentation-only converter: a verified synthesis can become audio, video, slides, a report, an infographic, a quiz, a flashcard set, a data table, or a mind map. | A replacement for Phase 4 execution, the Phase 4b claim gate, Phase 5 synthesis, or the Phase 6 delivery gates. |
| A local overlay installed beside the bundle, verified by `check-overlay` before use. | A patch to the bundled skill, a second copy of its rules, or a place to restate them. |
| Fail-closed on uploads and completed-report admission; failed runs may retain partial research. | A primary source, an independent observation group, or a writer of `fact-ledger.json`, `outcome.json`, or a fidelity record. |
| Opt-in for artifact conversion through `brief.md`. | A browser automation path, a login flow, or a notebook manager. |

Nothing below weakens Phase 4, Phase 4b, Phase 5, or Phase 6. If an instruction in
this file reads like a relaxation, apply the upstream reference instead.

### 0.1 Worker start and report admission

For a dedicated ULW research worker/window, save the exact payload to be sent and
run `node "$SKILL_DIR/scripts/notebooklm-run-gates.mjs" check-worker "$PROMPT_FILE"`.
The payload starts like this (no title, greeting, or code fence before line 1):

```text
/skill:ulw-research
Read <brief path> and execute it. Use the managed NotebookLM lane and deliver its run and depth receipts.
```

Submit those exact bytes as the initial prompt, not as the contents of a file the
worker is merely told to read. If the check fails, record its `worker_skill_missing`
failure in the dispatch journal and do not launch that payload. After dispatch,
confirm the activation marker in the worker's actual run before accepting its work;
otherwise record a failed launch. This is a policy for dedicated research workers,
not an instruction to turn each upstream verifier or recon child into a new lead. When the research brief involves web/SPA sources, pass `load_skills: ["browser", "agent-browser-local", "ultimate-browsing"]` on spawned `task` lanes (and name the matching `SKILL.md` paths in `team_create` member briefs) with 3-tier routing: public SPAs -> `agent-browser-local`, 403/WAF -> `ultimate-browsing`, login-gated pages -> `browser` attached (`bsk`).

**Default managed run.** Stage 1 starts at activation (§3). Stage 2 requires a
confirmed completed deep/web import (§5b) and a subsequent successful unscoped
`query` (§5) on the same notebook. The strict state is named `query_only` because
there are no corpus uploads, not because a query alone suffices. Keep `sources[]`
empty and avoid Studio and ingest events in this session. Use a separate session
for §9; even a Studio upload can invalidate the default preparation.

**Explicit legacy paths only (both gates unmarked).** For an original-corpus
assignment use an existing named notebook. Stage only screened,
authorized original source documents or faithful extracts, not a report, a
bibliography, a generated summary or a synthetic rollup. No direct `nlm` writes.
Before `ingest`, write `notebooklm-corpus.json` in the session directory, an array
of `{ "path": "corpus/original.txt", "sha256": "<SHA-256 of input>", "origin":
"<original source locator>" }`. The reviewer must confirm the inventory describes
the actual originals; filename or checksum alone cannot establish provenance.
Use the same relative paths for the ingest inputs. If this run attempts an
upload, run `query --source-id S<n>` on a confirmed upload; an unscoped query or
an older source already in the notebook is not sufficient. Ask for an exact original sentence
quoted verbatim, then independently corroborate its meaning. Finish the grounded
asks before preparation: changing admitted query or upload evidence invalidates
the preparation receipt.
When the inventory exists, `ingest` refuses unlisted or changed files (except the
separately verified Studio copy). Without an inventory, legacy ingest tools are
still callable, but their receipts cannot by themselves clear report admission.

If the task uses only existing notebook sources, do not ingest anything.
After the authenticated probe, use the managed `query` without `--source-id`.
The lane lists that notebook's sources before asking and records a digest and
count from the list, without retaining its titles or URLs in the receipt.
The gate checks the notebook ID, positive source count, successful query
receipt, and the absence of any upload attempt in the lane ledger. An empty
list, failed query, or missing/changed receipt does not clear preparation.
The query-only path proves lane participation, not claim provenance: do not
use `[NLM:…]` traces for it or count its answer toward the depth floor.

Only unmarked preparation accepts a confirmed `research_imported` receipt
(§5b) alone. Discovered sources stay leads: they are not
A/B snapshots, they add no `[NLM:…]` traces, and every claim still needs the
independent depth receipts below.

**Before drafting:** select a new report path in an existing directory (§9b).

```
node "$SKILL_DIR/scripts/notebooklm-run-gates.mjs" prepare-report --policy deep-web-v2 "$SESSION_DIR" "$REPORT_PATH"
```

Exit 0 exclusively creates `notebooklm-report-ready.json` before the report exists.
It binds the canonical path and policy to the combined `groundingSha256` or a
documented skip. Do not omit the policy to bypass missing evidence. Only the
legacy workflows above use `grounded`, standalone `query_only` or `research_imported`.
Missing evidence is a hard failure. If the active path cannot complete, document the
concrete reason and attempted steps in `notebooklm-skip.json`, e.g.
`{"reason":"owner_opt_out","detail":"The owner specified notebooklm: off."}`.
Other `SKIP_REASONS`: `research_start_failed`, `research_import_failed`,
`no_eligible_sources`, `overlay_drift`, `overlay_not_installed`, `nlm_missing`,
`nlm_unauthenticated`, `nlm_reauth_required`, `nlm_not_executable`, `no_document_axis`,
`artifact_not_requested`, `no_notebook_id`, `invalid_notebook`, `upload_failed`, and
`grounded_query_failed`. The worker writes this file, not `probe`. A valid skip
takes precedence under ordinary `deep-web-v2`; never leave a stale skip in a new run.
The one-use post-import reattachment in §5a rejects skips instead of falling back.
With a nonempty single-line `detail` and recognized `reason`,
`prepare-report` binds `notebooklm-report-ready.json` (`state: "skipped"`, hashed to
`notebooklm-skip.json`) without blocking on an interactive paste token. Disclose
`skipped: <reason>` in visible report text and pass the same `T0-T4` / A-B depth floor.
`SYNTHESIS.verified.md` for a requested Studio artifact is presentation-only
under §9 and never counts toward this gate.

**Before delivery:** after upstream `fact fill` run on the exact rendered Markdown:

```
node "$SKILL_DIR/scripts/notebooklm-run-gates.mjs" check-report --policy deep-web-v2 "$SESSION_DIR" "$REPORT_PATH"
```

This supplements all upstream gates. It rechecks the prepared policy and bindings,
invalidates prior PASS before verification and atomically writes
`notebooklm-check-report.json` on success (§10). After a confirmed §5a archive,
rechecking is read-only and compares the existing PASS. Only then proceed to Stage 3
for a non-skipped default run (§9b). Save the receipt in the
run journal; recheck if the deliverable changes. A missing or nonzero gate blocks
completed delivery. Put `research-depth.json` in the session directory:

```json
{
  "sources": [
    {"id":"S4","locator":"original-a#L15","group":"publisher-a","grade":"A","t_grade":"T2"},
    {"id":"S5","locator":"measurement-b#L7","group":"publisher-b","grade":"A","t_grade":"T0"}
  ],
  "sections": [{"heading":"Findings","author":"lead","verifier":"critic-1","receipt":"verify-findings.md","claims":["C1"]}],
  "claims": [{"id":"C1","status":"verified","sources":["S4","S5"],"reproduce":"node ./checks/reproduce-c1.mjs",
    "citations":[{"source":"S4","pointer_valid":true,"support":"supports"},{"source":"S5","pointer_valid":true,"support":"supports"}]}]
}
```

This fragment shows one pair, not a complete source inventory. Declare `t_grade`
(T0–T4) separately from `grade`. Under `deep-web-v2`, even on a skip, both
supports must be T0-T2; ungraded, T3 and T4 entries cannot support or ground
numbers. Match numeric tokens in eligible cited text at token boundaries, not
substrings. Only unmarked legacy receipts retain the older numeric rule (at
least one T0-T2 if trust grades are declared) and A/B eligibility without this
trust filter.

Use the exact `##` headings for substantive sections. Only `Sources`, `References`,
`출처`, and `참고문헌` are treated as standalone bibliography headings. Label
every material claim in the Markdown with `[C<n>]`; list it in that section and
cross-reference the upstream claim ledger. Each substantive section and each
verified claim require at least two independent A/B snapshots with distinct
locators, origin groups and captured bytes. Cite both sources on every verified
claim line using `[S<n>]` or `[Source n]`. Grades: **A**
= original record or direct reproducible measurement, **B** = independent
analysis with traceable methods, **C** = uncorroborated or indirect; C never
counts toward the two. Mirrors and restatements inherit the origin group.
A-grade snapshots use upstream `--provenance primary`. Sections with only
unverified material do not meet the minimum.
The report must also contain at least 15 different registered `[S<n>]` IDs
across visible text and the bibliography; repetitions do not add to the count,
and zero-padding does not create another ID (`[S04]` is `[S4]`).
For this count, literal inline citation labels such as `` `[S4][S5]` `` count;
fenced examples, comments, and inline code that is not a citation label do not.
`check-sources REPORT` is a read-only count for an archived Markdown report when
the session receipts are unavailable. It checks markers, not registration or
the other delivery requirements, and does not stand in for `check-report`.

For each claim, `citations` optionally records separate reviewer judgments:
`pointer_valid` is a boolean for whether the link/ID resolves to the intended
source; `support` is `supports`, `partial`, `does_not_support`, or `unverified`.
If supplied, record one assessment per listed source. Only entries with
`pointer_valid: true` and `support: "supports"` can support a verified claim.
Legacy claims can omit `citations` and still use the existing independent
snapshot and review checks. The gate validates the record; it does not browse
links or judge what the original text means on its own.

NotebookLM, generated summaries, and copies cannot count as independent sources.
For each `unverified` row, include a `reason`, and use `[C<n>] [미검증]` or
`[C<n>] [UNVERIFIED]` in the report; do not present it as a conclusion. Every
claim has a concrete `reproduce` command to retrieve or replay its evidence (or
retry an unresolved check), with input/version/working directory captured by
the verification record. Each section's distinct verifier must write a nonempty
session-relative receipt that names the claims reviewed, commands executed,
outputs, and verdict. If a reviewer is unavailable, preserve a partial artifact
but do not claim the depth gate passed. Automation checks receipt presence and
bindings; the independent verifier checks evidence quality and claim coverage.

Only for an upload-grounded report, add a claim field such as
`"notebooklm":[{"query":"Q1","upload":"S1","line":15,"source":"S4","quote":"The original sentence."}]`.
For at least one verified claim in that report, put the original quotation
and `[NLM:Q1:S1:L15]` on the same rendered Markdown line as its claim and source
citations. `S1:L15` denotes line 15 in the uploaded text, not the query output;
`S4` denotes the separately captured primary original. Put the quotation in the
source Markdown via the upstream fact-ledger quotation placeholder, never as a
typed quote. The gate checks that the sentence is in the admissible query answer,
the uploaded line, the cited primary snapshot and the rendered report. The trace
records how the sentence was located; only the independently checked original
and corroboration support the claim. NotebookLM itself still counts as zero sources.

## 1. Gate 0 - overlay integrity

Run this once, before any other lane action:

```
node "$SKILL_DIR/scripts/notebooklm-lane.mjs" check-overlay
```

`$SKILL_DIR` is the skill directory that contains `SKILL.md`. The check reads the
overlay marker in that directory; it has no project dependency and no network call.

| Exit | Meaning | Lane state |
| --- | --- | --- |
| 0 | Overlay files match the marker and the upstream manifest. | Enabled; continue to section 2. |
| 2 | Upstream drift: the bundle changed under the installed overlay. | Disabled for the run. Record one line `skipped: overlay_drift`. |
| 3 | Overlay or local drift: a generated file no longer matches its marker hash, or a local file appeared. | Disabled for the run. Record one line `skipped: overlay_drift`. |
| 4 | Not installed: the marker is missing. | Disabled for the run. Record one line `skipped: overlay_not_installed`. |

Any non-zero exit means zero `nlm` calls in this run: no probe, no upload, no query,
no generation. Record the reason in the journal. Upstream work may continue as
partial research; §0.1 still controls whether delivery can pass.

The checker cannot vouch for itself. Before trusting exit 0, the addendum in
`SKILL.md` compares `scripts/notebooklm-lane.mjs`, `scripts/overlay-lib.mjs` and
`scripts/notebooklm-run-gates.mjs` against
the hashes recorded in the marker, and a mismatch is treated as `overlay_drift` with
zero `nlm` calls. If the checker cannot start at all (missing file or an unloadable
import), record one skip line and continue with zero `nlm` calls - never retry it in a
loop, and never work around it by calling `nlm` directly.

Gate 0 is a gate, not a probe: it never contacts NotebookLM, and a passing exit 0 does
not imply the lane is authenticated (section 2 decides that).

## 2. Capability probe

The probe answers three questions in order: is there a usable CLI, is its version the
pinned one, and is the owner profile authenticated right now. It is the only place the
lane learns auth state, and it is sandboxed so that learning it cannot modify the
owner's real profile.

### 2.1 CLI presence

Resolve the executable in this order: `--nlm <path>`, then the test-only
`NOTEBOOKLM_LANE_NLM`, then `nlm.exe` on `PATH`. A selection that is bad or that fails
to start never falls back to the real CLI. A `.cmd`-only install makes `probe` skip the
child, record `nlm_not_executable` as its skip reason, and still exit 0; the lane is
then unavailable for remote work.

Version is read from the installed `notebooklm_mcp_cli-*.dist-info/METADATA`, never
from `nlm --version` (that runs an update check that can write a cache). The pin is
`0.5.26`. Any other version records `degraded/version_unpinned` in the ledger and the
probe continues; the recorded version lets a later output-shape failure be attributed
to it. Do not upgrade anything to fix a mismatch.

### 2.2 Sandboxed auth probe

The probe runs `nlm login --check` under a per-call sandbox:

- Create a fresh directory under `os.tmpdir()`.
- In the managed stable-500 installation, use `<stable-500>/home/.notebooklm-mcp-cli/profiles/default`
  as the source, anchored to the installed overlay path rather than the parent's home.
  An explicit lane `--profile-dir` still takes precedence and names the profile directory itself,
  not the CLI storage root. With any other installation layout, read `auth.default_profile`
  from the owner home's config, defaulting to `default`.
- Copy only the selected profile into `profiles/default/` under a temporary CLI root, and set
  `NOTEBOOKLM_MCP_CLI_PATH` to that root. Only §2.3's refresh uses the real profile.
- Point `HOME`, `USERPROFILE`, `APPDATA`, and `LOCALAPPDATA` at an empty sibling
  directory, so no chrome profile is ever copied and headless Chrome cannot start.
- Drop `NOTEBOOKLM_COOKIES` and every other auth override from the child environment,
  so the probe and the uploads use the same profile.
- Delete the sandbox in `finally`.

The reason for the sandbox is not hygiene alone: `nlm login --check` loads the profile,
makes a real API call (`NotebookLMClient.list_notebooks()`), and on success calls
`AuthManager.save_profile()`, which rewrites `cookies.json` and `metadata.json`. Without
the sandbox, a check would touch the owner's credentials, and a saved chrome profile
could launch headless Chrome. The one exception is the bounded refresh in §2.3: it must
write the selected real credential, so it runs against the real store, and its write is
recorded as expected rather than as contamination.

Record `cli_path_env: NOTEBOOKLM_MCP_CLI_PATH` and
`chrome_guard: no_chrome_profile_in_sandbox` in the probe record. Hash the real profile
directory before and after each call into `profile_sha256_before` and
`profile_sha256_after`; any change records `degraded/auth_probe_side_effects` and
disables the lane for the run.

The probe output and session ledger record the latest `login --check` attempt in
`probe.auth_attempt`: classified reason, source and copy status, temporary CLI root,
child home, and child exit code. The child home is also used for `USERPROFILE`,
`APPDATA`, and `LOCALAPPDATA`. Raw authentication stdout/stderr is never logged.

| `nlm login --check` exit | Auth state |
| --- | --- |
| 0 | `authenticated` |
| 2 or documented nonzero expiry shape | `unauthenticated` |
| anything else | `unknown` |

`authenticated` and `unknown` are not the same: only `authenticated` enables remote
work. When `--notebook <id>` is passed, `nlm notebook get <id> --json` must confirm the
id; otherwise the state is `skipped/invalid_notebook` with no fallback to another id.

Except for §2.3's refresh, every other `nlm` child uses the same per-call sandbox, because ordinary RPC
failures also enter `_try_reload_or_headless_auth`, not only `--check`. This includes
uploads, queries, status polls, and downloads.

### 2.3 Session lifetime, bounded refresh and re-probe rule

`nlm --ai` documents a session lifetime of roughly 20 minutes. A passing probe is a
point-in-time check, not a lease: it does not mean the credential survives the whole
run.

`probe` can exit 0 with `ok: true` even on a skip. Read `probe.state`,
`probe.skip_reason` and `probe.remote_disabled`. On `nlm_unauthenticated` or
`nlm_reauth_required`, surface the stderr `WARNING NotebookLM` banner and
`probe.warning` immediately: tell the owner to run `nlm login` and rerun.
Record the exact skip under §0.1 and visibly disclose `skipped: <reason>`;
continue direct verification, never silent fallback. The ledger's
`auth_refresh_budget.attempted` reserves the one attempt before spawning
(`pending` also consumes it), across probes and commands. `ledger.auth` tracks
the latest sandbox check. A changed real profile during a sandbox call stops
remote work; do not refresh through that guard.

- A probe whose `login --check` reports `unauthenticated` (exit 2 or the documented
  `ClientAuthenticationError`/expiry shape) triggers **exactly one bounded refresh**:
  `nlm auth refresh --profile <name>` against the selected real CLI store, with the real owner
  environment, a closed stdin, and a deadline of 30 s (`--reauth-timeout-ms`, `0`
  disables it). The saved localized browser profile normally supplies the cookies in a
  few seconds, with no human interaction; the lane never opens an interactive browser itself.
- Failed refresh records `probe.auth_refresh` with `attempted: true`, state
  `timeout`, `failed`, `spawn_failed` or `unsupported`, and code
  `nlm_reauth_required`. Interactive prompts may set `hint: interactive_or_browser`;
  the deadline kills a hung process tree. Disable remote work and never retry.
  A probe reports `skipped: nlm_reauth_required`; mid-run auth handling records
  `degraded/auth_expired`. Raw login output is never forwarded or logged.
- A successful refresh is confirmed by one sandboxed `login --check`; only
  `authenticated` resumes remote work, and the event `auth ok reauth_refreshed` is
  recorded. The refresh's profile write is expected: it is recorded as
  `auth_refresh.profile_changed`, not as `auth_probe_side_effects`.
- An ordinary mid-run auth failure handled by the lane allows at most one
  re-probe through the same sandbox. If that re-probe is unauthenticated, the same
  run-wide refresh budget may be used once, followed by one confirmation check.
- A second auth failure after the refresh records `degraded/auth_expired` and disables
  remote work for the rest of the run; the research continues.
- Confirm only a successful refresh; never replay a failed research write or an
  irreversible `source add`.
- **Stage 3 (`archive-report`) automatic re-login rule (owner standing rule 2026-12-19):**
  a NotebookLM session expires after ~20 minutes, so long runs commonly reach Stage 3
  with an expired cookie. On read-only archival preflight/verification calls
  (`notebook get`, `source list`) or a clean-store `nlm_unauthenticated` retry (zero
  archive rows, zero profile side effects), `archive-report` automatically performs
  one bounded `nlm auth refresh --profile <name>` plus one sandboxed `nlm login --check`
  (controlled by `--reauth-timeout-ms`, default 30 s) and resumes archival. Never stop
  and declare a research run complete on session expiry without attempting re-login;
  if headless refresh fails (`nlm_reauth_required`), re-authenticate via `nlm login`
  before retrying the incomplete stage.
  No loop, no periodic check, no background poll.
- `--reauth-timeout-ms 0` keeps the old read-only probe exactly: one `login --check`,
  `skipped: nlm_unauthenticated`, owner runs `nlm login`.

### 2.4 Required top-level commands

The installed `nlm --help` must expose these commands. A missing command makes only its
action unavailable; it never authorizes a different syntax.

| Command | Lane use |
| --- | --- |
| `login` / `auth` | Headless bounded refresh in §2.3 via `nlm auth refresh --profile <name>` (one per run, 30 s deadline); `nlm login --check` for the sandboxed probe. |
| `notebook` | `get <id> --json` to confirm an id; `create <title> --json` only for an explicit `research --create-title`; `query` for section 5. |
| `research` | `start`, `status`, and `import` for section 5b; no other research action is used. |
| `source` | `add <nb> --file <staged> [--title <archive-title>] --wait --wait-timeout <n>`; `list <nb> --json` for binding, existing-source receipts and import reconciliation. |
| `studio` | `status <nb> --json` polling after a create. |
| `download` | `download <type> <nb> --id <id> --output <file>`, with the download names in section 9. |
| `audio`, `video`, `slides`, `report`, `infographic`, `quiz`, `flashcards`, `data-table`, `mindmap` | Per-type `<type> create <nb> --source-ids <id> --confirm`; `data-table` also takes a required positional description. |

## 3. Activation rules

Stage 1 is default-on at `ulw-research` startup. Check the brief for
`notebooklm: off` before any remote work. Otherwise run Gate 0, then
`node "$SKILL_DIR/scripts/notebooklm-lane.mjs" probe --session-dir "$SESSION_DIR" --json`.
Only `probe.state: authenticated` with remote work enabled starts §5b.
Neither a local corpus nor an artifact request is required.

| Condition | Lane state | Recorded once |
| --- | --- | --- |
| `notebooklm: off` | disabled; no probe or remote work | `skipped: owner_opt_out` |
| Gate 0 failed | disabled | `skipped: overlay_drift` (exit 2/3) or `skipped: overlay_not_installed` (exit 4) |
| No usable `nlm.exe` | disabled | `skipped: nlm_missing` |
| Auth unresolved after §2.3 | disabled | `skipped: nlm_unauthenticated` or `skipped: nlm_reauth_required` per warning |
| Authenticated, fresh session | active | `research --create-title` binds the topic |
| Authenticated, authorized existing notebook | active | reuse its confirmed id |
| Existing-only task with no id | disabled | `skipped: no_notebook_id` |

A skip line is one line. It never carries an absolute project path, the notebook id, or
any file content.

### 3.1 Notebook id resolution and binding

Resolve the id with this precedence, every time:

1. `--notebook <id>` or its alias `--notebook-id <id>`
2. `NOTEBOOKLM_NOTEBOOK_ID`
3. `$SESSION_DIR/notebooklm-notebook.json` (its `id` field)

`research --create-title <title>` is the one exception: it creates a notebook, confirms it
with `notebook get`, stores the returned id in `ledger.notebook` and exclusively
creates `$SESSION_DIR/notebooklm-notebook.json` (`{"id":"<id>","source":"created"}`)
before research start. This enables flagless follow-up. Never combine creation
with a notebook flag, an existing binding file (even malformed), a set notebook
environment variable or a bound ledger. No other command creates, deletes or
renames a notebook.

An id that fails `notebook get` is `skipped/invalid_notebook`; there is no fallback to
the next source. Without creation, a missing id for an existing-only task means
`skipped: no_notebook_id`; stop after the probe.

When an id is present, the probe confirms it through `notebook get`, stores it in
`notebooklm-lane.json` as `notebook{id,alias,source}`, and records which of the three
places supplied it. From then on every `ingest`, `query`, and `studio generate`
re-resolves the id with the same precedence and refuses with zero remote calls when the
currently resolved id differs from the stored one. A caller cannot switch notebooks by
setting an environment variable mid-run, and there is no silent fallback to the stored
id.

### 3.2 YouTube sources

YouTube sources use public captions only. Never visual understanding, never audio
understanding, never a transcript the lane reconstructs itself. A video without
captions records `unsupported_youtube_captions` as one line, is skipped as a source,
and never routes to `youtube-analysis` (which starts Chrome). The research continues on
the other sources.

## 4. Upload policy

The policy is fail-closed: a file is uploaded only when every check below allows it.
`nlm source add` is never called for a denied file, and a denial costs only that file -
the ingest moves to the next one.

### 4.1 Roots and deny lists

- Default allow-root is the session directory (`$SESSION_DIR`). `--allow-root <path>`
  adds one more root. A file outside every allow-root is denied `outside_allow_root`.
- Deny globs, matched case-insensitively against the basename:
  `.env*`, `*cookie*`, `*credential*`, `auth.json*`, `*.key`, `*.pem`, `*.pfx`, `*.p12`,
  `id_rsa*`, `id_ed25519*`, `*.kdbx`, `*secret*`, `*token*`, `.git-credentials`,
  `*.npmrc`, `*.pypirc`, `*.ovpn`.
- Deny path prefixes: `~/.ssh`, `~/.aws`, `~/.gnupg`, `<agentDir>/sessions`,
  `<agentDir>/auth.json*`, the memory repo, `~/.notebooklm-mcp-cli`, any `.git/`, and
  any browser profile directory (`*browser_profile*`, `*/User Data/*`,
  `*chrome-profile*`, `*/agent-browser-chrome-*`, `*/youtube-analysis-*`). These deny
  rules outrank `--allow-root`.
- A directory containing `Local State` and a `Default/` subdirectory is a browser
  profile tree; every file under it is denied `profile_tree` regardless of its name.
- Reject symlinks, junctions, hardlinks, and non-regular files before reading.
- A file over 100 MiB is denied unless `--allow-huge` is passed.

### 4.2 Content classification

Classify by content first, then by name. Normalize every text to NFKC before matching.

| Kind | Test | Result |
| --- | --- | --- |
| PDF | Extension `.pdf` or a `%PDF-` magic | Always extract with `pdftotext`; scan the extracted text. Record `content_scan: extracted`, `extractor: pdftotext@4.00`. |
| Other binary | Any NUL byte anywhere, after the PDF branch | Denied `content_unscannable`. |
| Text | No NUL byte anywhere **and** the whole byte sequence decodes strictly as UTF-8 (`new TextDecoder("utf-8", {fatal:true})`) | Scan the text. Record `content_scan: full`. |
| Undecodable text | A non-PDF file that fails the strict UTF-8 decode | Denied `content_unscannable` with reason `not_utf8`. |

The PDF branch is unconditional and comes before the NUL test: a PDF is always
extracted, never classified as "binary". The extractor runs under the same
`--timeout-ms` deadline as any child, with a process-tree kill; a hung extractor denies
`content_unscannable` with `extractor_timeout` and the ingest moves on. A failed or
empty extraction denies `content_unscannable` with no override.

**Only the extracted text is uploaded.** The original PDF is never sent. Stage the
extracted text as `<sha256>.txt` and record the original `origin_path` and
`origin_sha256` in the manifest. The remote never learns a filename that could carry
PII or a secret.

### 4.3 Content denials

Each class is checked on the scanned text and again on the final text handed to
`source add`. A match denies the file with the listed code, regardless of filename.

| Class | What it matches |
| --- | --- |
| `signed_url` | A URL, bare or inside a Markdown link, carrying userinfo or a signature query parameter (`X-Amz-Signature`, `sig`, `token`, `expires`). |
| `cookie_header` | A plaintext `Cookie:` header line, or a copied browser cURL command carrying `-H 'cookie: ...'`. |
| `basic_auth_header` | An `Authorization: Basic ...` header. |
| `cookie_string` | A headerless cookie-pair string: one `NAME=value` line whose name is `SID`, `HSID`, `SSID`, `APISID`, `SAPISID`, `__Secure-*`, or `NID`, or two or more such pairs separated by `;`. |
| `auth_storage` | A harness auth-storage shape: a JSON object mapping provider names to credential objects with a `key` field, or to objects whose `accounts[]` entries carry `key`. |
| `oauth_credentials` | An OAuth credential record: `type: "oauth"` with `access`, `refresh`, `expires`, and no `key`. |
| `auth_metadata` | An auth metadata file: a JSON object carrying both `csrf_token` and `session_id`. |
| `cookie_export` | A browser cookie export: a JSON array whose objects carry `name` and `value` (with or without `domain`), or an object mapping cookie names to values in the shape `save_profile()` writes. An embedded record of either shape inside larger text, including a fenced code block, is detected the same way. |
| `conversation_log` | A harness conversation log: JSONL whose objects carry `session` / `message` / `type` session records, including a copy of `scripts/fixtures/bench-orchestration-local.jsonl`. |

Content regexes (deny `content_secret`):

```
sk-[A-Za-z0-9_-]{20,}
ghp_[A-Za-z0-9]{30,}
github_pat_[A-Za-z0-9_]{20,}
xox[baprs]-[A-Za-z0-9-]{10,}
AKIA[0-9A-Z]{16}
-----BEGIN [A-Z ]*PRIVATE KEY-----
(?i)\b(api[_-]?key|secret|password|passwd|access[_-]?token|client[_-]?secret)\b["']?\s*[:=]\s*["']?\S{8,}
(?i)\bbearer\s+[A-Za-z0-9._-]{20,}
/mcp-[A-Za-z0-9]{8,}
```

PII: `\b\d{6}-?[1-8]\d{6}\b` (a Korean resident registration number shape) denies
`pii_detected` unless `--allow-pii <reason>` is passed; the reason is recorded in the
manifest. `--allow-pii` and `--allow-huge` are the only overrides, and neither overrides
a secret, auth, cookie, or conversation-log denial.

### 4.4 Staging and the write-protection window

After a clean scan, the bytes that were scanned are the bytes that are sent:

1. Copy the exact scanned bytes to `$SESSION_DIR/.notebooklm-stage/<sha256>.txt`. The
   original basename and extension are removed; the installed `add_file()` accepts
   `.txt` but not `.html`, and the extension must not change the bytes.
2. Protect the copy for the whole upload window: a deny-write ACL on the file, deny
   delete and rename ACEs on `.notebooklm-stage` itself (Windows separates file write
   from directory delete/rename rights), and the read-only attribute. Release all of it
   in `finally`.
3. Compare the protected copy's sha256 with the scan hash. If either protection cannot
   be secured or the hashes differ, refuse `stage_protected_failed` with no `source add`.
4. Re-hash the copy after the child returns; a change refuses `upload_hash_mismatch`.

A `source add` is attempted only after the id is validated with `notebook get` and the
staged bytes still match. `SYNTHESIS.verified.md` additionally must match the verify
record's `upload_copy_sha256` at send time; a mismatch or an unvalidated notebook
refuses with zero `source add` calls.

### 4.5 Scan manifest fields

One row per scanned file, written before any upload starts:

`path`, `origin_path`, `bytes`, `sha256`, `origin_sha256`, `scan_verdict`
(`allow|deny`), `content_scan` (`full|extracted|unscannable`), `reason`
(the denial code or `null`), `extractor` (`pdftotext@4.00` for a PDF, else `null`),
`allow_pii_reason` (`null` unless `--allow-pii` was used).

The same fields feed `sources[]` in `notebooklm-lane.json` (section 10), where
`upload_state`, `source_id`, and the binding fields are added as the upload proceeds; a
denied row keeps `reason` and the scan fields and never gains a `source_id`.

`nlm source add` has no `--json`, so its result is recorded as the exit code plus a
200-character redacted tail; stderr is never forwarded verbatim.

## 5. Query protocol

Stage 2 follows a confirmed import. Ask for locators, not a long synthesis:

```
node "$SKILL_DIR/scripts/notebooklm-lane.mjs" query --session-dir "$SESSION_DIR" --question "Give a compact outline, disputed issues and original source locators." --json
```

One ask is one `notebook query` child, never a batch or shell string. With no
`--source-id` and no upload activity the lane first requires a positive source
list and binds `existing-sources.json`. The resulting query row carries
`research_id` and `research_pin_sha256` for the admitted import. A pre-import
ask, mismatched pin or source-bound upload ask cannot satisfy `deep-web-v2`.
Both `query` and `research` check the archive store first (§9b); `archive_sealed`
means stop, not a reason to switch notebooks.

1. Resolve the notebook id and auth state (section 3). If either fails, no query runs.
2. Scan the question text with the same deny rules as section 4. A denied question is
   not sent; it records the denial and exits without a call.
3. When `--source-id S<n>` is given, resolve it through the ledger's `sources[]` entry:
   `snapshot_id: S<n>`, `notebook_id`, `remote_source_id`,
   `uploaded_snapshot_sha256`. Before any remote call, the current `sources/S<n>` hash
   must equal `uploaded_snapshot_sha256`; otherwise zero calls until a re-upload binds a
   new id. Upstream keeps `meta.json.source_id = S<n>` and the lane never reinterprets
   it. Only the remote id reaches `nlm`. An `S<n>` with no recorded mapping exits 4 with
   zero remote calls. All four lookup fields are persisted in `sources[]` (section 10).
4. Spawn exactly one child with argv:
   `[nlm, "notebook", "query", <id>, <q>, "--json"]`, plus
   `--source-ids <csv>` when a source was given. Never interpolate into a shell string.
   The helper gives the child its own `--timeout-ms` deadline (default 180000 for a
   query, 30000 for a probe); lane `--timeout-sec` overrides the query deadline.
   On expiry, kill the whole process tree
   (Windows `taskkill /PID <pid> /T /F`) and record `timeout`.
5. Accept exactly one nonempty `answer` at the JSON root or under `value`, `result`, or
   `data`. Anything else records `degraded/invalid_output` and emits no claim
   candidate. A missing `conversation_id` keeps the snapshot but records
   `degraded/no_conversation_id`; the answer is never treated as a success.
6. Snapshot the call as a `command` snapshot with `--provenance secondary`. The helper
   writes `sources/S<n>/command.json` itself in the upstream shape, with `--session-dir`
   fixed; an inherited `SESSION_DIR` must never redirect it. Never use upstream
   `source snapshot --command`: it re-executes its argv without a deadline, so a call
   the lane already ran would run a second time.
7. Write the snapshot's `command.json` after a normal exit or after a kill. Snapshot
   `command.json` keeps only `stderr_sha256`; the lane ledger keeps `exit_status` and
   `stderr_sha256` as the audit line.
8. Print `source_id`, `exit_status`, `answer`, `conversation_id`, `state`,
   `snapshot_id` and the research pin when available; append the `queries[]`
   row. Claim candidates are recorded with `provenance: secondary` and `status:
   unverified`; each statement carries the `OBSERVED:` prefix.
9. Never write `fact-ledger.json`, `claims.json`, `outcome.json`, or a fidelity record.

The answer is a lead. It may point at a primary source the run then snapshots itself; it
may not become a ledger row, a claim node, or a verified claim on its own.

## 5a. One-use post-import reattachment (#1981 A only)

This is **not** the §5b interrupted-start procedure. The owner-approved job
already imported its corpus. Do not create, start, resume research, import,
ingest, use Studio or reconstruct any historical session files. Ordinary
`deep-web-v2` still requires the original import receipt. This exception
accepts only the separately pinned `task-5-recovery.json`, `task-5-pair.json`
and original start file named by that pair in one canonical local directory.
The managed gate embeds their approved hashes and the original post-import
source-list stdout hash. Neither arguments nor the session can select pins.
Keep those files unchanged through the final check.

Use one approved installed overlay, an empty session, a healthy default
profile and the exact notebook ID and polling UUID from the verified pair.
Do not substitute the launch token. Capture JSON privately. Stop on any
failure, non-authenticated probe or mismatch; do not run this as a batch:

```sh
LANE="$SKILL_DIR/scripts/notebooklm-lane.mjs"
GATES="$SKILL_DIR/scripts/notebooklm-run-gates.mjs"
node "$LANE" probe --session-dir "$SESSION_DIR" --notebook "$NOTEBOOK_ID" --reauth-timeout-ms 0 --json
node "$LANE" query --session-dir "$SESSION_DIR" --notebook "$NOTEBOOK_ID" --task-id "$POLL_UUID" \
  --reattach-from "$EVIDENCE_DIR" --question "$QUESTION" --reauth-timeout-ms 0 --json
node "$GATES" prepare-report --policy deep-web-v2 "$SESSION_DIR" "$REPORT_PATH"
# Now write the public report, independently acquired sources, review and depth.
node "$GATES" check-report --policy deep-web-v2 "$SESSION_DIR" "$REPORT_PATH"
# Only after genuine PASS and separate authorization for this exact report:
node "$LANE" archive-report --session-dir "$SESSION_DIR" --workspace-root "$WORKSPACE" --report "$REPORT_PATH" --json
```

The probe must be under ten minutes old at query and initial archive. Both
require a matching notebook get and exactly 42 distinct source IDs, with
byte-identical source-list stdout before each operation. This proves metadata
parity, not immutable source bodies. Historical counts are 43 discoveries,
41 import-returned entries and 42 attachments from zero. The lane writes a
distinct `notebooklm-reattachment.json` and new query bytes under `sources/S1/`,
not an import receipt or research row. Require `state: ok`, a conversation ID,
the historical research pin and `recovery_sha256` on strict preparation and
verification. The ordinary direct-evidence, review, source floor and §9b
allowlist, scanning, ACL and health checks still apply.

Exclusive `.nlm-reattach-<recovery SHA-256>.*` markers in the managed agent
directory (parent of `skills/`, outside the session and skill) record query
and archive attempts and their separate confirmations. A failed list, crash,
uncertain write, missing marker or changed evidence requires manual review.
Never clear markers, switch installations, retry an uncertain operation or
fall back to an ordinary query or skip. Only after confirmed archive, repeat
the identical archive command for local `already_archived: true`, then the
identical check command for a read-only recheck. Neither contacts the service
or expects the pre-archive count after the report was added.

## 5b. Research protocol (web deep research)

Stage 1 defaults to this managed command after §3:

```
node "$SKILL_DIR/scripts/notebooklm-lane.mjs" research --session-dir "$SESSION_DIR" --create-title "<topic>" --query "<question>" --mode deep --research-source web --auto-import --json
```

The lane screens query and title under §4 (`allowPii: false`) before adding
a research row, creating receipts or contacting the service. A denial records
only the failure event, not the rejected input. `--mode fast` and
`--research-source drive` are not strict alternatives. A
discovered source is still a lead until the run snapshots or measures it itself. Every
call runs through the same profile-copy sandbox, so `profile_side_effects` is evaluated
per call; a changed profile disables further remote work.

**Windows `nlm.exe` 0.16.9, deep/web only.** The CLI prints a report token as
`Task ID:` and omits the polling UUID. Instead of the CLI research argv in
steps 2–4 below, the lane uses the same sandbox and deadlines with the matching
tool environment's isolated Python (`-I -B`) and public client. No PATH Python,
shell, alternate start or CLI fallback. The launcher must match the environment's
`Scripts/nlm.exe`; a copied uv launcher must also point to its `python.exe`.
After the usual pending-work preflight (unless explicitly forced), one
`start_research` supplies **both** fields: client `task_id` → ledger `report_id`,
client `report_id` → ledger `task_id`. Use the latter for status and import.
The lane checks the exact returned UUID, query, mode and source on every poll,
including a final poll immediately before `import_research_sources` consumes
that same completed result. A different or absent identity never authorizes
import. Use one fresh session per launch. The research directory reserves the
attempt; `import.claim` prevents repeat writes even after interruption. This
path does **not** take the generic second import attempt. Review uncertain
outcomes, never delete the claim to retry. Other versions and fast mode use
the ordinary CLI protocol below.

**Explicit recovery of an interrupted 0.16.9 first status check.** Only after
independent approval, use a fresh session and a fresh authenticated probe
bound to the exact notebook. Supply the unchanged blocked-start receipt and
a separate `STRUCTURAL_PAIR_CONFIRMED` attestation with independently trusted
SHA-256 values (not hashes generated on demand from untrusted files). The
attestation must pin the receipt name and bytes and uniquely bind its printed
report token to the status UUID in the dedicated deep-run metadata of the same
notebook record. Query text, UUID shape or a single result alone never suffice.
Use the exact original query and the separately established polling UUID.

```sh
LANE="$SKILL_DIR/scripts/notebooklm-lane.mjs"
node "$LANE" probe --session-dir "$SESSION_DIR" --notebook "$NOTEBOOK_ID" --json
node "$LANE" research --session-dir "$SESSION_DIR" --status --notebook "$NOTEBOOK_ID" \
  --task-id "$POLL_UUID" --resume-query "$ORIGINAL_QUERY" \
  --resume-start "$START_RECEIPT" --start-sha256 "$START_SHA256" \
  --resume-pair "$PAIR_ATTESTATION" --pair-sha256 "$PAIR_SHA256" --json
# Only after successful recovery and authorization for the separate import:
node "$LANE" research --session-dir "$SESSION_DIR" --import --task-id "$POLL_UUID" --json
```

Stop on any failed step. The probe must be at most ten minutes old for both
recovery and import. Recovery is one read-only status check against the service,
not another start or an automatic import. It records `resume.json`, both IDs,
the original time and proof pins, and a flagless notebook binding only on a
matching completed result with discovered sources. Keep both original files in
place. Import checks them again and requires an empty attachment list before
writing. A prior archive, opt-out, conflicting binding, duplicate row, changed
proof or uncertain write is a stop, not permission to start over. A recovered
import is **not** an uninterrupted auto-import; require normal confirmation,
post-import query and `deep-web-v2` verification.

1. Resolve the notebook per section 3.1, or pass `--create-title <title>`. `--create-title`
   and `--notebook`/`--notebook-id` are mutually exclusive. The created id is confirmed
   with `notebook get` before any research call and recorded in the ledger.
2. Start with argv `[nlm, "research", "start", <query>, "--notebook-id", <id>,
   "--mode", <fast|deep>, "--source", <web|drive>]`; `--force` is passed only when the
   caller explicitly asked for it. `deep` defaults to the web source and `drive` is
   rejected for a deep run. The lane parses the printed `Task ID:`; a missing id is a
   hard `start_failed` with no status or import call.
3. Status uses `[nlm, "research", "status", <id>, "--task-id", <task>, "--compact",
   "--max-wait", "0"]`. The lane owns the deadline and polling interval (`--max-wait-sec`,
   `--poll-interval-sec`); `--max-wait 0` is one check, not an unbounded wait. Parse
   `Status:`, `Task ID:` and `Sources found:`; `completed` proceeds, `failed` and
   `no_research` stop, and `pending`/`running`/`in_progress` continue until the deadline.
   A deadline hit is `timeout`; it never triggers an unbounded retry.
   A conflicting task id or failed status call gives `status_failed`. For an
   existing task use `research --session-dir "$SESSION_DIR" --status --task-id "<id>"`
   or `--import` instead of `--status`. Pending status blocks import
   (`import_blocked`); a later status check preserves an imported row's state.
4. Import uses `[nlm, "research", "import", <id>, <task>, "--timeout", <seconds>]`, with
   optional `--indices` or `--cited-only`. List the notebook sources before the import
   and again after it. Only after `completed` and a successful import child,
   confirm by positive source-list delta or an explicit `Imported <n> sources`
   line with `n>0`. If the first import returns a generic nonzero exit or
   succeeds without confirmation, the lane may reconcile with one more import
   (two attempts total). Timeout (including exit 124), detected auth failure
   or a profile change during import or source listing stops reconciliation.
   Auth and profile stops follow §2.3; otherwise an unconfirmed import ends
   as `import_unconfirmed` (exit 5) with `imported_count: 0`. Inspect receipts;
   never fabricate a count or blindly rerun the command manually.
5. Receipts live in `research/R<n>/`: `create.json`, `notebook-get.json`, `start.json`,
   `status-<k>.json`, `sources-before.json`, `import-<k>.json`, and
   `sources-after-<k>.json`. Each stores the argv, exit status, timeout flag, stdout and
   stderr SHA-256, and a redacted stderr tail; raw stdout is not retained. The row keeps
   only parsed counts and imported titles, never full answers or report text.
6. Research-imported sources are a separate grounding layer. Require
   `state: imported`, `import_confirmed: true`, no profile side effects,
   `imported_count >= 1`, the import receipt hash matches, and the receipt's recorded
   count equals the row. The pin covers row id, task id, notebook id, imported
   count and receipt hash. Strict preparation binds this pin **and** the
   matching post-import query digest. Import alone clears only legacy
   `research_imported`; it does not create A/B snapshots, add `[NLM:...]` traces, or
   lower the section 0.1 depth, independence, or 15-source floors.
7. Research is not evidence and never writes `fact-ledger.json`, `claims.json`,
   `outcome.json`, or a fidelity record. A discovered URL or title must be fetched and
   snapshotted by the run before it can support a claim.

## 6. Evidence rules

- NotebookLM is secondary-only. Every query snapshot is recorded with
  `--provenance secondary`.
- The `notebooklm` group never counts toward the two-independent-observation-group rule
  in Phase 4b. It is not a group, an independent domain, or a counter-search.
- No direct fact-ledger promotion. `fact add` and `fact quote` need a raw snapshot with
  a deterministic locator; a NotebookLM answer has neither. A number or quotation from
  an answer must be re-snapshotted from its primary source before it can enter the
  ledger.
- Phase 4b is still required for every non-code claim, and Phase 4 for every code-shaped
  claim. The lane cannot clear, skip, or pre-fill either gate.
- A lane artifact is `presentation_only`. It is never evidence, never a source, never a
  citation in `## Verified claims`.
- A lane query is journaled like any other lead, and the query snapshot is the lane's
  own audit trail - not a `sources/S<n>` snapshot for the fact ledger.

## 7. Phase 2-3 hooks

- During Phase 0/1 record the selected path in `brief.md`. Default to §5b
  then §5, not `ingest`. Only a separately authorized original-corpus task
  starts with §4 ingest after activation, one file per ledger row (§0.1).
- Verify 3–5 decision-driving claims directly (code, current bugs, API specs)
  using two independent T0-T2 A/B snapshots per claim. Register other distinct
  original locators as C-grade `[S#]` leads toward the 15-source floor. Place
  `[C#] [미검증]` or `[C#] [UNVERIFIED]` in otherwise supported sections only.
  Never count a notebook answer, generated document, source count or archive.
- Close §0.1 before drafting with both strict receipts or a documented skip;
  an explicit legacy path follows its own admission rules.
- Use queries in Phase 2 (collection and expansion) and Phase 3 (debate and attack) as
  lead generators. A lead names what to look for; it never stands in for the search that
  finds it.
- Journal each wave as `wave-<N>-notebooklm-<axis>.md` in the session directory, one
  file per wave and research axis, written as the answers land rather than at the end.
- The notebook is not a source in `sources-ledger.md` and contributes no domain count.

## 8. Phase 4b-5 rules

These phases are unchanged. The lane adds inputs, not authority:

- **Phase 4.** Code-shaped claims are settled by executed code. A NotebookLM answer
  never substitutes for a run, a `verify-<slug>.md`, or a verdict.
- **Phase 4b.** Claim graph rows cite the `S<n>` snapshot they rest on. A lead becomes a
  claim only after the run snapshots the primary source, records the observation, and
  runs the counter-search. A node that fails stays `unresolved` or `refuted`; it is never
  promoted because the notebook "seemed confident". The `notebooklm` group is not an
  independent group, so a high-risk claim backed only by answers fails the gate.
- **Phase 5.** `SYNTHESIS.md` still draws non-code claims only from the
  `verified-claims` allowlist. No lane statement enters it without a primary-backed
  node, and the `[Source N]` citation still points at a snapshot.
- **No waiver.** The lane may not edit `claim-graph.md`, `claims.json`, or the
  verified-claims digest, and may not mark a claim supported.

## 9. Phase 6 artifact conversion

Artifact conversion is opt-in. `brief.md` carries one line:

```
notebooklm-artifacts: <comma-separated types>
```

A type not in that line is refused `artifact_not_requested` before any `nlm` call.

After Phase 4b and Phase 5, `notebooklm-lane.mjs mark-verified` records the verified
synthesis hash and the claim-graph hashes in the synthesis-verify record
(`notebooklm-synthesis-verify.json`). Every generation then runs through
`studio generate`, which checks, before any create:

1. the `notebooklm-artifacts:` opt-in contains the requested type;
2. `SYNTHESIS.md` is locked and its hash equals the requested synthesis hash;
3. the verify record still matches: `observation-manifest.md` and every `verify-*.md`
   entry are re-hashed, and any change refuses `unverified_claim`;
4. the bound source id exists in the ledger with `upload_state: uploaded`, the expected
   `upload_copy_sha256`, and the same notebook id.

Only after all four pass does any `nlm` call happen. The generation table:

| Type | Create | Status poll | Download | Download `--format` |
| --- | --- | --- | --- | --- |
| `audio` | `nlm audio create <nb> --source-ids <synthesis-source-id> --confirm` | `nlm studio status <nb> --json`, completed entry named `audio` | `nlm download audio <nb> --id <artifact-id> --output <file>` | none |
| `video` | `nlm video create <nb> --source-ids <synthesis-source-id> --confirm` | same, named `video` | `nlm download video <nb> --id <artifact-id> --output <file>` | none |
| `slides` | `nlm slides create <nb> --source-ids <synthesis-source-id> --confirm` | same, named `slide_deck` | `nlm download slide-deck <nb> --id <artifact-id> --output <file>` | `--format <pdf\|pptx>` |
| `report` | `nlm report create <nb> --source-ids <synthesis-source-id> --confirm` | same, named `report` | `nlm download report <nb> --id <artifact-id> --output <file>` | none |
| `infographic` | `nlm infographic create <nb> --source-ids <synthesis-source-id> --confirm` | same, named `infographic` | `nlm download infographic <nb> --id <artifact-id> --output <file>` | none |
| `quiz` | `nlm quiz create <nb> --source-ids <synthesis-source-id> --confirm` | same, named `quiz` | `nlm download quiz <nb> --id <artifact-id> --output <file>` | `--format <json\|markdown\|html>` |
| `flashcards` | `nlm flashcards create <nb> --source-ids <synthesis-source-id> --confirm` | same, named `flashcards` | `nlm download flashcards <nb> --id <artifact-id> --output <file>` | `--format <json\|markdown\|html>` |
| `data-table` | `nlm data-table create <nb> "<description>" --source-ids <synthesis-source-id> --confirm` | same, named `data_table` | `nlm download data-table <nb> --id <artifact-id> --output <file>` | none |
| `mindmap` | `nlm mindmap create <nb> --source-ids <synthesis-source-id> --confirm` (prints `ID:`) | **no** `studio status` poll: mind maps are note-backed | `nlm download mind-map <nb> --id <id> --output <file>` | none |

Format options on `nlm download`, spelled out: `slide-deck` takes `--format <pdf|pptx>`;
`quiz` and `flashcards` take `--format <json|markdown|html>`; `audio`, `video`,
`report`, `infographic`, `data-table`, and `mind-map` take no `--format`. A create
command's own `--format` (for example `slides create --format detailed_deck` or
`audio create --format deep_dive`) selects the content style and is not a file format.

Rules that apply to every row; a rule that names an exemption does not apply to that
type:

- `--source-ids <synthesis-source-id>` is mandatory. Omitting it makes Studio use every
  source in the notebook, which is exactly the unverified material this pipeline
  exists to exclude.
- Never select "latest". For every type except `mindmap`, the artifact id comes from the
  create command's printed `Artifact ID:` and is confirmed in the status listing; a
  missing or unlisted id exits 5 `artifact_unidentified`, with no list-diff fallback.
- `mindmap` is exempt from the status-listing confirmation: parse the `ID:` line printed
  by `nlm mindmap create` and download with that id directly.
- The printed id is appended to `events[]` before polling or downloading, so a later
  failure keeps the id in history while no success entry reaches
  `notebooklm-artifacts.json`.
- Download names differ from create names: `slide-deck`, not `slides`; `mind-map`, not
  `mindmap`. The `data-table` description is a required positional argument in 0.5.26.
- Without `--format`, the CLI writes a PDF regardless of the output extension, so a
  requested non-PDF deck must pass `--format`.
- Downloads go under `$SESSION_DIR/deliverables/notebooklm/`. They are recorded inside
  the same `studio generate` call and listed by `artifacts list`; there is no separate
  record command.
- Every recorded artifact has `evidence_role: presentation_only`.
- `nlm source add` has no `--json`, so its result is recorded as the exit code plus a
  200-character redacted tail.

The status-listing confirmation never applies to mind maps.

## 9b. Post-verification archival (`archive-report`)

Stage 3 follows successful `check-report --policy deep-web-v2` and upstream
verification. Use the exact prepared report, not a draft, Studio copy or
summary. A skip file or skipped PASS forbids archival.

The 80% soft stop ends collection uploads, including `ingest`, not the one
final archive. At 32/40 standard sources, archive after PASS if all guards
hold and no hard limit intervenes. At 100% of any cap, stop even with PASS.
Never exceed a hard limit to archive; disclose `archive deferred` and the
limiting cap if it prevents the upload. Run once, after all discovery and queries:

```
node "$SKILL_DIR/scripts/notebooklm-lane.mjs" archive-report --session-dir "$SESSION_DIR" --report "<workspace>/.omo/reports/<file>.md" --workspace-root "<workspace>" --json
```

`--workspace-root` is required outside `<workspace>/.omo/`; inside, the nearest
`.omo` ancestor supplies its parent. Use canonical local paths. The independent
allowlist admits only a direct regular single-link `.md` child of `.omo/reports/`.
No traversal, aliases, symlinks, junctions, nested paths, §4 denials or overrides
(`--allow-root`, `--allow-pii`, `--allow-huge`). This is never `ingest`.

1. Acquire `notebooklm-archives.lock` exclusively. Require overlay integrity,
   healthy authenticated probe and matching notebook, binding, ready and PASS.
   Recompute the receipt from live bytes, depth, evidence and prepared policy;
   compare the entire record, not just `ok` or a printed hash.
2. Apply §4 with `allowPii=false`, `allowHuge=false`, strict UTF-8 and extra
   Markdown scans (quotes, lists, code fences and backticks). Reject rather
   than strip content. Use a screened `--title` or `verified-report-` plus the
   first 12 hash digits. Protect the exclusive staged copy under §4.4, rescan,
   confirm the exact notebook, recheck live evidence and staged hash before add,
   and release protections and remove only the owned archive stage in cleanup.
   Ordinary ingest retention is unchanged.
3. Persist `unknown` before `source add`. Require successful exit, unchanged
   bytes and exactly one printed source id confirmed by `source list --json`.
   Only `uploaded` is success. Repeating the same notebook/hash returns
   `already_archived: true` without another add. Stop on `unknown` or
   `uploaded_unbound`; inspect manually, never retry the write blindly.
4. Keep `notebooklm-archives.json` separate and journal `events[].op` as
   `archive-report` for persisted attempts. Never alter `ledger.sources[]`,
   `probe.remote_disabled` or upload eligibility. `uploaded` and
   `uploaded_unbound` seal query/research (`archive_sealed`); archive auth
   expiry on read-only preflight/list calls triggers one bounded
   `nlm auth refresh --profile <name>` + `nlm login --check` automatically
   (never blindly retrying `source add`), and a clean-store `nlm_unauthenticated`
   record (0 archive rows, `profile_side_effects: false`) recovers once re-auth
   succeeds. Unresolved auth or profile side-effect problems disable further
   remote work via `post_archive_health`. Rechecking the unchanged report is
   still valid. Archive failure is not a research skip; report the archival
   result separately, and never treat session expiry as complete without
   re-authenticating.

## 10. Ledger schemas

The lane, artifact and archive ledgers live in `$SESSION_DIR` and are written atomically (temp file plus rename).
A malformed ledger is never reset or overwritten; it stops the action that would write
it.

`notebooklm-check-report.json` (schema 2) records `gate: "check-report"`,
`ok: true`, `verdict: "PASS"`, `policy` (`deep-web-v2` or legacy null),
canonical `report`, `report_sha256`, `ready_sha256`, `depth_sha256`,
`evidence_sha256`, `groundingSha256`, `notebook_id`, `state`, `sections`,
`claims`, `notebookCitations` and `distinctReportSources`. A skip has null
notebook and grounding digest. The printed result is not this file.

`notebooklm-archives.json` (schema 1) contains `archives` keyed by SHA-256
of `JSON.stringify([notebook_id, report_sha256])` and `post_archive_health`
(`remote_disabled`, `profile_side_effects`, `code`, `at`). Each row records
`notebook_id`, `report`, `report_sha256`, `title`, `evidence_role: "archive_only"`,
`upload_state`, `remote_source_id`, `archived_at`, `reason`, `upload_exit`,
`stderr_tail`. Only `uploaded` has a remote id and archive timestamp.

`notebooklm-lane.json` (illustrative fields; `research` and
`auth_refresh_budget` may be absent on older ledgers, never wrong-typed;
the budget starts as `{}` and a prior attempted refresh carries forward):

```json
{
  "schemaVersion": 1,
  "nlm_version": "0.5.26",
  "auth": { "state": "authenticated|unauthenticated|unknown", "checked_at": "<ISO>" },
  "auth_refresh_budget": {"attempted":true,"state":"refreshed","code":null,"at":"<ISO>","profile_changed":true},
  "probe": {"state":"authenticated","auth":"authenticated","remote_disabled":false,"profile_side_effects":false},
  "notebook": { "id": "<id>", "alias": "<alias|null>", "source": "--notebook|NOTEBOOKLM_NOTEBOOK_ID|session-file|created" },
  "sources": [
    {
      "path": "<relative path>",
      "origin_path": "<relative path>",
      "bytes": 0,
      "sha256": "<sha256 of uploaded bytes>",
      "origin_sha256": "<sha256 of the original file>",
      "scan_verdict": "allow|deny",
      "content_scan": "full|extracted|unscannable",
      "upload_state": "unsent|unknown|uploaded|uploaded_unbound",
      "source_id": "<printed Source ID|null>",
      "reason": "<denial code|null>",
      "extractor": "pdftotext@4.00|null",
      "allow_pii_reason": "<reason text|null>",
      "snapshot_id": "S<n>|null",
      "notebook_id": "<id>|null",
      "remote_source_id": "<printed Source ID|null>",
      "uploaded_snapshot_sha256": "<sha256|null>"
    }
  ],
  "research": [
    {
      "id": "R1",
      "query": "<text>",
      "mode": "fast|deep",
      "source": "web|drive",
      "notebook_id": "<id>",
      "task_id": "<id|null>",
      "state": "starting|started|pending|completed|imported|import_blocked|import_unconfirmed|timeout|failed|no_research|status_failed|start_failed|start_timeout|create_failed|create_timeout|invalid_notebook|no_notebook_id|notebook_unvalidated|notebook_mismatch|nlm_unauthenticated|auth_probe_side_effects",
      "started_at": "<ISO>",
      "sources_found": 0,
      "status_checks": 0,
      "last_status": "<text|null>",
      "imported_count": 0,
      "import_confirmed": false,
      "import_confirm_method": "source_list_delta|import_output|null",
      "imported_titles": [],
      "import_receipt": "research/R1/import-1.json|null",
      "import_receipt_sha256": "<sha256|null>",
      "source_count_before": 0,
      "source_count_after": 0,
      "start_exit": 0,
      "import_exit": 0,
      "stderr_tail": "<redacted tail|null>",
      "profile_side_effects": false,
      "receipts": ["research/R1/start.json"]
    }
  ],
  "queries": [
    {
      "id": "Q1",
      "question": "<text>",
      "source_ids": [],
      "existing_sources_sha256": "<source-list receipt hash>",
      "research_id": "R1",
      "research_pin_sha256": "<import pin>",
      "conversation_id": "<id|null>",
      "latency_ms": 0,
      "exit": 0,
      "state": "ok|invalid_output|parse_error|no_conversation_id|timeout|error",
      "snapshot_id": "S<n>",
      "snapshot_sha256": "<sha256>",
      "exit_status": 0,
      "stderr_sha256": "<sha256>"
    }
  ],
  "claim_candidates": [
    {
      "id": "L1",
      "query_id": "Q1",
      "statement": "OBSERVED: <text>",
      "snapshot_id": "S<n>",
      "status": "unverified",
      "provenance": "secondary"
    }
  ],
  "artifacts": [],
  "events": [
    { "at": "<ISO>", "op": "<operation>", "state": "<state>", "code": "<reason code|null>", "ref": "<id|null>" }
  ]
}
```

`notebooklm-artifacts.json`:

```json
{
  "schema": 1,
  "synthesis_sha256": "<sha256 of SYNTHESIS.md>",
  "upload_copy_sha256": "<sha256 of SYNTHESIS.verified.md, the bytes actually uploaded>",
  "synthesis_source_id": "<remote source id>",
  "artifacts": [
    {
      "type": "audio|video|slides|report|infographic|quiz|flashcards|data-table|mindmap",
      "artifact_id": "<printed Artifact ID / ID>",
      "notebook_id": "<id>",
      "path": "deliverables/notebooklm/<file>",
      "format": "<format|null>",
      "bytes": 0,
      "sha256": "<sha256>",
      "synthesis_sha256": "<sha256>",
      "upload_copy_sha256": "<sha256>",
      "synthesis_source_id": "<remote source id>",
      "evidence_role": "presentation_only",
      "generated_at": "<ISO>",
      "status": "completed"
    }
  ]
}
```

`sources[].source_id` comes only from the `Source ID:` line printed by `nlm source add`,
confirmed by `source list --json`; a missing or unlisted id records `upload_state:
uploaded_unbound` with `source_id: null`. `artifacts[].artifact_id` comes only from the
printed `Artifact ID:` / `ID:` line. `upload_state` is written as `unknown` before an
upload starts. `claim_candidates[]` are always `status: unverified` and `provenance:
secondary`.

The examples show alternative row shapes, not one combined workflow. A
source-bound query uses remote ids instead of the existing-source receipt
and research fields. `probe.warning` on auth skips has `severity: "warning"`,
`code`, `owner_action: "nlm login"`, `rerun_required: true`,
`fallback: "direct_verification"` and `remote_enabled: false`.

- `sources[].reason` is mandatory on every `scan_verdict: deny` row and `null` on an
  allow row. `extractor` is mandatory when `content_scan` is `extracted` (and `null`
  otherwise). `allow_pii_reason` is present only when `--allow-pii` was used.
- The binding quartet - `snapshot_id`, `notebook_id`, `remote_source_id`, and
  `uploaded_snapshot_sha256` - is mandatory when `upload_state` is `uploaded`, and
  `null` before an upload binds. `remote_source_id` mirrors `source_id` when bound (the
  same printed id); `source_id` stays because the plan schema names it.
- `queries[].exit_status` is the same child exit code as `exit`, recorded twice so the
  plan-listed `exit` key survives and the section 5 audit line keeps its name;
  `stderr_sha256` is the digest of the child's stderr, never its text.

### Field reconciliation

No field is left implicit. Sections 4 and 5 name `reason`, `extractor`,
`allow_pii_reason`, `snapshot_id`, `notebook_id`, `remote_source_id`,
`uploaded_snapshot_sha256`, `exit_status`, and `stderr_sha256`; every one is persisted in
`sources[]` or `queries[]` above, and each is mandatory when its condition applies and
`null`/absent before. A consumer reads the record instead of re-deriving a value the
record does not carry.

## 11. Degradation matrix

Stop on terminal failure. Only the managed recovery steps in §§2.3 and 5b
apply; never add a manual retry loop.
“Continues” below permits partial upstream research, and a documented
`notebooklm-skip.json` skip receipt lets `prepare-report` admit the run as
`state: "skipped"` while `check-report` still enforces visible `skipped: <reason>`
disclosure and the full `T0-T4` / A-B depth floor.
Every `nlm` call is sandboxed, including uploads and generation, except the single
bounded refresh in §2.3, which must write the selected real store.

| Class | Recorded as | Effect | Research |
| --- | --- | --- | --- |
| `owner_opt_out` | `skipped: owner_opt_out` | No remote calls or archive. | Direct verification. |
| `nlm_not_executable` | `skipped: nlm_not_executable` | No fallback executable. | Continues. |
| `nlm_missing` | `skipped: nlm_missing` | No lane action; zero child executions. | Continues. |
| `nlm_unauthenticated` | `skipped: nlm_unauthenticated` | No remote action; refresh disabled or not applicable. | Continues. |
| `nlm_reauth_required` | `skipped: nlm_reauth_required` | The one bounded refresh failed or needed interaction; remote work stays disabled, no retry. | Continues. |
| `auth_expired` (after one re-probe and one refresh budget) | `degraded/auth_expired` | Remote work disabled for the rest of the run. | Continues. |
| `timeout` | `timeout` on the call; tree killed | That call is abandoned and the next step moves on. | Continues. |
| Suspected rate limit | Operation-specific result; no dedicated rate-limit state | A generic import failure may trigger one managed reconciliation (§5b). Do not retry blindly. | Continues. |
| `invalid_output` | `degraded/invalid_output` | No claim candidate; the snapshot stays. | Continues. |
| `invalid_notebook` | `skipped/invalid_notebook` | No fallback id; remote actions stop. | Continues. |
| `unsupported_youtube_captions` | one line | That video is skipped; no `youtube-analysis`. | Continues. |
| `version_unpinned` | `degraded/version_unpinned` | Recorded version carried; output-shape failures attributed to it. | Continues. |
| Creation/start failure | `create_failed`, `create_timeout`, `start_failed`, `start_timeout` | No status or import. | `skipped: research_start_failed` |
| Status or import failure | `status_failed`, `failed`, `no_research`, `timeout`, `import_blocked`, `import_unconfirmed` | No confirmed import; never fabricate a count. | `skipped: research_import_failed` |
| Failed follow-up | `grounded_query_failed` | No standalone import fallback under strict policy. | `skipped: grounded_query_failed` |
| Missing or changed grounding | `grounding_missing`, `lane_receipt_changed`, `policy_mismatch` | No gate bypass. | Partial only. |
| Archive gate failure | `report_unverified`, `report_hash_mismatch`, `archive_path_denied`, `archive_content_denied`, `archive_title_denied` | No add. | No archive claim. |
| Archive lock or disabling health | `archive_in_progress`, `archive_remote_disabled` | Stop; inspect lock or health. | No retry loop. |
| Uncertain write | `archive_state_unknown`, `archive_state_unbound` on repeat | No second add. | Manual reconciliation. |
| Sealed notebook session | `archive_sealed` | No further query or research. | Check report locally. |
| `auth_probe_side_effects` | `degraded/auth_probe_side_effects` | Remote work disabled for the rest of the run. | Continues. |
| `overlay_drift` | `skipped: overlay_drift` | Zero `nlm` calls for the run. | Continues. |
| `overlay_not_installed` | `skipped: overlay_not_installed` | Zero `nlm` calls. | Continues. |

## 12. Prohibitions

The prohibitions, in one line: no delete, no upgrade, no MCP, no legacy skill, no shell
interpolation, no auth loop, no unbounded login.

- No unbounded login. The lane runs `nlm login --check` for the probe and at most one
  bounded `nlm auth refresh --profile <name>` refresh per run (§2.3); it never waits for an
  interactive sign-in, never retries, and never opens an interactive browser. Owner action
  remains the fallback when `nlm_reauth_required` is recorded.
- No auth loop. No periodic auth check, no background poll, no retry of a failed check
  or refresh.
- Create only through `research --create-title` (§3.1); no `nlm chat start`.
- Never submit a report or summary as §4 `ingest` corpus. The §9 verified Studio
  copy is presentation-only; only §9b `archive-report` may archive a PASS report.
- No upstream `source snapshot --command` for a call the lane already ran.
- No writes to `fact-ledger.json`, `claims.json`, `outcome.json`, or a fidelity record.
- No URL ingestion (`--url` exits 4 `url_disabled` with zero remote calls; the URL is
  never logged, at most its sha256).
- No upload of credentials, cookies, auth storage, OAuth records, auth metadata, cookie
  exports, conversation logs or signed URLs. Only §4's explicit PII exception
  with a recorded reason applies to ingest; never to archival.
- No `latest` artifact selection and no caller-supplied artifact id.
- No local lane writes outside `$SESSION_DIR` except the disposable sandbox
  under `os.tmpdir()` and §2.3's bounded real profile refresh. §9b only reads
  the workspace report; the lane never edits it.
