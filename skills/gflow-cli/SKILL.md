---
name: gflow-cli
description: Drive Google Flow (Veo/Imagen/Nano Banana 3) via the local gflow CLI (v0.124.0) without keeping an MCP server running. Load when checking Flow credits, projects, models, characters, media downloads, instructions, local narration/video assembly, or — when owner-approved — Nano Banana 3 image generation (nano3, 1k/2k, thinking-level, locked to --provider flow), RGBA layer decomposition (image layers), layered SVG extraction (image svg / pptx), and 2K/4K/8K image upscaling. Enforces the owner's NO-SPEND guardrail and --provider gemini ban by default.
---

# gflow CLI (Local Wiring — v0.124.0, NO-SPEND Default)

Binary: `<USER_HOME>/.local/bin/gflow.exe` (`gflow, version 0.124.0`, migrated from MCP to pure Skill+CLI on 2026-12-19 to eliminate 2.2 KB per-session `<mcp_instructions>` overhead).

## Strict NO-SPEND Guardrail

- **Do NOT execute credit-spending or quota-spending generation commands** (`image t2i/i2i/batch/upscale`, `video` generation/upscale/extend/edit, `movie`, `run` batch generation) unless the owner explicitly approves running them in the current session.
- Always inspect `gflow credits user` / `gflow capabilities` first if unsure whether an operation spends Veo credits or daily image quotas.
- Note on v0.124.0 Nano Banana 3 extractors: `gflow image layers` and `gflow image svg` report **0 Veo credits** (paid Google AI plan required), and `gflow image pptx` is **100% local & credit-free**. Still invoke `layers`/`svg` only when the current task calls for UI/asset decomposition.
- **`--provider flow` Lock & `--provider gemini` Ban (Mandatory):** **NEVER pass `--provider gemini`** on any `gflow` command — as `gflow image t2i --help` and `gflow image i2i --help` warn, `--provider gemini` bills directly to `GEMINI_API_KEY` (paid API usage outside the Flow subscription). Always lock owner-approved `image t2i` and `image i2i` calls to `--provider flow`:
  - `super-stitch-assets.mjs` enforces `--provider flow` programmatically on `t2i` (and rejects `--provider gemini`).
  - `gflow-auto-reauth.mjs` is frozen in Phase D1 and forwards raw CLI args unchanged, so direct `i2i` (and `t2i`) invocations through `gflow-auto-reauth.mjs` **MUST** explicitly pass `--provider flow` per this doc-level guardrail.
- **Subcommand `--provider` Scope (Verified via Live `0.124.0` `--help`):** Only `gflow image t2i` and `gflow image i2i` accept `--provider [flow|gemini]`. **`gflow image layers`, `gflow image svg`, and `gflow image upscale` do NOT accept `--provider`** — never pass `--provider` to them (they execute exclusively on Flow and reject unknown options).

## Zero-Credit & Local Commands

```powershell
# Status & discovery (0 credits)
& "<USER_HOME>/.local/bin/gflow.exe" --version
& "<USER_HOME>/.local/bin/gflow.exe" auth status
& "<USER_HOME>/.local/bin/gflow.exe" auth renew
& "<USER_HOME>/.local/bin/gflow.exe" credits user
& "<USER_HOME>/.local/bin/gflow.exe" credits list
& "<USER_HOME>/.local/bin/gflow.exe" project list
& "<USER_HOME>/.local/bin/gflow.exe" models
& "<USER_HOME>/.local/bin/gflow.exe" tools
& "<USER_HOME>/.local/bin/gflow.exe" capabilities
& "<USER_HOME>/.local/bin/gflow.exe" doctor

# Wrapper with automatic 1x headless renew on session expiry (preferred for all Flow calls)
node "<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/gflow-cli/gflow-auto-reauth.mjs" credits user

# Characters, media, instructions & local credit-free conversion
& "<USER_HOME>/.local/bin/gflow.exe" character --help
& "<USER_HOME>/.local/bin/gflow.exe" media --help
& "<USER_HOME>/.local/bin/gflow.exe" download --help
& "<USER_HOME>/.local/bin/gflow.exe" instructions --help
& "<USER_HOME>/.local/bin/gflow.exe" image pptx --help

# Local audio / voice / docs
& "<USER_HOME>/.local/bin/gflow.exe" audio --help
& "<USER_HOME>/.local/bin/gflow.exe" voice --help
& "<USER_HOME>/.local/bin/gflow.exe" docs --help
```

## v0.124.0 Image Models & Capabilities (Owner-Approved Generation / Extraction)

