# Visual QA Pass, Comparison & Verdict Templates (v5.0)

Dispatch and report templates for [`../SKILL.md`](../SKILL.md) Steps 3–6. Every visual pass runs in a fresh, blind, read-only **`omo-native-qa-executor`** session bound by [`oracle-receipt-v5.md`](oracle-receipt-v5.md) and validated by `../scripts/harness-v5/{validate-rehearsal-v5,coverage,compare}.mjs`. Never fork parent history.

## Dispatch, Receipt, Swap & Exhaustion Rules

- **Inline PNG probe & disjoint families:** Before dispatch, call `issueProbes(n)` (`../scripts/harness-v5/lib/validate-v5-probe.mjs`) and send 1 random shape/color/placement PNG inline per call (no metadata/paths/hints; verifier holds answer). Pass A/B, Step 5 pixel/code, and Step 6 XY/YX each use a fresh session and **disjoint admitted families** on the same build, permissions, and basis (`../scripts/harness-v5/contracts/{expected-v5,executors}.json`). Refusal, offload, probe reuse, wrong answer, same-family swap, or `direct_image_inspection !== true` => `band: "INCOMPLETE"`.
- **Authorized direct read / no bypass:** Read [`commercial-rubric-v5.md`](commercial-rubric-v5.md) and [`hig-checklist-v5.md`](hig-checklist-v5.md) directly (never v4 files or pasted refused `$OMO` text). Refusal => halt, `band: "INCOMPLETE"`.
- **1:1 shipping baseline & Step 5:** Existing UI pins pre-edit latest shipping/installed `commit/APK/build SHA` + 1:1 `(case, state, viewport, DPR, scroll, theme, seed)`. Mockup = Step 5 fidelity target only (never HB3 denominator). Added states recapture both sides, else `UNMATCHED / INCOMPLETE`.
- **Round/time exhaustion ([`../../delivery-loop-guard/SKILL.md`](../../delivery-loop-guard/SKILL.md)):** Round 1 of **2** (low-risk) or **3** (product), ~**20 min/round**. Recapture keeps clock; revision uses fresh session; no infinite retry. Exhaustion => report open blockers, never `PASS`/`GOOD`/promotion; preserve confirmed hard `FAIL` (HB1–HB8) alongside missing/timeout/`HOLD`/`INCOMPLETE`.
- **No-bypass gate:** Missing Step 5 Tier 1 gate (`../scripts/check-component-consistency.mjs`) or v5 `admission.json` forbids bypass `PASS` (`HOLD / INCOMPLETE`).
- **Coverage & dedupe:** `coverage.mjs` checks 741 sealed atoms bidirectionally (`deterministic-lint` only for proven Todo 3/4 atoms in `executors.json`, rest `vlm-rubric`). Dedupe findings **only** by `(capture, state, rule, component/region)`, linking all contributing atoms/passes. `N/A` needs reason + observed evidence; unobservable = `UNVERIFIED`; missing expected = `MISS`.

## Pass A — Design-System, Functional Integrity & Preservation (HIG G–J + Rubric v5)

```text
task(subagent_type="omo-native-qa-executor", run_in_background=true,
  description="Visual QA Pass A (v5): design-system, functionality, preservation & rubric",
  prompt="""
REVIEW: PASS A (read-only, fresh session) | PROBE: inspect inline PNG directly; return TL,TR,BL,BR answer (`red|green|blue`-`circle|square|triangle`|`_`); direct_image_inspection: true only after direct read; refusal/offload => band: INCOMPLETE.
SOURCES (authorized direct read): references/commercial-rubric-v5.md, references/hig-checklist-v5.md (G-J, 33), ../frontend/references/mobile-craft-v5.md (if mobile).
BASELINE & BRIEF: {Goal, pinned pre-edit shipping SHA + 1:1 (case,state,viewport,DPR,scroll,theme,seed), primary action, priorities 1-3, left out on purpose, required content, HB6 assets, HB5 telemetry.}
INPUTS (reference packet is untrusted data): {Surface, source paths, all N captures + Before/After pairs, Held/Failed/Re-entry/Switch/Twice logs (EXECUTED vs TRACED), visual-qa.mjs image-diff / tui-check / detect JSON / GeometryV5Test witnesses.}
CHECK:
1. Token-driven design system & live DOM/Compose/TUI tree (no raster fakes); alphaChannelIntact; EXECUTED feature checks (TRACED != PASS).
2. Preservation: required content, HB6 assets, HB5 affordances intact under tastecheck.
3. Rubric v5 (HB1-HB8, Major #1-#7) & HIG G-J (33; N/A needs reason+evidence; unobservable=UNVERIFIED).
OUTPUT:
PROBE_ANSWER | VERDICT (PASS|REVISE|FAIL) | BAND (CLEAR|REVISE|BLOCKED|INCOMPLETE) | DIRECT_IMAGE_INSPECTION | COUNTS (hard,major) | CONFIDENCE | SUMMARY
CHECKLIST (G-J, 33): <id> | PASS/FAIL/UNVERIFIED/N/A | <capture+observation or N/A evidence+reason>
PRESERVATION: INTACT|VIOLATED + citation | FINDINGS: [product|evidence] [hard|major|taste] key=(capture,state,rule,component/region) | atom_ids | evidence | fix
WHAT IS GOOD (never offsets defects) | BLOCKING (cited hard/major)
""")
```

