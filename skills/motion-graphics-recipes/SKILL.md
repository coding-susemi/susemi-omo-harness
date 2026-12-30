---
name: motion-graphics-recipes
description: 영상 제작 허브 v2.1. Use for motion graphics, vertical 9:16 Korean tech shorts, explainers, intros, title sequences, selecting a Lemo-Opuscar style or verifying a render. Routes broadcast edits, trailers and source generation to dedicated skills.
---

# 영상 제작 허브 v2.1

비포·애프터, 12단계 WebGL 재질 설명, 털수세미 인트로·막간·엔딩, 가로/세로 키네틱 자막은 [레드 시그니처](references/red-signature.md)부터 읽는다. 방송 원본 컷편집과 포장 렌더는 분리한다.

| 원하는 결과 | 담당 | 여기서 할 일 |
|---|---|---|
| 모션그래픽·인트로·타이틀·설명 영상 / 9:16 테크 쇼츠 | **motion-graphics-recipes** | 화풍 기반 영상은 §1–5, 발화 중심 쇼츠는 아래 스튜디오 |
| 방송·스트리머 하이라이트, 예능 자막, 비트 싱크 매드무비 | **madmovie-variety-editing** | 그쪽 최신 편집·음성·출처 기준이 정본. 세로라도 방송 재편집이면 이쪽 |
| 게임 모드·앱 데모, 트레일러, 실제 클립 컷편집 | **showcase-video** | 실사용 장면을 먼저 확보하고 필요할 때만 여기서 타이틀 제작 |
| Veo 영상, Nano Banana 3 이미지, 음성·SFX 원천 생성 | **gflow-cli** | 단독 편집기가 아닌 하위 어댑터. 비용·외부 전달 확인 후 필요한 소스만 생성 |

## 9:16 쇼츠 스튜디오 · 말부터 만들기

프로젝트 폴더에서 실행한다. 먼저 `shorts-engine/STYLE.md`의 시간·색상·안전영역과 §4의 검수 절차를 읽는다. 대본과 화면 문구는 `shorts-engine/demo.json`을 프로젝트에 복사해 수정한다. 각 실행은 **새 전용 출력 폴더** 사용(동명 산출물 교체). 원본은 출력 폴더 밖에 보관한다.

~~~bash
# OMO 기준. Codex는 <USER_HOME>/.codex/skills/motion-graphics-recipes/shorts-engine 사용.
engine='<USER_HOME>/.omo-stable-500/home/.omo/agent/skills/motion-graphics-recipes/shorts-engine'
# 고정 공개 예문만 무료 Edge로 합성(문장 전송). 로컬 음성은 demo에도 --local 사용 가능.
python "$engine/studio.py" demo ./film-demo
# 사용자 대본은 본인 녹음이 기본. QHD가 필요하면 --width 1440 추가.
python "$engine/studio.py" make ./film-local --script ./script.json --local ./narration.wav
# 문장 외부 전송을 승인받은 경우만
python "$engine/studio.py" make ./film-tts --script ./script.json --edge
~~~

