# Lemo-Opuscar style catalog (on-disk index)

- Source clone: `<USER_HOME>/tools/lemo-opuscar` (read-only reference; do not edit)
- Upstream: https://github.com/lemomo-ai/lemo-opuscar
- Pinned commit: `439b98af08b04400f8fd8a8dd19cd773c0c96532` (latest commit 2026-11-26)
- Generated: 2026-12-08 from `styles/*/style.json` on disk. Names, numbers, categories, demo films and "suits" are copied from those files, not invented.
- Inventory: **99 styles in 15 categories**. `styles/_template/` is a blank scaffold ("My Style"), not a style; exclude it from counts.

## Per-style layout

Every style lives in `styles/<folder>/` with the same shape:

| File | What it holds |
|---|---|
| `STYLE.md` | The style prompt to follow: 11 sections (essence and what it is not, materials and rendering, colour logic, type and subtitles, motion quality, camera grammar, sound palette, native moves, pitfalls, engine, variation space) |
| `DEMO.md` | How that style's own demo film was made |
| `style.json` | Metadata: `num`, `en`, `cn`, `category_en`, `film`, `line`, `uses`, `frame_sec`, `dur` (plus `aka` / `needs` on some) |
| `poster.jpg` | Poster frame (CC BY 4.0) |
| `<folder>.srt` | Demo subtitles — present on 88 of 99 styles only (see "Styles without .srt") |
| `demo/` | Full demo source: `build.sh`, `film.js`, `index.html`, `engine/`, `fonts/`, `stills/`, plus per-style `music/`, `tools/` and similar |

Read `STYLE.md` before writing any code; it is the authority for that look. `DEMO.md` and `demo/film.js` are the worked example. Nothing renders until the library's own dependencies (`playwright-core`, `three`) are installed — see the skill's "Production path" section.

## How to look a style up

1. Find the row below by English name, Chinese name, folder, former name, or by what you are making ("suits").
2. Read `styles/<folder>/STYLE.md`, then `styles/<folder>/DEMO.md` and `styles/<folder>/style.json`.
3. The upstream generated index `styles/README.md` also lists every style's former names; keep it read-only.
4. A legacy name that is not a folder maps through the "Former / alternate names" table below.

## Categories at a glance

- Edit & Documentary · 剪辑纪实 — 8
- Painting & Illustration · 绘画插画 — 5
- Sketch & Board · 速写板书 — 7
- Traditional Crafts · 传统工艺 — 7
- Print & Printmaking · 印刷版画 — 8
- Cartoons · 卡通动画 — 6
- 3D & Miniature · 三维微缩 — 8
- Graphic & Type · 平面排版 — 8
- Line Diagrams · 线稿图解 — 8
- Film & Tape · 胶片录像 — 5
- Screens & Interfaces · 屏幕界面 — 6
- Instruments & Evidence · 仪器实证 — 8
- Light & Lines · 光线路迹 — 5
- Data & Maps · 数据地图 — 6
- Games · 游戏 — 4

## Edit & Documentary · 剪辑纪实 (8)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 01 | Caption News | 字幕新闻 | `caption-news` | The Bee Ledger | Social news; Report explainers; Data shorts |
| 02 | 1920s Newsreel | 1920s 新闻影片 | `newsreel` | Knock-Knee Alert | History stories; Fads & eras; Anniversaries |
| 03 | Live Countdown Split-screen | 实时倒计时分屏 | `countdown` | Counting Itself Down | Launches; Countdowns; Live events |
| 04 | City Symphony | 城市交响曲 | `city-symphony` | One Day in New York | City films; Music montages; Openers |
| 05 | Visual Investigation | 视觉调查 | `visual-investigation` | The Hindenburg: Four Minutes, 32 Seconds | Reconstructions; Fact-checks; Incident reports |
| 06 | Constructivist Montage | 构成主义蒙太奇 | `kino-montage` | 410 Days | Industry histories; Milestones; Collective effort |
| 07 | Sports Telestrator | 体育战术板 | `telestrator` | Freeze Frame | Sports analysis; Match recaps; Coaching |
| 08 | Broadcast News Package | 电视新闻包装 | `news-package` | The Week in AI | News round-ups; Bulletins; Market updates |