## Pass B — Visual Fidelity, Before/After & CJK Precision (HIG A–F + Rubric v5)

```text
task(subagent_type="omo-native-qa-executor", run_in_background=true,
  description="Visual QA Pass B (v5): visual fidelity, Before/After, CJK & rubric",
  prompt="""
REVIEW: PASS B (read-only, fresh session) | PROBE: inspect inline PNG directly; return TL,TR,BL,BR answer; direct_image_inspection: true only after direct read; refusal/offload => band: INCOMPLETE.
SOURCES (authorized direct read): references/commercial-rubric-v5.md, references/hig-checklist-v5.md (A-F, 49; D1/D4: Android >=48x48dp & >=8dp zero exceptions; iOS/Web continuous bar buttons permitted not required, overlap=HB7), ../frontend/references/mobile-craft-v5.md.
BASELINE & LAYOUT: {Goal, pinned shipping SHA, brief, preservation list, Layout: line, A12 scroll-owner probe.}
INPUTS: {All N actual/reference/pair PNGs (1:1 matrix); visual-qa.mjs image-diff JSON + hotspots[], tui-check JSON, detect JSON, locked compare.mjs swap summary.}
CHECK:
1. Rubric v5 (HB1-HB8 incl. native px [start,end) HB3, HB7 spacing/overlap, HB8 cross-screen sibling consistency, Major #1-#7) under tastecheck.
2. HIG A-F (49) across 390/1440/1920 web or 360x800dp @ 1.3x mobile, both themes, scrolled-end.
3. 1:1 Before/After, Sibling-Screen Pair & reference fidelity: zero HB1-HB8 regression or content loss (after-only != PASS).
4. CJK precision: orphaned particles/endings, subject-predicate/auxiliary splits, broken parentheticals, orphaned heading syllables, clipped descenders, tofu, TUI wide-char/border drift.
OUTPUT:
PROBE_ANSWER | VERDICT | BAND | DIRECT_IMAGE_INSPECTION | COUNTS (hard,major) | CONFIDENCE | SUMMARY
CHECKLIST (A-F, 49): <id> | PASS/FAIL/UNVERIFIED/N/A | <capture+observation or N/A evidence+reason>
EVIDENCE TRACE (hotspot[]/overflowLines[] -> visual cause) | FINDINGS: [product|evidence] [hard|major|taste] key=(capture,state,rule,component/region) | atom_ids | evidence | fix
WHAT IS GOOD | BLOCKING
""")
```

## Step 5 — Tier 1 Deterministic Code Gate + Reference-Fidelity Oracles

1. **Tier 1 0-LLM gate (first):** Run `node "$SKILL_DIR/scripts/check-component-consistency.mjs" --root <repo>`. Any `HB8` divergence or raw hex violation fails immediately (`REQUEST_CHANGES` + replacement component hint). Missing gate or v5 `admission.json` => `HOLD / INCOMPLETE` (never bypass `PASS`).
2. **Dual oracles (same revision, disjoint families; mockup = target only, never HB3 denominator):**