- 입력은 장면 배열. voice(발화), title/second(두 줄), ghost(장식), file/code(합성창), accents(0부터 세는 강조 어절 번호). 장면은 발화 순서대로, 첫 반전은 3초 안, 마지막은 약 3초 행동 유도. media는 선택: 출력 폴더에 미리 둔 영문 파일명(공백·경로 없이 PNG/JPEG/WebP 또는 MP4/MOV/WebM). 3D는 선렌더한 클립으로. 클립은 무음, 각 장면 시작부터 표시한다.
- 로컬 입력 또는 gflow Edge +15% → FFmpeg 무음 컷(80ms) → 로컬 faster-whisper small CPU → word_timestamps.json → 30fps 장면·자막·48kHz SFX(프레임당 1600샘플), 직접 합성한 반주 -16dB 덕킹 → Remotion renderFrames → FFmpeg → qa_gate.py. 발화와 인식 문자가 다르면 추측하지 않고 중단. whisper.json을 녹음과 대조한 뒤 대본/발음을 고쳐 다시 만든다.
- 출력: demo-short-1080x1920.mp4 또는 demo-short-1440x2560.mp4, demo-short-discord-preview.mp4, demo-short-qa-sheet.jpg, *.qa.json, *.layout.json. PASS와 실제 시트를 모두 확인한다. 정지 ≤0.8초, -14±0.8 LUFS, ≤-1 dBTP, 자막·핵심 요소 영역 및 한글 글리프 검사, 150ms 이상 무음 비율 보고. 배치 오차 0샘플과 인코딩 후 상관 측정(≤48샘플)을 구분한다. 프리뷰는 원본 배치 기준이다.
- 이 PC: Python 3.12, FFmpeg, Node, Chrome, 로컬 Whisper small 캐시, <USER_HOME>/tools/video-studio-v2(오디오·Edge 격리 의존성), <USER_HOME>/orca/projects/openchatcut-piomo/OpenChatCut/node_modules(Remotion·renderer·bundler 각 4.0.542). 대체 경로는 SHORTS_MODULES, SHORTS_CHROME. 모델이 없으면 용량·네트워크 승인 후 1회: `python -c "from faster_whisper import WhisperModel; WhisperModel('small',device='cpu',compute_type='int8')"`. 자동 설치 금지.
- Pretendard / JetBrains Mono의 OFL은 fonts/에 보존. 설치된 Remotion LICENSE.md 기준 개인·직원 3명 이하 영리 조직·비영리 조직은 무료 상업 영상 가능, 그 외 계약 확인. 음성 서비스와 소스 이용권은 별개. 로컬 렌더가 필요하면 --local을 지정한다. 외부 게시·업로드는 별도 승인이다.

## 1. What is installed (read-only source, 2026-12-08)

| Item | Value |
|---|---|
| Clone | `<USER_HOME>/tools/lemo-opuscar` (upstream `https://github.com/lemomo-ai/lemo-opuscar`, MIT code + CC docs) |
| Commit | `439b98af08b04400f8fd8a8dd19cd773c0c96532` (2026-11-26, shallow single-branch, no tags) |
| Inventory | 99 styles in 15 categories; `styles/_template/` is a blank scaffold, not a style |
| Style index | `references/style-catalog.md` in this skill (generated from `styles/*/style.json` on disk) |
| Dependencies | **not installed in the clone** - `node_modules/` is absent; `playwright-core` and `three` are declared in `package.json` |
| Setup script | `plugin/skills/lemo-opuscar/scripts/setup.sh` exists and was **not run** (it clones/updates `~/lemo-opuscar` and installs npm deps) |
| Toolchain on this PC | Node 24.12.0, Python 3.12.10, ffmpeg 8.1.1 - see §5 for the working copy |

Treat the clone as read-only. Never edit it, never `git pull` it, never run its `setup.sh` without the
owner's explicit approval, and never copy the prompt pack into another repo or product (see section 6).

## 2. Adjacent surfaces and style-library routing

| Ask | Take this path | Do not use |
|---|---|---|
| Web page hero, UI micro-motion, scroll reveal | `frontend` skill + CSS/WAAPI (0 KB); Motion `mini` (3.4 KB gzip) only if CSS cannot express it | Lemo-Opuscar, HyperFrames, Lottie/Rive |
| Style-led film, promo, title sequence, launch film | This skill: choose a style, then the library workflow (section 3) | Web animation libraries |
| Editing an existing OpenChatCut timeline | OpenChatCut (already Remotion 4.0.542 based) | This skill for the edit itself |
| 3D B-roll, character, VFX, warped camera moves | `formframe-3d` | This skill |
| Game-capture montage or trailer cut | `showcase-video` | This skill |
| HTML page recorded to MP4 for broadcast | HyperFrames (not installed; telemetry is ON by default) | This skill |
| Standalone still-frame QA, frame comparison, OCR | local vision endpoint or `visual-qa` | This skill |