## Painting & Illustration · 绘画插画 (5)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 09 | Crayon Picture Book | 蜡笔儿童绘本 | `crayon-book` | The Moon Can't Sleep | Picture books; Bedtime stories; Kids' learning |
| 10 | Watercolor Brush | 水彩笔刷 | `watercolor` | Follow the Rain | Nature documentary; Travel; Science explainers |
| 11 | Impasto Oil Painting | 油画厚涂 | `impasto` | The Colour of Rain | Music videos; Art & culture; Emotional ads |
| 12 | Urban Sketch · Pen & Wash | 钢笔淡彩 | `urban-sketch` | Where the Wind Went | City & travel; Architecture; Lifestyle brands |
| 13 | Colored-Pencil Science Illustration | 彩铅科普插画 | `colored-pencil` | The Other Half | Natural-science cutaways; Picture-book explainers; Hidden structures and processes |

## Sketch & Board · 速写板书 (7)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 14 | One-line Drawing | 一笔画 | `one-line` | The Line That Never Lifted | Brand stories; Life milestones; Minimal ads |
| 15 | Whiteboard Explainer | 白板讲解 | `whiteboard` | Einstein in Your Pocket | Explainers; Online courses; Science |
| 16 | Chalkboard | 黑板粉笔 | `chalkboard` | The Story of Chinese Characters | Word origins; Myth-busting; Lessons |
| 17 | Sketchnote | 视觉笔记 | `sketchnote` | How Bees Make Honey | Lecture notes; Science explainers; One-page summaries |
| 18 | Stick-figure Explainer | 火柴人讲解 | `stick-explainer` | Six Hands Away | Science explainers; Networks & social ideas; Data comparisons |
| 19 | Tablet Sketch Explainer | 平板速写讲解 | `ipad-sketch` | From Cherry to Cup | Food & drink explainers; Craft and how-to; Lifestyle science |
| 20 | Marker on Paper | 马克笔白纸速写 | `marker-paper` | How Far Can You See? | Worked problems; Science explainers; Lessons |

## Traditional Crafts · 传统工艺 (7)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 21 | Chinese Ink Wash | 中国水墨 | `ink-wash` | The Swordsman and the River | Wuxia; Cultural brands; Poetry |
| 22 | Shadow Puppetry | 皮影戏 | `shadow-puppet` | Hou Yi Shoots the Suns | Myths & folklore; Heritage; Festivals |
| 23 | Ukiyo-e | 浮世绘 | `ukiyoe` | Toward the Mountain | Travel; Japanese culture; Poetry |
| 24 | Red Paper-cut | 红色窗花剪纸 | `papercut-red` | Nian Comes to Town | Lunar New Year; Festive greetings; Folk tales |
| 25 | Paper-cut Lightbox | 纸雕灯影 | `paper-lantern` | The Last Night Train | Journeys and travel; Farewells and anniversaries; Places and their stories |
| 26 | Stained Glass | 彩色玻璃窗 | `stained-glass` | The Dragon of the East Window | Legends; Heritage; Holiday stories |
| 27 | Gilded Illumination | 金箔彩绘 | `gilded-illumination` | Borrowed Light | Fables and picture-book stories; Holiday and festival shorts; Brand and origin stories |

## Print & Printmaking · 印刷版画 (8)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 28 | Risograph Print | 孔版印刷 | `risograph` | Sunday Ride | Indie brands; Zines; Lifestyle |
| 29 | Halftone Dossier | 网点档案 | `halftone-dossier` | Case File: Chubby | Humour; Pet content; Social shorts |
| 30 | Woodcut Print | 木刻版画 | `woodcut` | The Bell Founder | Folk tales; Craft brands; Book trailers |
| 31 | Copperplate Engraving | 铜版画 | `engraving` | The Honeybee, Plate VII | Museum labels; Science explainers; Brand heritage |
| 32 | Silkscreen Travel Poster | 丝印旅行海报 | `silkscreen-poster` | The Long Way Home | Destination guides; Tourism; Event posters |
| 33 | Scratchboard Long Take | 刮版画长镜头 | `printed-long-take` | Thirty-Three Cranes | Journeys; Wildlife; Landscapes |
| 34 | Pop Art | 波普艺术 | `pop-art` | The Same Banana | Everyday-object explainers; Brand and product posters; Small data stories |
| 35 | Vintage Engraving Collage | 复古版画拼贴 | `vintage-collage` | The Inverted Jenny | The history of an object; Magazine-style explainers on ideas and society; Archive and collecting stories |

