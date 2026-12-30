# Image Generation Model Routing (Macro Concept vs Pixel-Exact Alignment)

Match the image generator to the precision requirement of the asset (owner rule, 2026-12-30):

1. **GPT Image (`gpt-image-2.6` ONLY via `generate_image` / `gpt-image-gen`) — Macro Form & Concept First**
   - Always use **`gpt-image-2.6`** (retire legacy `gpt-image-1` / `1.5` / `2` endpoints).
   - Best for: overall silhouette, character/world concept art, mood/lighting exploration, material studies, side-by-side layout drafts, and dense typography.
   - Known limit: introduces subtle pixel-level drift on strict grids (tilesets, multi-frame sprite sheets, or costume overlays that must register frame-for-frame). Do NOT use alone for pixel-exact frame registration.

2. **Nano Banana (`gflow` Nano Banana 3 `nano3` / `fal-ai/nano-banana-2/edit`) — Pixel-Exact Alignment & Multi-Frame Registration**
   - Best for: tilesets, pixel-grid assets, multi-frame character sprite sheets, frame-accurate costume/equipment overlays (e.g., matching a 46-frame sprite sheet with zero registration offset), consistent recolors/variants, and pixel-aligned RGBA layer/SVG decomposition (`gflow image layers` / `svg`).

3. **Default Two-Stage Game/UI Asset Pipeline ("GPT Draft -> Gemini Production Resource")**
   - **Stage A (Concept & Form):** Lock overall silhouette, style, and composition with **GPT Image** (`gpt-image-2.6`).
   - **Stage B (Pixel-Aligned Production via Gemini / Nano Banana):** Feed the GPT Image draft or base sprite sheet into **Nano Banana (Gemini image engine)** to refine into production-ready, pixel-aligned tiles, costumes, animation frames, or aligned RGBA layers.
   - **Stage C (Engine Fit & Automation via Gemini + `asset-pipeline`):** Run `asset-pipeline` (`um sprite ...`) and engine-packing scripts with **Gemini (`Sisyphus`/`Atlas`)** to finalize frame grids, alpha edges, and palettes before shipping.

4. **Proactive Nano Banana 3 Layer Decomposition (`gflow image layers` / `image svg`)**
   - Whenever a web hero/2.5D parallax page, game UI/HUD, motion-graphics scene, or research cutaway diagram benefits from independent depth/animation/compositing layers, **proactively decompose into aligned RGBA layers (`gflow image layers`) or layered SVG (`gflow image svg`)** via `super-stitch-assets.mjs` / `gflow-auto-reauth.mjs` instead of shipping one flat raster image.
   - Both `layers` and `svg` report **0 Veo credits** on the owner's paid Google AI plan (`pptx` is 100% local/free); always verify `hasTransparentPixels` + `allRastersAligned` in `super-stitch-manifest.json` before treating layers as transparent.

Guardrail: Preserve `gflow-cli` NO-SPEND and paid-API approval boundaries — routing decides *which* model to use once generation is approved, never authorizes unapproved spend.
