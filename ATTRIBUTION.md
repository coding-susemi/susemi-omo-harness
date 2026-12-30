# Attribution & Third-Party Notices

This repository (`coding-susemi/susemi-omo-harness`) is licensed under the MIT License (`LICENSE`).
Certain curated skills bundled under `skills/` incorporate or adapt upstream open-source documentation, design catalogs, and ideas under their respective licenses, as detailed below.

## First-Party / Owner-Authored Components (MIT)

- **`rules/*`**: `headless-browser-default.md`, `headless-subprocess-default.md`, `image-generation-routing.md`, `workflow-routing.md` — authored by `coding-susemi` for OmO / Senpi workstations.
- **`runtime/py-headless/sitecustomize.py`**: Windows `CREATE_NO_WINDOW` subprocess guard (`OMO_HEADLESS_SUBPROCESS=1`) — authored by `coding-susemi`.
- **`templates/*`**: `boot-brief.template.md`, `omo.cmd.template` — sanitized operational templates derived from `coding-susemi` workstation setup and `susemi-dori` workflow conventions.
- **`scripts/install.mjs` & `scripts/secret-and-pii-scan.mjs`**: Zero-dependency Node.js ESM selective installer and secret/PII static scanner — authored by `coding-susemi`.
- **Owner-authored / heavily customized skills**:
  - `skills/gflow-cli` — local Google Flow CLI wiring and headless auto-reauth wrapper (`gflow-auto-reauth.mjs`).
  - `skills/super-stitch` — 4-stage hybrid UI mockup and layer/SVG asset pipeline (`super-stitch-assets.mjs`, `stitch-guardrails-v4.md`).
  - `skills/visual-qa` — Before/After visual QA rubric, HIG checklists, and commercial QA harness scripts (with local v5 upgrades).
  - `skills/motion-graphics-recipes` — Korean tech shorts / kinetic motion graphics recipes and Remotion/Python engine scripts. Binary `.woff2` font files are omitted; SIL OFL 1.1 license files (`OFL-Pretendard.txt`, `OFL-JetBrains.txt`) are preserved for users supplying local font files.
  - `skills/omo-check` — OmO runtime upgrade & custom-patch audit workflow.
  - `skills/delivery-loop-guard` — non-converging verification loop breaker.
  - `skills/agent-browser-local` — isolated Windows headless browser namespace guide.

## Upstream-Derived & Adapted Skills

### 1. `skills/frontend`
- Derived from `@oh-my-opencode/shared-skills` (`oh-my-openagent`) with local OmO / Super-Stitch / 2.5D parallax recipe additions.
- Preserves the complete upstream `skills/frontend/ATTRIBUTION.md` and `skills/frontend/LICENSE-Apache-2.0.txt` (Apache License 2.0) covering vendored design-system references and UI/UX datasets.

### 2. `skills/ulw-research`
- Authored natively for OmO / Senpi (building on `oh-my-openagent` prompt contract and local NotebookLM / overlay extensions).
- Preserves `skills/ulw-research/ATTRIBUTION.md`, which credits upstream research workflow ideas without vendoring third-party source code.

### 3. `skills/asset-pipeline`, `skills/fal-assets`, `skills/showcase-video`
- Based on Universal Modder / OmO game-asset and showcase workflows, upgraded with `coding-susemi` 2026-12-30 two-stage image routing (GPT Image `gpt-image-2.6` for macro form/concept vs. Nano Banana for pixel-exact alignment).

## Explicitly Excluded Third-Party & Active-Lane Packages

- **`anthropic-*` & `astryx-design-system`**: External third-party skill packages are intentionally omitted; install them directly from their respective upstream publishers.
- **`subculture-3d-harness`**: Currently under active v3.1a development in a separate lane; excluded from this initial push and tracked as `pending_sync_v31a` in `modules.json`.
- **`omo-app-mods`**: Intentionally omitted from this hub catalog per owner directive.
- **External companion modules (`modules.json`)**: Linked by GitHub repository URL and pinned commit SHA rather than vendored; each companion repository carries its own license (`susemi-dori` builds on `sisyphuslabs/dori-superagent`).