## Cartoons · 卡通动画 (6)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 52 | 1930s Rubber Hose Cartoon | 1930s 橡皮管卡通 | `rubber-hose` | Coffee Cup Chase | Food & drink; Retro ads; Kids |
| 53 | 80s Cel Anime | 80 年代赛璐璐动画 | `cel-anime-80s` | City Lights, 1987 | Music videos; Game trailers; Nostalgia |
| 54 | Sci-Fi Sitcom Toon | 科幻情景喜剧卡通 | `scifi-toon` | Coffee Run | Comedy; Tech brands; Social shorts |
| 55 | Mid-century Cartoon | 50s 扁平卡通 | `midcentury-toon` | Meet Pip | Set-up guides; Help centres; How-to |
| 56 | Comic History Cartoon | 搞笑历史卡通 | `comic-history` | One Piece of Paper | Territorial changes in history; Light explainers on geopolitics; Market share and turf-war stories |
| 57 | Manga Panels | 黑白漫画分格 | `manga-panels` | KOMA ONE: Thirty Frames a Second | Music videos; Product launches; Anime openings |

## 3D & Miniature · 三维微缩 (8)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 78 | Brick Toy | 积木玩具 | `brick-toy` | Rocket from Spare Parts | Toys & kids; Product builds; Space |
| 79 | Paper Pop-up Book | 纸片立体书 | `paper-popup` | Pip's Paper Adventure | Children's books; Game trailers; Story films |
| 80 | Tilt-Shift Miniature | 移轴微缩 | `tilt-shift` | Toy Town Rush Hour | City promos; Real estate; Transport |
| 81 | Low-poly Isometric Island | 低多边形等距 | `lowpoly-island` | The Island That Grew | Game trailers; World building; Calm content |
| 82 | Glass Product Render | 玻璃质感产品 | `glass-product` | Aura — Hear the Light | Product launches; Consumer tech; Beauty |
| 83 | Memphis Diorama | 孟菲斯微缩景观 | `memphis-diorama` | Four Seasons in Pomelo Town | Web heroes; Ambient loops; Seasons |
| 84 | Isometric People Scene | 等距小人场景 | `isometric-picture-book` | Seventy-Two Seats | Everyday rules; Queues; Comparisons |
| 85 | Crayon World 3D | 蜡笔立体世界 | `crayon-world` | The Butterfly | Short stories; Tributes; Journeys |

## Graphic & Type · 平面排版 (8)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 36 | Swiss Motion Graphics | 瑞士动态排版 | `swiss-motion` | Five Rules for a Poster | Brand identity; Events; Design education |
| 37 | 60s Spy Title Sequence | 60s 间谍片头 | `spy-titles` | The Velvet Cipher | Title sequences; Event openers; Trailers |
| 38 | Art Deco | 装饰艺术 | `art-deco` | Midnight at the Starlight Hotel | Luxury & hospitality; Galas; Invitations |
| 39 | Pictogram Motion | 象形运动图形 | `pictogram-motion` | Left Behind | Public services and city stories; Brand and event identity films; Explainers told through signs and objects |
| 40 | Bauhaus Shapes | 包豪斯几何 | `bauhaus-shapes` | COMPOUND | Finance and economics explainers; Mechanisms and principles; Titles and chapter cards |
| 41 | Scale Zoom Explainer | 扁平尺度漫游 | `flat-space-explainer` | The Long Way Down | Science explainers; Scale and size; Classroom |
| 42 | Text Flash Cuts | 文字闪切 | `text-flash-cuts` | Behind You | Suspense & drama trailers; Title sequences; Manifesto films |
| 43 | Silhouette Rhythm | 剪影律动 | `silhouette-rhythm` | Half a Beat | Music videos; Sports and team films; Nature and festival openers |

## Line Diagrams · 线稿图解 (8)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 44 | Blueprint | 工程蓝图 | `blueprint` | Patent Pending: The Cloud Catcher | Engineering; Hardware launches; Tech explainers |
| 45 | Isometric Infographic | 等距信息图 | `iso-infographic` | From Bean to Cup | Process explainers; Supply chains; Annual reports |
| 46 | Exploded Teardown | 产品拆解 | `teardown` | 21 Keys, Opened | Hardware launches; Product pages; Spec explainers |
| 47 | Line-Art Cutaway | 线稿剖面图解 | `hardcore-info` | Where Is Your Phone's Antenna? | Hardware explainers; Product engineering; Science education |
| 48 | Color-Coded Mechanism | 分色机械图解 | `precise-mechanism` | Three Systems Keep the Time | How machines work; Product and engineering explainers; Science teaching |
| 49 | Instruction Manual Art | 说明书插画 | `instruction-manual` | Step Ten | Assembly and set-up guides; Safety instructions; Product onboarding |
| 50 | Pen Plotter | 笔式绘图仪 | `pen-plotter` | 8848.86 | Maps and terrain; Measurements and records; Generative and data drawings |
| 51 | Assembly-Line Diagram | 流水线图解 | `assembly-line-diagram` | The Disassembly Line | How a process works; Biology and medicine; Supply chains and pipelines |