One line: **web is CSS, style-led film is Lemo-Opuscar, voice-first shorts use this studio, timeline edit is OpenChatCut, 3D is FormFrame.**

A Lemo-Opuscar style is a look, not an editor. If the user wants a "video maker", do not install this as
the editor; produce shots here and hand the cut to OpenChatCut or ffmpeg.

## 3. Choose a style, then follow the library's own workflow

1. Look the style up in `references/style-catalog.md` (English name, Chinese name, former name, folder, or
   "suits"). Folder names are the stable key.
2. Read `styles/<folder>/STYLE.md` first - 11 sections, and the authority for that look. Then
   `styles/<folder>/DEMO.md` and `styles/<folder>/style.json`.
3. Read `AGENTS.md` (Start / Style and story / Finding the style / Workflow / Where things go) and
   `DIRECTOR.md` for directing, `TECHNIQUE.md` for the technical build. Follow them as written.
4. The library's workflow, verbatim in shape: **Brief** (one round of questions, then defaults) ->
   **Treatment** (`TREATMENT.md` in the project folder before opening the demo) -> **Look** (style frames
   with the real drawing code, checked against `STYLE.md`) -> **Storyboard only if the user asked** ->
   **Produce** (voice -> score -> animation -> mix -> render) -> **Self-check and deliver**.

Write files in English like the library; talk to the user in their language. Report progress in their
language. Go back to the user only for a decision or something only they can provide.

## 4. The four-stage recipe (use for any motion job, library style or not)

The library supplies the looks; these stages supply the discipline. State the tolerance in stage 2 so
stage 4 has something to fail against.

1. **Frame analysis.** Take reference frames (user-supplied, a demo still, or a screen capture) and write
   down what is measurable: composition, typeface class and size ratio, palette as hex, motion direction
   and amplitude, cut rhythm. Separate what you measured from what you inferred; never name a style from
   memory when a `STYLE.md` is one read away.
2. **Numeric effect spec table.** One table, one row per shot: seconds, fps, easing, translate/scale in px
   or %, rotation, colour values, hold time, and the tolerance (default +/-20% unless the user sets
   another number). If the job spends paid image or video credits, get the table approved before spending
   them. A spec the user cannot read is not a spec.
3. **Asset + code motion.** Generate or collect assets (image generation lives in `gflow`, not the local
   text-only endpoint), then build the motion in code in the library's idiom: one timeline drives
   everything, the picture is a function of time, fonts and assets are declared with credits. Three styles
   (`comic-history`, `manga-panels`, `text-flash-cuts`) need an external image generator; without one,
   offer another style - do not draw a stand-in for the generated character art.
4. **Numeric verification.** Run the same measurement code on the result that produced the spec, compare
   row by row, and report the table with pass/fail per row. Re-render only the rows that miss. Claiming
   "looks right" without the comparison table is not verification.

## 5. Lemo production path (isolated runtime, 2026-12-30)

Where things go: a clone keeps films in `films/<name>/`; in skill mode the project folder is `<name>/` in the
folder the user started from (lowercase letters, digits, hyphens). Whatever the shape, the renderer's first
argument is the folder that holds the film's `index.html`; for a library demo that is `styles/<slug>/demo`.
Use a writable project copy, not the read-only clone. Run from the isolated runtime, with the page's `window.READY` and `window.render(t)` in place:

```bash
cd "<USER_HOME>/tools/video-studio-v2"
node core/render/still.mjs "<demo dir>" 1.5 12 --range 0:50:2        # review stills -> <demo dir>/stills/
node core/render/video.mjs "<demo dir>" --fps 24 --workers 2        # -> <demo dir>/out/video.mp4
python core/render/sheet.py "<out.jpg>" "<img1>" "<img2>" --cols 4   # contact sheet
sh core/render/mux.sh "<video.mp4>" "<mix.wav>" "<out.mp4>" 24     # loudness + grain mux
```

`core/render/serve.mjs` is a module (imported by `page.mjs`), not a CLI; do not run it directly. `TREATMENT.md`,
`mix.wav`, voice and music files live in the project folder, never in `styles/`.