Verified via `gflow models` on `0.124.0` (retirement dates are Flow's):

| Model ID | Flow Name | CLI Aliases | Max Refs | Flow Retires On | Notes |
|---|---|---|---|---|---|
| `BELUGA_THINKING_MED` | **Nano Banana 3** | `nano3`, `nano-3` | 14 | `-` | Flagship image model on `--provider flow`; supports `--resolution 1k\|2k`, `--thinking-level low\|medium\|high`, and **8K upscale** on Flow Ultra |
| `NARWHAL` | Nano Banana 2.1 *(labs last showed Nano Banana 2)* | `nano2`, `nano21`, `nano2.1`, `nano-2.1` | 10 | `-` | Default alias (`nano2`) on `--provider flow` |
| `HARBOR_SEAL` | Nano Banana 2 Lite | `nano2-lite` | 3 | `-` | Lightweight on `--provider flow` |
| `GEM_PIX_2` | Nano Banana Pro | `nano-pro` | 10 | `2026-12-22` (retired) | **Retired on Flow past `2026-12-22`**; `0.124.0` lists `GEM_PIX_2` as `only through --provider gemini`, which is **FORBIDDEN** under the `--provider flow` lock (`GEMINI_API_KEY` paid billing) |

*(Note: `IMAGEN_3_5` / `image4` / `imagen4` is no longer present in `gflow 0.124.0` `models` or `t2i`/`i2i --model` choices. `NARWHAL`, `HARBOR_SEAL`, and `BELUGA_THINKING_MED` also appear under `--provider gemini` in `gflow models`, but `--provider gemini` is strictly banned — always stay on `--provider flow`.)*

Supported aspects (`t2i`/`i2i`): `9:16`, `16:9`, `1:1`, `4:3`, `3:4`, `8:1`, `4:1`, `21:9`, `3:2`, `5:4`, `1:8`, `1:4`, `2:3`, `4:5` (`image svg` supports `1:1`, `9:16`, `16:9`, `3:4`, `4:3`).

### Nano Banana 3 Commands (Always Invoke via `gflow-auto-reauth.mjs` or `super-stitch-assets.mjs`)

```powershell
$REAUTH = "<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/gflow-cli/gflow-auto-reauth.mjs"
$SUPER_STITCH = "<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/super-stitch/scripts/super-stitch-assets.mjs"

# 1. Text-to-Image with Nano Banana 3 (native 1k/2k + thinking level; ALWAYS lock --provider flow)
node $REAUTH image t2i "<prompt>" --provider flow --model nano3 --aspect 9:16 --resolution 2k --thinking-level high --out "<dir>" --json

# 1b. Image-to-Image with Nano Banana 3 (ALWAYS pass --provider flow explicitly on direct gflow-auto-reauth.mjs calls)
node $REAUTH image i2i "<prompt>" --provider flow --model nano3 --ref "<local_image_or_media_uuid>" --aspect 16:9 --resolution 2k --thinking-level high --out "<dir>" --json

# 2. Image -> Aligned Background + Transparent RGBA PNG Layers (Nano Banana 3 Extract, 0 Veo credits, paid AI plan; NO --provider flag)
node $REAUTH image layers "<local_image_or_media_uuid>" --out-dir "<dir>" --json
node $REAUTH image layers "<local_image_or_media_uuid>" --prompt "Split into background, HUD rings, and bottom buttons" --out-dir "<dir>" --json

# 3. Layered SVG Extraction (vector text/groups + RGBA raster layers, up to 14 combined --image/--ref, 0 Veo credits, paid AI plan; NO --provider flag)
node $REAUTH image svg "<prompt>" --image "<base_image_or_uuid>" --aspect 9:16 --out-dir "<dir>" --json
# Pass --embed to inline layer PNG/JPEG bytes as base64 data: URIs inside the SVG (or --no-embed for companion files)

# 4. Layered SVG -> Editable PowerPoint (.pptx, 100% local, credit-free; requires [pptx] extra)
& "<USER_HOME>/.local/bin/gflow.exe" image pptx "<dir>/scene_layered.svg" --out-file "<out>.pptx" --json

# 5. Upscale Flow-Generated Image to 2K / 4K / 8K (MEDIA_ID from `gflow data list images`; 4K/8K require Flow Ultra; 8K is for Nano Banana 3; NO --provider flag)
node $REAUTH image upscale "<media_uuid>" --scale 8k --out "<dir>" --json
```

### 2-Stage Subscription RGBA Contract

- **No 1-Shot Transparent RGBA Flag in `t2i` / `i2i`:** Verified against `gflow 0.124.0` (`image t2i --help` and `image i2i --help`), neither `t2i` nor `i2i` supports a 1-shot transparent background / RGBA output flag (and `i2i` uses `--ref` references without a binary `--mask` channel).
- **Mandatory 2-Stage Subscription RGBA Pipeline ($0 API cost, Flow subscription only):**
  1. **Generate Base / Subject (`t2i` or `i2i`):** Run owner-approved `t2i` or `i2i` with `--provider flow --model nano3` (`super-stitch-assets.mjs t2i` locks `--provider flow` programmatically; direct `gflow-auto-reauth.mjs` `i2i`/`t2i` calls must pass `--provider flow` explicitly). For standalone foreground cutouts, generate against a clean contrasting solid backdrop to minimize edge bleed.
  2. **Decompose to RGBA Layers (`layers` / `svg`, 0 Veo credits, NO `--provider` flag):** Extract aligned RGBA PNG layers via `gflow image layers` (default for full-frame or dense scenes; avoids ~120s `NY6MHc` timeout on full-screen `svg`) or `gflow image svg` (best for focused crops, icons, badges, and diagrams).
  3. **Local Fringe Cleanup & Alpha Inspection ($0, 100% offline):** Run `super-stitch-assets.mjs` local RGBA checks before shipping:
     ```powershell
     node $SUPER_STITCH clean-rgba "<layer.png>" --out "<clean.png>" --bleed 0,0,0
     node $SUPER_STITCH inspect-alpha "<clean.png>"
     ```
     (`clean-rgba` also supports `--flip-x`, `--min-neighbors`, `--window-radius`, `--split-left`, `--split-right`; verify real transparency, anchored edges, and visible spans with `inspect-alpha` and/or `inspect <dir>` -> `super-stitch-manifest.json`.)
  4. **Optional 4K/8K Upscale (NO `--provider` flag):** When a 4K plate is required beyond `t2i`/`i2i`'s native `1k`/`2k` ceiling, run `node $SUPER_STITCH upscale "<media_uuid>" --scale 4k --out-dir "<dir>"` (or `node $REAUTH image upscale "<media_uuid>" --scale 4k --out "<dir>" --json`; Flow Ultra required for `4k`/`8k`).
- **Honest Trade-off:** Because `layers` decomposes an already-composited image, occluded background pixels are inpainted estimates. For clean 2.5D parallax scenes, generate the background plate separately from standalone foreground cutouts, extract with `layers`, and finish edges with `clean-rgba --bleed`.

### When to Route to Nano Banana 3 vs GPT Image (Owner Rule, 2026-12-30)

- **Use Nano Banana 3 (`nano3`, up to 14 refs, `i2i`/`layers`/`svg`)** when **pixel-level or multi-frame registration** matters: tilesets, sprite-sheet costume/equipment overlays matching existing animation frames with zero drift, consistent frame variants, and aligned RGBA layer decomposition.
- **Use GPT Image (`gpt-image-2.6`)** first for **macro form, silhouette, and overall concept exploration** (avoid using GPT Image alone for strict pixel-grid tiles or multi-frame costume alignment; lock concept with GPT Image, then feed the base/frame sheet to `nano3`).

For UI design workflows that combine `nano3` `t2i` / `layers` / `svg` / `upscale` with automatic SHA-256 + RGBA alpha pixel verification and `super-stitch-manifest.json`, prefer the companion `super-stitch` skill (`<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/super-stitch/scripts/super-stitch-assets.mjs`).

## Mandatory Auto-Renew on Session Expiry (Owner Standing Rule, 2026-12-21)

When `gflow` fails with a Flow session-expiry signal (`Signed in to Google, but not to the Flow app`, `auth_migrated_fallback_not_signed_in`, `session expired`, `unauthenticated`):
1. **Do NOT stop and report session expiry to the owner.**
2. **Immediately run headless renewal (0 credits)** and retry the original command once:
   ```powershell
   & "<USER_HOME>/.local/bin/gflow.exe" auth renew
   ```
   Or invoke commands directly through the bundled auto-reauth wrapper:
   ```powershell
   node "<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/gflow-cli/gflow-auto-reauth.mjs" <args...>
   ```
3. Only fall back to interactive Chrome login if headless `gflow auth renew` itself fails (Google revoked the saved session):
   ```powershell
   & "<USER_HOME>/.local/bin/gflow.exe" auth login --browser chrome
   ```