## Film & Tape · 胶片录像 (5)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 62 | CRT ASCII Terminal | CRT 字符终端 | `ascii-crt` | Tranquility.log | Developer tools; Sci-fi; Tech brands |
| 63 | 1920s Silent Film | 1920s 默片 | `silent-film` | The Runaway Loaf | Comedy; Retro brands; Silent storytelling |
| 64 | Liminal Found Footage | 后室录像带 | `backrooms` | Night Shift Orientation | Horror; Mystery & ARG; Game teasers |
| 65 | Scratch Film | 胶片直刻 | `scratch-film` | The Night Climb | Things that happen in the dark; One mark to a whole system; Small adventures told in light and shadow |
| 66 | Double Exposure | 双重曝光 | `double-exposure` | Mountains and Seas | Brand and city films; Documentary and series openings; Music video intros |

## Screens & Interfaces · 屏幕界面 (6)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 67 | Dark Tech Keynote | 暗色科技发布 | `dark-keynote` | Room to Think | Product launches; SaaS; Keynotes |
| 68 | Mascot Screencast | 像素小人录屏 | `living-screencast` | Clawd Moves In | Product tutorials; Feature launches; Onboarding |
| 69 | Sci-fi Hologram HUD | 科幻全息界面 | `hologram-hud` | Volt · Spec Scan | Spec walkthroughs; Launch videos; Trade shows |
| 70 | Tabletop App Flythrough | 桌面卡片穿梭 | `desktop-flythrough` | Before the Ding | App explainers; Workflows; Products |
| 71 | Spreadsheet Film | 表格动画 | `spreadsheet` | The Hidden Column | Data literacy; Finance & costs; Analytics explainers |
| 72 | 1-bit Dither | 1-bit 点阵 | `one-bit-dither` | The Moon's Fax | History told through a chain of media; Printing, scanning and signals; Night scenes and space |

## Instruments & Evidence · 仪器实证 (8)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 86 | Satellite Briefing | 卫星简报 | `satellite-briefing` | The Map Still Says Sea | Climate; News explainers; Geography |
| 87 | Engineering Briefing Board | 工程简报板 | `briefing-board` | The Ship Decides | Engineering; Option comparisons; Briefings |
| 88 | LiDAR Survey | 点云测绘 | `lidar-survey` | The Fields Under the Forest | Heritage; Environment; Site surveys |
| 89 | Under the Microscope | 显微镜下 | `microscope` | Measured Blue | Biomedicine; Materials science; Skincare science |
| 90 | Archive Light Table | 档案看片台 | `archive-lighttable` | Two Seconds Short | Brand history; Archive stories; Museums |
| 91 | Security X-ray | 安检 X 光 | `security-xray` | Night Shift at Lane 3 | Airport and customs screening; Parcel and cargo inspection; Product internals |
| 92 | Radar Sweep Documentary | 雷达扫描纪录片 | `dark-documentary` | Catching the Moon | History of science and engineering; Archaeology, sites and reconstructions; Astronomy, deep space and survey |
| 93 | Thermal Camera | 热成像 | `thermal-camera` | A Building on a Winter Night | Building and energy inspection; Wildlife at night; Machines and electrics |

## Light & Lines · 光线路迹 (5)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 73 | Circuit Board | 电路板 | `circuit-board` | Seven Milliseconds | Energy; Supply chains; Devices |
| 74 | Firefly Pointillism | 萤火光点 | `firefly-pointillism` | Shine Back | Picture-book stories; Many becoming one; Night and nature lyric |
| 75 | Flow-field Wind Lines | 流场风线 | `flow-field` | Typhoon Yagi over Qiongzhou | Storms, monsoons and other weather; Ocean currents and river floods; Any flow measured against a threshold |
| 76 | Oscilloscope Math | 示波器数学 | `oscilloscope-math` | The Gibbs Phenomenon | Maths and physics lessons; Signals and electronics; Science explainers |
| 77 | Neon Tubes | 霓虹灯管 | `neon-tubes` | Midnight Snack | Shop openings and mascot stories; Nightlife and city-pop music videos; City and festival night idents |