The separate runtime contains core/, playwright-core and three. Verified a local still (node core/render/still.mjs probe 1 --out <output>) and procedural SFX, not all style demos. Keep clone-relative assets available in the working copy. Check each demo’s credits and paths before running. No automatic installs or clone updates.

## 6. Licence and attribution (from `LICENSE` at the pinned commit)

Read the file itself before delivering anything commercial. Summary:

| Material | Licence | What it means here |
|---|---|---|
| Code (`core/`, `tools/`, `styleboard/`, `plugin/`, demo code) | MIT | Use and adapt freely; keep the notice |
| Docs - every `*.md` incl. `STYLE.md`, `DEMO.md`, READMEs | CC BY-NC 4.0 | Non-commercial sharing; plus the additional permission below |
| Image-generation prompts (`styles/*/demo/prompts/`, a few named tool files) | CC BY-NC 4.0 | Same as docs |
| Demo films, subtitles (`*.srt`), posters and stills | CC BY 4.0 | Credit required when shared |
| Third-party material inside demos (footage, music, fonts, models, maps) | their own terms | Check each `demo/CREDITS`; never assume a licence for it |

- **Additional permission for the docs:** the copyright holder grants the user and the people working on
  a film (staff, contractors, the client) the right to read, follow, copy and adapt the docs to make their
  own films, commercial and client films included, and to include adapted versions in that film's project
  files. It does **not** grant sharing the docs beyond those people or selling them.
- **Films you make are yours**, commercial ones included, and need no credit - but third-party material in
  them keeps its own terms.
- **Red line:** do not redistribute, resell or repackage the guide/prompt pack itself, whole, in part or
  adapted, as a product or service. That needs a commercial licence from the copyright holder.
- **Credit format when sharing library-derived material:** "Lemo-Opuscar by Lemomo (LemoLab)", link to the
  repository, name and link the licence (CC BY-NC 4.0 for docs, CC BY 4.0 for films and pictures), and say
  if you changed it. Contributed styles keep their authors: "Memphis Diorama by EianLu, in Lemo-Opuscar by
  Lemomo (LemoLab)" and "Crayon World 3D by 2nd1st, in Lemo-Opuscar by Lemomo (LemoLab)".
- **Exclusions:** the Anthropic character "Clawd" (design and name) is not licensed; third-party product
  names, logos and trademarks are not licensed; six narration tracks in demos (Chalkboard, Circuit Board,
  Tabletop App Flythrough, Isometric People Scene, Scratchboard Long Take, Broadcast News Package) are TTS
  output under the voice service's terms and are excluded from every licence in the file.

## 7. Hard rules

- Never run `setup.sh`, `curl ... | bash`, or `npx skills add` for this library, and never install
  `direkturcrypto/remotion-opus-skill` (asks for API keys in chat), `phamthanhnghia/remotion-agent-skills`
  (no licence), or `Liamrjohnston/remotion-motion-graphics-skill` (curl-to-bash of a moving branch).
- Never edit the clone, never add a remote, never push. Film projects go in the user's project folder,
  never inside `styles/`.
- Do not paste `STYLE.md`, `DEMO.md` or prompts into another repo, a public gist, or a paid product.
- Do not claim a render, a style match or a licence review you did not run. Quote the command and its
  output, or mark it "not run".
- Report counts from disk (99 styles, 15 categories, 88 with `.srt`, 3 needing image generation) - the
  catalog is regenerated from `style.json`, so do not hand-type numbers anywhere else.

## 8. Self-check before delivery

- [ ] Read the selected style’s `STYLE.md` or `shorts-engine/STYLE.md` for voice-first shorts.
- [ ] `TREATMENT.md` exists in the project folder before production code.
- [ ] Spec table has numbers and a tolerance; verification table compares against it.
- [ ] Every credit line and licence statement matches `LICENSE` and the demo's `CREDITS`.
- [ ] No file written inside the clone; no dependency installed without approval.
- [ ] Output path and what was run vs not run are stated in the final report.