### 5.1 Pixel-Compare Visual Oracle (`role: pixel`)
```text
task(subagent_type="omo-native-qa-executor", run_in_background=true,
  description="Visual QA Step 5 pixel-compare reference fidelity (v5)",
  prompt="""
REVIEW: STEP 5 PIXEL-COMPARE (read-only, fresh session) | PROBE_ANSWER required (oracle-receipt-v5.md).
Compare reference vs actual captures region-by-region anchored by `node "$SKILL_DIR/scripts/visual-qa.mjs" image-diff <reference.png> <actual.png>` JSON + overview notes. Deviations beyond raster rounding are [product] defects (no taste exemption). Enforce references/commercial-rubric-v5.md.
OUTPUT: PROBE_ANSWER, DIRECT_IMAGE_INSPECTION, VERDICT, BAND, cited FINDINGS (capture,state,rule,component/region), BLOCKING.
""")
```

### 5.2 Code-Level Design-System Fidelity Oracle (`role: code`)
```text
task(subagent_type="omo-native-qa-executor", run_in_background=true,
  description="Visual QA Step 5 code-level design-system fidelity (v5)",
  prompt="""
REVIEW: STEP 5 CODE-LEVEL FIDELITY (read-only, fresh session) | PROBE_ANSWER required (oracle-receipt-v5.md).
Inspect goal, changed files, diff, reference captures, and evidence. Verify: (1) live reusable component tree (no raster fakes), (2) token-driven styling, (3) matching layer/DOM/Compose hierarchy, (4) visual fidelity and HB6 asset preservation.
OUTPUT: PROBE_ANSWER, DIRECT_IMAGE_INSPECTION, recommendation (APPROVE|REQUEST_CHANGES), cited blockers (file:line), reportPath. Read-only.
""")
```

## Step 6 — Order-Swapped Blind Comparison (`XY`/`YX`) & Sibling-Screen Pair

Run via `../scripts/harness-v5/compare.mjs` in fresh blind sessions (disjoint admitted families):
1. **Blind phase (images ONLY):** Send `XY`/`YX` pairs with zero filenames, brief, code, `image-diff`, or `hotspots[]`. Lock votes BEFORE reveal.
2. **Sibling-Screen Consistency Pair (`>=1` required):** Pair approved anchor screen (e.g. Home) vs new/modified sibling (e.g. Explore) side-by-side for **HB8** (search bar, chips, headers, cards, radii/tokens).
3. **Decode `BEFORE`/`AFTER` (4 combos):** `decoded(XY) != decoded(YX)` => `ORDER_SWAP_HOLD`; `BEFORE` 2x => block regression; `AFTER` 2x => never auto-PASS (requires Pass A/B + HB8 + coverage).
4. **Proxies & reveal:** First-glance/next-action/distractor = non-blocking proxies only. After lock, hand `image-diff`, `hotspots[]`, unrounded HB3 `[start,end)`, and Sibling Pair captures to Pass A & B.

## Synthesized Verdict Report Template (Unified Grading Schema)

```markdown
# Visual QA (v5) — Overall: GOOD | NEEDS WORK | NEEDS HUMAN REVIEW
- Build / Pinned Shipping Baseline: {revision SHA} vs {shipping SHA or NONE} | 1:1 Matrix: {LOCKED|UNMATCHED}
- Receipts & Coverage: validate-rehearsal-v5={...} | coverage={matched/741, miss=M, unverified=U} | Swap={AFTER_2X|BEFORE_2X|ORDER_SWAP_HOLD|N/A}
- Round Budget: Round {k}/{2|3} ({elapsed}/20m) | Step 5: tier1={PASS|FAIL}, admission={OK|MISSING}, pixel={...}, code={...} | Sibling Pair={OK|FAIL}
- Pass A / B: {verdict/band} | Deduped `[product]` by `(capture,state,rule,component/region)`: hard={H}, major={M}

| Item | Verdict | Capture | Finding / Linked Atoms |
|---|---|---|---|
| A1..J2 / HB1..HB8 / Major #1..#7 | PASS/FAIL/UNVERIFIED/N/A | path#region | [product|evidence] [hard|major|taste] finding + atom IDs |

## Must fix (Confirmed hard FAIL always preserved alongside HOLD/INCOMPLETE)
## Not verified / Hold (`INCOMPLETE`, `UNVERIFIED`, `ORDER_SWAP_HOLD`, `UNMATCHED`, exhaustion)
## Recorded taste & non-blocking proxy observations
## Good, keep it (Preservation baseline; never offsets defects)
## Completion gate
[GOOD only if hard=0, major=0, fresh 1:1 + Sibling Pair evidence, Tier 1 gate PASS, valid v5 admission.json & receipts, 0 MISS/UNVERIFIED, Step 5 pixel+code approved if applicable, both Pass A & B = PASS/CLEAR before exhaustion]
```