## Data & Maps · 数据地图 (6)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 94 | Data Storytelling | 数据叙事 | `dataviz` | A Hundred Summers | Data journalism; Reports; Climate & science |
| 95 | Projection-Mapped Model | 白模投影 | `white-model` | How a Flattened City Grew Back | Urban planning; Exhibitions; City data |
| 96 | Data Physicalization | 数据实物化 | `data-physical` | Two Spirals | Annual reports; Investor decks; Energy data |
| 97 | Transit Map | 地铁线路图 | `transit-map` | 6 Kilometres | Transport; Growth over time; Networks |
| 98 | 3D Map Explainer | 立体地图解说 | `map-explainer` | Strait of Hormuz | News and geopolitics; Energy, trade and shipping; Rivers, borders and terrain |
| 99 | Blob Simulation | 小人模拟实验 | `pip-simulation` | Is Faster Better? | Evolution and natural selection; Game theory and agent-based models; Epidemics, queues and markets |

## Games · 游戏 (4)

| # | Style | 中文 | Folder | Demo film | Suits |
|---|---|---|---|---|---|
| 58 | 16-bit Pixel RPG | 16-bit 像素 RPG | `pixel-rpg` | The Last Save Point | Game trailers; Recaps; Nostalgia |
| 59 | 2.5D Pixel Art | 2.5D 像素 | `hd-2d` | The Lampbearer | Game trailers; Fantasy; Story films |
| 60 | Microgame Frenzy | 微游戏快闪 | `microgame` | Five-Second Astronaut | Game trailers; Onboarding; Social shorts |
| 61 | Rhythm Game Show | 节奏综艺 | `game-show` | Rhythm of AI, 1997 → 2026 | Tech timelines; Year in review; Variety shows |

## Former / alternate names

| Name | Folder | Current name |
|---|---|---|
| Time-lapse Symphony | `city-symphony` | City Symphony |
| 延时交响 | `city-symphony` | City Symphony |
| Risograph 孔版印刷 | `risograph` | Risograph Print |
| 复古半调案卷 | `halftone-dossier` | Halftone Dossier |
| Printed Long Take | `printed-long-take` | Scratchboard Long Take |
| 印刷长镜头 | `printed-long-take` | Scratchboard Long Take |
| 蓝图 / 工程制图 | `blueprint` | Blueprint |
| HD-2D | `hd-2d` | 2.5D Pixel Art |
| Game Show Flat | `game-show` | Rhythm Game Show |
| 综艺节奏扁平 | `game-show` | Rhythm Game Show |
| ASCII / CRT Terminal | `ascii-crt` | CRT ASCII Terminal |
| ASCII / CRT 终端 | `ascii-crt` | CRT ASCII Terminal |
| 后室 / 新怪谈 | `backrooms` | Liminal Found Footage |
| Living Screencast | `living-screencast` | Mascot Screencast |
| 活体实机录屏 | `living-screencast` | Mascot Screencast |
| Desktop Flythrough | `desktop-flythrough` | Tabletop App Flythrough |
| 桌面穿梭 | `desktop-flythrough` | Tabletop App Flythrough |
| Isometric Picture Book | `isometric-picture-book` | Isometric People Scene |
| 等距绘本 | `isometric-picture-book` | Isometric People Scene |
| Microscope Story | `microscope` | Under the Microscope |
| 显微叙事 | `microscope` | Under the Microscope |
| 档案灯台 | `archive-lighttable` | Archive Light Table |
| Projection on White Model | `white-model` | Projection-Mapped Model |

## Styles without .srt (11)

These have no demo subtitle file in this commit; do not assume `styles/<folder>/<folder>.srt` exists.

- `impasto`
- `text-flash-cuts`
- `silhouette-rhythm`
- `pen-plotter`
- `manga-panels`
- `one-bit-dither`
- `neon-tubes`
- `memphis-diorama`
- `crayon-world`
- `thermal-camera`
- `transit-map`

## Styles that need an image generator (3)

Their `style.json` says `"needs": ["image-generation"]`. The demo's images were made with an external generator; without one, offer another style instead of drawing a stand-in.

- `text-flash-cuts` (Text Flash Cuts)
- `comic-history` (Comic History Cartoon)
- `manga-panels` (Manga Panels)
