# susemi-omo-harness

> **한국어 요약:** OmO / Senpi 에이전트 워크스테이션을 위한 모듈형 통합 하네스 허브입니다. 전역 규칙 4종(`rules/`), 정제된 커스텀 스킬 12종(`skills/`), Windows 영구 무창 Python 가드(`runtime/py-headless/`), 개인정보가 제거된 운영 템플릿 2종(`templates/`), 독립 확장 모듈 카탈로그(`modules.json`), 무의존성 선택형 설치기(`scripts/install.mjs`) 및 시크릿·PII 스캐너(`scripts/secret-and-pii-scan.mjs`)를 한 곳에 모았습니다. `--preset full`, `--preset lite`, 또는 `--only ...`로 원하는 요소만 골라 설치할 수 있습니다. (`subculture-3d-harness`는 v3.1a 완료 후 sync 예정입니다.)

**Unified modular harness for OmO / Senpi** — global guardrails, curated custom skills, a Windows zero-popup Python subprocess guard, sanitized launcher/lead templates, a pinned companion module catalog, and a zero-dependency Node.js ESM selective installer.

---

## Architecture Overview

```text
+-----------------------------------------------------------------------------+
|                        OmO / Senpi Workstation Hub                          |
|                   coding-susemi/susemi-omo-harness (MIT)                    |
+-----------------------------------------------------------------------------+
|                                                                             |
|  [1] Global Rules (rules/)                [2] Windows Runtime Guard         |
|  - headless-browser-default.md            - runtime/py-headless/            |
|  - headless-subprocess-default.md           sitecustomize.py                |
|  - image-generation-routing.md              (OMO_HEADLESS_SUBPROCESS=1      |
|  - workflow-routing.md                       -> auto CREATE_NO_WINDOW)      |
|                                                                             |
|  [3] Curated Skills (skills/, 12)         [4] Sanitized Templates           |
|  - UI & Visual: super-stitch, frontend,   - templates/omo.cmd.template      |
|    visual-qa, agent-browser-local         - templates/boot-brief.template   |
|  - Media & 3D/Game: gflow-cli, fal-assets,                                  |
|    asset-pipeline, motion-graphics-recipes,                                 |
|    showcase-video                                                           |
|  - Ops & Research: ulw-research,                                            |
|    omo-check, delivery-loop-guard                                           |
|  * subculture-3d-harness: pending sync after v3.1a                          |
+--------------------------------------+--------------------------------------+
                                       |
                     scripts/install.mjs (--preset / --only / --check)
                     scripts/secret-and-pii-scan.mjs (0-hit gate)
                                       |
                                       v
+-----------------------------------------------------------------------------+
|                  Independent Companion Modules (modules.json)               |
+-----------------------------------------------------------------------------+
|  Orchestration & Leads        | Observability & Reporting                   |
|  - omo-primary-agents         | - omo-tui-dashboard                         |
|  - omo-agent-coordination     | - piomo-briefing (planned -> omo-briefing)  |
|  - susemi-dori                |                                             |
|                               | Governance, Review & Runtime                |
|                               | - oracle-advisor-mod (planned ->            |
|                               |     omo-oracle-advisor)                     |
|                               | - omo-self-improvement-loop                 |
|                               | - omo-dots-reviewer                         |
|                               | - omo-early-compaction                      |
+-----------------------------------------------------------------------------+
```

---

## Quick Install (3 Paths)

Requirements: **Node.js 20+** (zero npm runtime dependencies; `node:` built-ins only).

The installer defaults to **`--dry-run`** so nothing is modified until you explicitly pass **`--apply`**. Every overwritten file is automatically backed up to `<file>.bak-<timestamp>`.

### 1. Inspect Available Components

```bash
node scripts/install.mjs --list
```

### 2. Preset Install (Full or Lite)

```bash
# Preview the full suite (dry-run by default)
node scripts/install.mjs --preset full --target "$HOME"

# Apply the full suite (4 rules + 12 skills + py-headless + 2 templates)
node scripts/install.mjs --preset full --target "$HOME" --apply

# Or install the lightweight daily-driver preset
node scripts/install.mjs --preset lite --target "$HOME" --apply
```

### 3. Pick-and-Choose Selective Install (`--only`)

Select by group (`rules`, `skills`, `runtime`, `templates`) or exact item ID (`rule:workflow-routing`, `runtime:py-headless`, `skill:super-stitch`, `template:omo-cmd`):

```bash
node scripts/install.mjs \
  --only rules,runtime:py-headless,skill:super-stitch,skill:visual-qa \
  --target "$HOME" \
  --apply
```

### 4. Drift Verification (`--check`)

Verify installed files match this repository byte-for-byte via SHA-256:

```bash
node scripts/install.mjs --preset full --target "$HOME" --check
```

---

## Companion Extension Modules (`modules.json`)

Each extension lives in its own standalone repository so you can install any single mod independently or combine the full stack. Exact pinned SHAs are tracked in [`modules.json`](modules.json).

| Module | Category | Presets | Repository | Synergies |
| --- | --- | --- | --- | --- |
| **OmO Primary Agents** | Orchestration | `full`, `lite` | [coding-susemi/omo-primary-agents](https://github.com/coding-susemi/omo-primary-agents) | TUI Dashboard, Briefing, Oracle Advisor |
| **OmO TUI Dashboard** | Observability | `full`, `lite` | [coding-susemi/omo-tui-dashboard](https://github.com/coding-susemi/omo-tui-dashboard) | Primary Agents, Coordination, Early Compaction |
| **OmO Briefing Board** | Reporting | `full`, `lite` | [coding-susemi/piomo-briefing](https://github.com/coding-susemi/piomo-briefing) *(planned rename: `omo-briefing`)* | Primary Agents, TUI Dashboard, Susemi Dori |
| **OmO Oracle Advisor** | Governance | `full` | [coding-susemi/oracle-advisor-mod](https://github.com/coding-susemi/oracle-advisor-mod) *(planned rename: `omo-oracle-advisor`)* | Primary Agents, Dots Reviewer, Self-Improvement |
| **OmO Self-Improvement Loop** | Governance | `full` | [coding-susemi/omo-self-improvement-loop](https://github.com/coding-susemi/omo-self-improvement-loop) | Oracle Advisor, Early Compaction, Susemi Dori |
| **OmO Dots Reviewer** | Review | `full` | [coding-susemi/omo-dots-reviewer](https://github.com/coding-susemi/omo-dots-reviewer) | Oracle Advisor, Primary Agents |
| **OmO Early Compaction** | Runtime | `full`, `lite` | [coding-susemi/omo-early-compaction](https://github.com/coding-susemi/omo-early-compaction) | TUI Dashboard, Self-Improvement Loop |
| **OmO Agent Coordination** | Orchestration | `full` | [coding-susemi/omo-agent-coordination](https://github.com/coding-susemi/omo-agent-coordination) | TUI Dashboard, Susemi Dori, Primary Agents |
| **OmO Susemi Dori Superagent** | Orchestration | `full` | [coding-susemi/susemi-dori](https://github.com/coding-susemi/susemi-dori) | Agent Coordination, Briefing, Self-Improvement |

> **Pending Sync:** `subculture-3d-harness` is actively finishing v3.1a in an isolated lane and will be synced into `skills/` after v3.1a lands (marked `status: "pending_sync_v31a"` in `modules.json`).

---

## Synergy Recipes

- **Zero-Popup Windows Workstation:** `rules/headless-browser-default.md` + `rules/headless-subprocess-default.md` + `runtime/py-headless/sitecustomize.py` + `templates/omo.cmd.template` + `skills/agent-browser-local` eliminate stray console and browser popups during unattended multi-lane runs.
- **UI Design -> Build -> QA Loop:** `rules/image-generation-routing.md` + `skills/gflow-cli` + `skills/super-stitch` + `skills/frontend` + `skills/visual-qa` move cleanly from concept art (GPT Image) to pixel-aligned layers/SVGs (Nano Banana) and Before/After regression checks.
- **Autonomous Multi-Lane Engineering:** `rules/workflow-routing.md` + `omo-primary-agents` + `omo-agent-coordination` + `omo-tui-dashboard` + `susemi-dori` scale seamlessly from a 1-file fix to a dependency-ordered `mass-ulw` DAG or `hyperplan`.
- **Resilient Long-Running Sessions:** `omo-early-compaction` + `omo-self-improvement-loop` + `omo-oracle-advisor` + `skills/delivery-loop-guard` prevent context bloat, catch non-converging verify loops, and keep unattended runs bounded.

---

## Verification & Privacy Gate

```bash
# Run the full test suite (Node built-in test runner)
node --test test/*.test.mjs

# Run the secret & PII scanner across all tracked files (must report 0 hits)
node scripts/secret-and-pii-scan.mjs
```

All templates and rules use generic placeholders (`<USER_HOME>`, `%USERPROFILE%`, `<OWNER_DISCORD_ID>`, `<HOME_CHANNEL_ID>`) and zero credentials, tokens, or personal paths are committed.

---

## License & Attribution

- Hub repository: **MIT License** ([`LICENSE`](LICENSE)).
- Bundled upstream skill notices and third-party license acknowledgments: [`ATTRIBUTION.md`](ATTRIBUTION.md).
