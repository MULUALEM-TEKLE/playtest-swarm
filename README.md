# Playtest Swarm

**Paste a web game link. 20 AI players play it at once and tell you where real players will get stuck.**

**Judges: open [`docs/index.html`](docs/index.html)** — one static page (no build step, works from GitHub Pages or as a file) with the bench table for Day 4, 5 and 6, cost per run and per player, speed, a plain-SVG diagram and links to every doc. Submission numbers: [docs/SUBMISSION.md](docs/SUBMISSION.md); 2-minute demo script: [docs/DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md).

**Best honest number — time-machine bench: found 1 of 5 real bugs that we had fixed by hand (1 confirmed).** Day 4: 0 of 5. Day 5: 1 of 5 (1 confirmed). Day 6: 1 of 5 (unchanged — an in-play fit probe was added and only the move-cue row and the live control were re-run; it raised 0 notes). On the live control: Day 5 raised 4 notes and 1 false confirmation, Day 6 raised 3 notes and 0 confirmed.

![Time-machine bench, Day 5: parcel skins after Retry — ride 1 (top, textured parcels) vs ride 2 (bottom, plain brown boxes) on the 9c56127^ build; the same-twice oracle found it and the checker confirmed it](docs/media/bench-parcels.png)

**Time-machine bench (Day 5): we rebuilt our own sled game Top Heavy from just before five bugs we had fixed by hand and let the swarm play each old build.** The one it found is the parcel skins that vanished on the second ride (picture above): a general *same-twice* oracle compared play 1 and play 2, six players noted it, and a fresh checker re-ran both plays and confirmed it. The other four are still missed. Day 4 vs Day 5 vs Day 6 columns, false notes and why: [docs/BENCH.md](docs/BENCH.md).

![Time-machine bench: 4bfe9a8^ at 3440x1080 has no Move cue (it sat under the screen edge); the fix commit 4bfe9a8 puts it inside the safe area. The swarm still did not report it.](docs/media/bench-movecue.gif)

*Still missed on Day 5:* the Move cue under the screen edge at 3440×1080 (`4bfe9a8^` top, fix `4bfe9a8` bottom). The edge probe loads the page at six shapes, but the cue is hidden until a ride starts, so it saw 0 cut-off elements at page load.

![Live wall: 20 AI players playing Topheavy at once, each screen live every 0.5 s with its last thought](docs/media/live.png)

▶ **`pnpm swarm <url> --live`** opens a localhost live wall: every player's screen every 0.5 s, its last thought in one line, and a red flash on the tile when it notes a problem. Picture: 20 players on Topheavy, run `2026-12-17_144540` (1920×1080). The verified report page (`pnpm report`) looks like this:

![Verified report page: counts, top confirmed problem cards, verification ledger, player wall](docs/media/report.png)

> Built at the Fireworks Ultra-fast Buildathon (Indie track). All code written by Pi through **Fireworks Nexus Auto** (open models only). Everything in this repo was built on 17 December 2026 — see [docs/BUILD-LOG.md](docs/BUILD-LOG.md) and [docs/NEXUS.md](docs/NEXUS.md).

## The problem

- You ship a web game and the only playtest you get is your own — on your laptop, with your mouse, knowing how it works.
- Real players show up on a phone, with only a keyboard, with no patience, and clicking the wrong thing first.
- Hiring testers is slow and expensive. A five-player AI swarm costs **$0.10–$0.21** and finishes in **2.5–4.8 minutes**, with a clip for every problem it hit; every problem is then re-tested by a fresh checker before it reaches the report.

## How it works

```mermaid
flowchart LR
  link["Game link"] --> chars["N characters<br/>first-timer · impatient · phone · keyboard-only · breaker"]
  chars --> see["See<br/>screenshot"]
  see --> think["Think<br/>Fireworks Nexus Auto (model auto)<br/>one JSON action"]
  think --> act["Act<br/>click / drag / key / wait / done"]
  act --> see
  think --> note["Problem note<br/>kind · what · where"]
  note --> clip["Screenshot + 4 s clip<br/>3 s before the step"]
  clip --> join["Join call<br/>groups the same problem across players"]
  join --> verify["Fresh checker player<br/>up to 15 steps: confirmed / not reproduced / tester error<br/>own clip"]
  verify --> report["report.html + problems.json + result.md<br/>top 5 confirmed, sorted by severity then players hit"]
  chars -.-> live["Live wall --live<br/>0.5 s frames · last thought · red flash"]
```

1. **One Chromium, one context per player.** Desktop players get 1280×800; the phone player gets 390×844 with real touch taps/swipes; `--wide` adds one 3440×1080 player for 32:9 checks. Every context records video. `--live` also grabs a JPEG frame every 0.5 s for the localhost live wall. Screenshots go through one serialized CDP chain per page with a timeout and retry, so a live frame never starves a step screenshot; more than 10 players run as rounds of 10.
2. **All players run at once.** Each player loops: screenshot → send the image plus its character, style and goal to Nexus `auto` → parse one JSON action → do it. Up to N model calls are in flight. Empty or invalid JSON is retried up to 2 times with a short reminder of the JSON format; a bad answer never ends a player.
3. **Each step can also flag a problem:** `{"kind":"stuck|broken|confusing|slow","what":"...","where":"..."}`. That step's screenshot is kept and ffmpeg cuts a 4 s clip (3 s before the step) from the player's video. Keyboard players get the game canvas focused/clicked once before step 1, and the prompt teaches the difference between "the game did not react" and "nothing could move".
3b. **Day 5 — general oracles, for any web game.** Before each action the player writes a short **expectation**; next step it compares the previous and current screenshot and marks met / not met / surprise (twice in a row = a note). A **dead-input probe** screenshots 1.5 s after a click/tap on a control and notes "input had no effect" if almost no pixels changed, and counts controls that need 2+ presses. A **double-effect** flag catches one input causing two different effects. Once per game an **edge/fit probe** loads the page at 390×844, 768×1024, 1280×800, 1920×1080, 2560×1080 and 3440×1080, lists cut-off DOM text/controls and asks the model if anything is clipped. A **same-twice probe** compares the first play and a later play after Retry/Next (do the same game objects look the same?). **Console errors, page errors and failed requests** are collected per player. None of the rules names a specific game or bug.
4. **Stops** each player at `done`, 40 steps, or 4 minutes. A player that gives up (the `impatient` rule) counts as **not finished**.
5. **Join step.** A text-only model call gets all problem notes and groups the same problem from different players into `problems.json` (title, kind, severity, players hit, steps to repeat, fix idea, clips, screenshots, notes).
6. **Verify every joined problem.** A fresh checker player follows the steps to repeat (up to 15 steps, 5 checkers in parallel) and marks it **confirmed / not reproduced / tester error**, with its own clip. Oracle notes are verified by **re-running the probe** (replay the recorded actions with their timing, re-run the pixel diff, edge scan, console watch or model pair check). Only confirmed problems go into the top 5, sorted by severity (blocker → major → minor) then players hit. The report shows the counts (e.g. "3 found, 1 confirmed").
7. **Report.** `_/runs/<time>/report.html` is one self-contained file (clips and screenshots as relative paths, works from disk): header with game, players, time, cost and counts; top 5 confirmed problem cards with a video tag, steps to repeat and a one-line fix idea; the verification ledger; the player wall; the footer "Played by AI players on Fireworks Nexus Auto (open models)". `pnpm report` opens the newest one.

### The characters

| id | Viewport | Style | Own rule |
|---|---|---|---|
| `first-timer` | 1280×800 | Reads nothing, clicks what looks clickable | — |
| `impatient` | 1280×800 | Fast actions, short waits and fast drags | Gives up after 3 repeated real actions; waits do not count |
| `phone` | 390×844, touch | Touch only, taps and swipes | Click/drag run as touch events; key actions coerced to wait |
| `keyboard-only` | 1280×800 | Keyboard only: Tab, Enter, Space, Arrows, Escape | Canvas focused/clicked once before step 1; click/drag coerced to Tab |
| `breaker` | 1280×800 | Odd input to break the game | Double clicks, off-screen drags, pause/resume + resize every 4th step |

`--players N` cycles these characters and adds ids like `phone-2` for repeats.

## Quick start

```bash
pnpm i
pnpm swarm <url> --players 5
pnpm swarm <url> --players 10 --live   # live wall on localhost + report.html
pnpm report                            # opens the newest report.html
```

One-time setup on a fresh Mac:

```bash
# Playwright Chromium kept inside this folder (gitignored)
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" pnpm exec playwright install chromium

# Fireworks API key in the macOS Keychain (service `FireworksAI`, account `fireworks-api-key`,
# or service `fireworks-api-key`). Read at run time in a child process; never printed or stored.
security add-generic-password -s FireworksAI -a fireworks-api-key -w
```

Options:

- `--players N` — simultaneous players (default 5, max 20).
- `--goal "<text>"` — goal sent to every player. Default: `play this game like a new player and try to reach its first win or level end`.
- `--live` — start a localhost-only live wall (`http://127.0.0.1:<port>`, printed at start): every player's screen every 0.5 s, its last thought in one line, red flash on a problem, tuned for 1920×1080.
- `--wide` — add one extra 3440×1080 player (32:9) for layout checks.
- `--max-steps N` — step cap per player (default 40; useful for quick smoke runs).
- `pnpm report` — build (if needed) and open the newest run's `report.html`; `pnpm report <runDir>` opens a specific run.
- `pnpm play <url>` — Day 1 single-player mode (same loop, one player, 40 steps / 5 min).
- Env: `FIREWORKS_MODEL` (default `auto`), `FIREWORKS_BASE_URL` (default `https://api.fireworks.ai/inference/v1`).
- `ffmpeg`/`ffprobe` on PATH cut the 4 s clips; without them the raw `video.webm` is referenced. Raw videos are pruned after all clips are cut.

Output lands in `_/runs/<YYYY-MM-DD_HHMMSS>/` (`report.html`, `result.md`, `problems.json`, `log.txt`, `join.log`, `players/<id>/{log.txt,browser.log,step-NN.png,clips/*.mp4}`, `players/checker-N/...` for verification). `_/` is gitignored and never committed.

## Results

Real numbers from `_/runs/*/result.md` and `problems.json` on 17 Dec 2026. Each game links to a page with 2 screenshots and every joined problem.

| Game | Players | Finished | Problems found | Top problem | Cost | Time |
|---|---|---|---|---|---|---|
| [Tablecloth Trick](docs/runs/tablecloth.md) — own WebGPU game, 5 players | 5 | **1/5** | **7** (Day 2, before verification) | Keyboard-only blocked: Enter does nothing on Play/Resume and there is no keyboard way to drag the cloth (4 of the 7 notes) | $0.1225 | 278 s |
| [Topheavy](docs/runs/topheavy.md) — own 3D sled game, 5 players | 5 | **2/5** | 2 (Day 2, before verification) | Rope puzzle unusable with keyboard only; cart does not respond to drag | $0.1326 | 255 s |
| [2048](docs/runs/2048.md) — public third-party test | 5 | **0/5** | 4 (Day 2, before verification) | Arrow keys ignored on 2048 board (2 players, 4 clips) | $0.2081 | 156 s |
| **Topheavy, 10 players, `--live`** (`2026-12-17_144036`) | 10 | **2/10** | **0 found, 0 confirmed** | No problems noted in 236 steps; 2 players reached the First Hill level end | $0.2045 | 280 s |
| **Topheavy, 20 players, `--live`** (`2026-12-17_144540`) | 20 | **0/20** | **0 found, 0 confirmed** | Scale run: 5,883 MB peak, 470 s; 8 screenshot timeouts under CPU load, only 95 steps total | $0.0691 | 470 s |
| **Tablecloth, 10 players, `--live`** (`2026-12-17_145358`) | 10 | **0/10** | **2 found, 0 confirmed** | Both joined problems (loading screen stall; "Get ready" overlay) were **not reproduced** by fresh checkers | $0.1184 | 459 s |

**Day 3 is the trust story:** 10 players on Topheavy found 0 problems in 236 steps (and 20 players found 0 in 95 steps); 10 players on Tablecloth raised 26 notes that joined into 2 problems, and two fresh checker players reproduced neither (each got its own clip, and the report shows `2 found, 0 confirmed`). The Day 2 runs above predate verification and kept notes that may be tester error — that is exactly what Day 3 fixed.

**Day 4 — time-machine bench:** five old builds of Top Heavy, each the parent of a hand fix, played by 10 players with a neutral goal. **0 of 5 real bugs found, 0 confirmed**; the one note raised was rejected as `tester_error`. The 10-player control on the live game found 0 / 0.

**Day 5 — the same bench with general oracles:** **1 of 5 real bugs found, 1 confirmed** (parcel skins lost on the second ride, caught by the same-twice oracle and confirmed by a checker re-running both plays). The other 4 are still missed; 4 other notes were confirmed on the bench builds (steering feel, drag steering on a game-over screen, a dead click on the result screen, Escape not pausing) and the live control raised 4 notes with **1 false confirmation**. The five runs cost $1.465361 (1,224 steps); the control cost $0.197165. Full per-bug evidence, Day 4 vs Day 5 columns and false notes: [docs/BENCH.md](docs/BENCH.md).

**Day 6 — in-play fit probe, two rows re-run:** an in-play fit probe now scans the live page at steps 3, 10 and 20 for wide (≥2560 px) and narrow (≤430 px) players — DOM scan of visible text/controls cut off or outside the viewport plus a model check on that step's screenshot; a cut-off item seen at two probe steps becomes a note and the checker replays the actions and re-runs it. Only the move-cue build `4bfe9a8^` (9 + 1 wide) and the live control were re-run: **bench score unchanged at 1 of 5 (1 confirmed)**. Move-cue: 4/10 finished, 3 notes, 2 confirmed (steering clips rocks; Pause keys P/Escape do not pause), 1 not reproduced, 8 in-play fit probes and **0 notes** — the wide player's step-10 probe (right after Retry) did find the clipped Move cue (4 DOM + 1 model item) but only once, and the rule needs it twice. Control: 3/10 finished, 3 notes, **0 confirmed** (all 3 not reproduced), 6 in-play fit probes and 0 notes. The two runs cost $0.738679, 724 calls, 634 steps, 744 s. Details: [docs/BENCH.md](docs/BENCH.md).

| Bench run (old Top Heavy build) | Bug that was in this build | Players | Finished | Day 4 found / confirmed | Day 5 found / confirmed | Day 5 steps | Day 5 cost | Day 5 time |
|---|---|---|---|---|---|---|---|---|
| `d5c6dcd^` (`play-click`) | Play click sometimes missed (breathing button) | 10 | 4/10 | 0 / 0 | 0 / 0 (5 notes, 1 tester error) | 275 | $0.352887 | 297 s |
| `9c56127^` (`parcels-skins`) | Parcels lose skins after Retry/Next | 10 | 3/10 | 0 / 0 | **1 / 1** (same-twice oracle) | 275 | $0.319059 | 446 s |
| `4bfe9a8^` (`move-cue`) | Move cue under the edge at 32:9 (one player at 3440×1080) | 10 | 3/10 | 0 / 0 | 0 / 0 (3 other notes confirmed) | 223 | $0.255151 | 620 s |
| `0dc824b^` (`fair-brake`) | Unfair brake tips a tall stack | 10 | 4/10 | 0 / 0 (1 `tester_error`) | 0 / 0 (1 other note confirmed) | 252 | $0.307233 | 723 s |
| `9291fee^` (`play-steer`) | Play click also steered the sled | 10 | 4/10 | 0 / 0 | 0 / 0 (1 other note confirmed) | 199 | $0.231031 | 497 s |
| control (live game, `--live`) | fixed bugs should be gone | 10 | 2/10 | 0 / 0 | 0 / 0 — **4 notes, 1 false confirmed** | 184 | $0.197165 | 737 s |

Day 4's bench runs (`2026-12-17_151138`, `_151652`, `_152254`, `_152650`, `_153046`, control `_154035` and 20-player control `_154617`) are unchanged: 0 of 5 found, 0 confirmed, control 0 / 0; details in [docs/BENCH.md](docs/BENCH.md) and [docs/BUILD-LOG.md](docs/BUILD-LOG.md).

The Day 2 Tablecloth run is still the richest raw run: `keyboard-only` hit 4 blockers (no focus indicator, Enter does nothing on Play or Resume, and Level 1 only accepts a mouse drag), the `phone` player sat on a "Get ready..." banner for 7.5 s, and `first-timer` still reached the Level 3 results screen and answered `done`. On Day 3 the canvas is focused before a keyboard player acts and the prompt separates "the game did not react" from "nothing could move", so the same game stopped raising those keyboard notes.

All documented swarm runs (Day 2 + Day 3 + Day 4 + Day 5):

| Run | Game | Goal | Finished | Problems | Steps | Cost | Time | Avg / slowest call | Retries |
|---|---|---|---|---|---|---|---|---|---|
| `2026-12-17_140113` | Tablecloth | first 3 tables | 2/5 | 1 | 148 | $0.147269 | 168 s | 2,555 / 6,146 ms | 1 |
| `2026-12-17_140415` | Tablecloth | first 3 tables | 3/5 | 2 | 122 | $0.096795 | 155 s | 2,439 / 11,075 ms | 0 |
| `2026-12-17_140703` | Topheavy | default | 2/5 | 2 | 176 | $0.132625 | 255 s | 2,624 / 9,251 ms | 1 |
| `2026-12-17_141124` | Tablecloth | first 3 tables | 1/5 | 7 | 178 | $0.122532 | 278 s | 4,123 / 27,620 ms | 14 (+2 join) |
| `2026-12-17_141631` | Topheavy | default | 0/5 | 2 | 190 | $0.180524 | 287 s | 3,138 / 8,512 ms | 6 |
| `2026-12-17_142119` | 2048 | default | 0/5 | 4 | 167 | $0.208077 | 156 s | 2,082 / 7,064 ms | 12 |
| `2026-12-17_144036` | Topheavy, 10p `--live` | default | 2/10 | 0 found / 0 confirmed | 236 | $0.204487 | 280 s | 5,413 / 17,936 ms | 47 (19.9%) |
| `2026-12-17_144540` | Topheavy, 20p `--live` | default | 0/20 | 0 found / 0 confirmed | 95 | $0.069089 | 470 s | 7,701 / 15,172 ms | 47 (49.5%) |
| `2026-12-17_145358` | Tablecloth, 10p `--live` | first 3 tables | 0/10 | 2 found / 0 confirmed | 210 | $0.118438 | 459 s | 5,675 / 27,661 ms | 49 (21.3%) |
| `2026-12-17_151138` | Topheavy `d5c6dcd^` (bench) | default | 3/10 | 0 / 0 | 335 | $0.220229 | 312 s | 2,539 / 49,279 ms | 52 (15.5%) |
| `2026-12-17_151652` | Topheavy `9c56127^` (bench) | default | 3/10 | 0 / 0 | 291 | $0.185201 | 360 s | 4,862 / 36,514 ms | 43 (14.8%) |
| `2026-12-17_152254` | Topheavy `4bfe9a8^` (bench, 9 + 1 wide) | default | 3/10 | 0 / 0 | 344 | $0.231610 | 234 s | 1,979 / 7,876 ms | 9 (2.6%) |
| `2026-12-17_152650` | Topheavy `0dc824b^` (bench) | default | 2/10 | 1 found / 0 confirmed | 324 | $0.230115 | 235 s | 2,468 / 11,482 ms | 12 (3.5%) |
| `2026-12-17_153046` | Topheavy `9291fee^` (bench) | default | 3/10 | 0 / 0 | 204 | $0.125805 | 409 s | 7,093 / 18,534 ms | 27 (13.2%) |
| `2026-12-17_154035` | Topheavy control (live), 10p `--live` | default | 3/10 | 0 / 0 | 360 | $0.265185 | 246 s | 2,841 / 6,601 ms | 26 (7.2%) |
| `2026-12-17_154617` | Topheavy control (live), 20p `--live`, two rounds of 10 | default | 3/20 | 0 / 0 | 700 | $0.587740 | 605 s | 3,508 / 10,173 ms | 58 (8.3%) |
| `2026-12-17_162857` | Topheavy `d5c6dcd^` (bench, Day 5) | default | 4/10 | 5 found / 0 confirmed | 275 | $0.352887 | 297 s | 2,234 / 7,041 ms | 7 (2.0%) |
| `2026-12-17_163356` | Topheavy `9c56127^` (bench, Day 5) | default | 3/10 | 3 found / **1 confirmed** | 275 | $0.319059 | 446 s | 3,467 / 14,840 ms | 13 (4.1%) |
| `2026-12-17_164124` | Topheavy `4bfe9a8^` (bench, Day 5, 9 + 1 wide) | default | 3/10 | 3 found / 3 confirmed | 223 | $0.255151 | 620 s | 3,554 / 21,857 ms | 15 (6.0%) |
| `2026-12-17_222643` | Topheavy `0dc824b^` (bench, Day 5) | default | 4/10 | 3 found / 1 confirmed | 252 | $0.307233 | 723 s | 2,696 / 8,835 ms | 6 (2.0%) |
| `2026-12-17_223904` | Topheavy `9291fee^` (bench, Day 5) | default | 4/10 | 2 found / 1 confirmed | 199 | $0.231031 | 497 s | 5,209 / 22,006 ms | 2 (0.8%) |
| `2026-12-17_224731` | Topheavy control (live), 10p `--live` (Day 5) | default | 2/10 | 4 found / 1 confirmed (false) | 184 | $0.197165 | 737 s | 4,660 / 17,987 ms | 4 (1.8%) |
| `2026-12-18_012104` | Topheavy `4bfe9a8^` (bench, Day 6, 9 + 1 wide) | default | 4/10 | 3 found / 2 confirmed | 305 | $0.370828 | 312 s | 1,749 / 4,532 ms | 2 (0.6%) |
| `2026-12-18_012626` | Topheavy control (live), 10p `--live` (Day 6) | default | 3/10 | 3 found / 0 confirmed | 329 | $0.367851 | 432 s | 2,958 / 13,573 ms | 1 (0.3%) |

Day 3 also had 6 short smoke runs during development (2–5 players, `--max-steps` 2–15; 187 calls, $0.120100) not listed above. Day 4 had one 1-player smoke run (`2026-12-17_151109`, 2 calls, $0.001115) and one control run that failed on a transient DNS lookup (`2026-12-17_153736`, 0 calls, 20 s) before being re-run as `2026-12-17_154035`. Day 5 had five 1-player oracle smoke runs (`_160143`, `_160246`, `_160410`, `_160851`, `_161150`; 118 calls, $0.122663), two aborted bench attempts (`_161413`, `_162621`), one superseded play-click run (`_161807`, 16 found / 1 confirmed — a tester miss, 340 calls, $0.336453) and one fair-brake run interrupted by a Mac shutdown during verification (`_165147`, 325 calls, $0.332268, re-run as `_222643`). Day 6 had three smoke runs that proved the in-play fit probe (`2026-12-18_011609` move-cue 1 + 1 wide, `_011814` and `_011933` toy local pages; 119 calls, $0.102384): the toy page with a cue clipped at the bottom edge at 390×844 raised the note at step 10 (seen at steps 3 and 10) and the checker replayed 9 actions and confirmed it.

Day 1 single player (`pnpm play`): run `2026-12-17_135254`, Tablecloth Table 1 — **won in 4 steps, 24 s, $0.002550** (4,602 tokens), average 3,120 ms, slowest 3,747 ms. See [docs/BUILD-LOG.md](docs/BUILD-LOG.md).

## Built with Fireworks Nexus

- **Everything here was written by Pi through Fireworks Nexus Auto (open models only).** Pi ran headlessly with the prompts in `_/task-*.md` (Day 1, Day 2, Day 3, Day 4, docs pass; copied word for word into [docs/NEXUS.md](docs/NEXUS.md)); no human-written application code.
- The playtest scripts call the OpenAI-compatible API at `https://api.fireworks.ai/inference/v1` with **`model: "auto"`**.
- **Model Nexus picked:** on Days 1–3 every one of the **1,534 calls** in the documented runs returned **`deepseek-v4p1-flash-1214-ultrafast`**. On Day 4, **2,549 of 2,551 calls** returned `deepseek-v4p1-flash-1214-ultrafast` and **2 step calls in the control run returned `glm-5p3-flash`** (both completed normally). On Day 5, **2,383 logged step/oracle calls returned `deepseek-v4p1-flash-1214-ultrafast` and 7 returned `glm-5p3-flash`** (5 in the move-cue run, 2 in the superseded fair-brake run; all completed normally). On Day 6, **every logged call in both runs returned `deepseek-v4p1-flash-1214-ultrafast`**. Counting all runs: **7,577 calls**.
- **Cost and tokens per run** (API-reported `usage.cost`, summed in `result.md`):

| Run | Calls | Tokens | Cost |
|---|---|---|---|
| `2026-12-17_135254` (1 player, Day 1) | 4 | 4,602 | $0.002550 |
| `2026-12-17_140113` | 149 | 208,569 | $0.147269 |
| `2026-12-17_140415` | 123 | 159,614 | $0.096795 |
| `2026-12-17_140703` | 177 | 233,864 | $0.132625 |
| `2026-12-17_141124` | 179 | 227,574 | $0.122532 |
| `2026-12-17_141631` | 191 | 282,434 | $0.180524 |
| `2026-12-17_142119` | 168 | 276,545 | $0.208077 |
| `2026-12-17_144036` (Topheavy, 10 players, `--live`) | 232 | 356,627 | $0.204487 |
| `2026-12-17_144540` (Topheavy, 20 players, `--live`) | 95 | 137,629 | $0.069089 |
| `2026-12-17_145358` (Tablecloth, 10 players, `--live`) | 216 | 285,507 | $0.118438 |
| `2026-12-17_151138` (bench `d5c6dcd^`) | 331 | 459,439 | $0.220229 |
| `2026-12-17_151652` (bench `9c56127^`) | 284 | 386,866 | $0.185201 |
| `2026-12-17_152254` (bench `4bfe9a8^`, 3440×1080) | 344 | 487,628 | $0.231610 |
| `2026-12-17_152650` (bench `0dc824b^`) | 340 | 473,341 | $0.230115 |
| `2026-12-17_153046` (bench `9291fee^`) | 200 | 266,512 | $0.125805 |
| `2026-12-17_154035` (control, 10 players, `--live`) | 357 | 522,608 | $0.265185 |
| `2026-12-17_154617` (control, 20 players, `--live`, 2 rounds of 10) | 695 | 1,064,013 | $0.587740 |
| `2026-12-17_162857` (Day 5 bench `play-click`) | 355 | 847,546 | $0.352887 |
| `2026-12-17_163356` (Day 5 bench `parcels-skins`, **1 real bug confirmed**) | 317 | 769,981 | $0.319059 |
| `2026-12-17_164124` (Day 5 bench `move-cue`, 3440×1080) | 250 | 648,580 | $0.255151 |
| `2026-12-17_222643` (Day 5 bench `fair-brake`) | 299 | 723,818 | $0.307233 |
| `2026-12-17_223904` (Day 5 bench `play-steer`) | 242 | 551,794 | $0.231031 |
| `2026-12-17_224731` (Day 5 control, 10 players, `--live`) | 214 | 499,088 | $0.197165 |
| `2026-12-18_012104` (Day 6 bench `move-cue`, 3440×1080) | 356 | 896,614 | $0.370828 |
| `2026-12-18_012626` (Day 6 control, 10 players, `--live`) | 368 | 918,284 | $0.367851 |
| **Documented total** | **6,486** | **11,689,077** | **$5.529476** |
| Day 3 smoke runs (6 short runs) | 187 | 285,803 | $0.120100 |
| Day 4 smoke run (1 player, 2 steps) | 2 | 2,429 | $0.001115 |
| Day 5 smoke + superseded + interrupted runs (8 runs) | 783 | 1,865,681 | $0.791384 |
| Day 6 smoke runs (3 runs) | 119 | 249,506 | $0.102384 |
| **All runs total** | **7,577** | **14,092,496** | **$6.544460** |

- **Speed per step:** Day 1–2's 985 step calls averaged 2,873 ms (median 2,438 ms, 95th percentile 5,669 ms, slowest 27,620 ms). Day 3 runs averaged 5,413 ms (10 players), 7,701 ms (20 players) and 5,675 ms (10 players) per call under more network retries; slowest Day 3 call 27,661 ms. Day 4's seven documented runs averaged 1,979–7,093 ms per call; the slowest Day 4 call was 49,279 ms (bench `d5c6dcd^`). Day 5's six documented runs averaged 2,234–5,209 ms per call (two screenshots per step and the oracle probes), slowest 22,006 ms (bench `play-steer`); the Mac's video encoding made the 3440×1080 and post-shutdown runs take longer in wall clock. Parallel players mean a five-player run finishes in 2.5–4.8 minutes, a ten-player run in about 4–7 minutes (Day 5: 5–12 minutes including the six-shape edge probe and oracle verification), and 20 players as two rounds of 10 in about 10 minutes.
- **Retries (Day 3–5):** empty/invalid JSON is retried up to 2 times with a short reminder of the JSON format, then treated as a wait; network errors are retried up to 3 times. Retry rates were 19.9%, 49.5% and 21.3% on Day 3, 2.6%–15.5% across the Day 4 runs, and 0.8%–6.0% across the Day 5 bench runs (1.8% control); **no player stopped with `model error`** on Day 3–5. Full details, prompts and failure counts: [docs/NEXUS.md](docs/NEXUS.md).

## AI disclosure and what was built before the event

- **Built before the event: nothing.** The repo started on **17 December 2026** (first commit `28c81cc`, 13:50 EAT); all code, docs and runs in this repo were made on 17 December 2026.
- **AI-written:** all application code (`play.mjs`, `swarm.mjs`) and these docs were written by AI — Pi running through Fireworks Nexus Auto — with the task prompts recorded in [docs/NEXUS.md](docs/NEXUS.md). The humans set the goal, ran the chain, and reviewed the results.
- **AI players:** the testers are AI models looking at screenshots and choosing actions; their problem notes are model judgments, and the fresh verification checkers are AI models too. "Confirmed" means a second AI player reproduced it in a fresh context — not a human bug report.
- **Games tested:** our own games on `mulualem.com` (Tablecloth Trick, Topheavy) plus the public third-party `play2048.co` as a Day 2 extra test (not used again on Day 3 because it shows ads). Day 4's bench used five `git archive` exports of our own Top Heavy repo (read-only, not committed here). No client games, no accounts, no logins.

## Limits, honest

- **20 players now run as two rounds of 10** (Day 4). The Day 3 20-player run peaked at 5,883 MB but saturated CPU/GPU: 8 players hit `page.screenshot` 30 s timeouts and stopped at step 1 (`stopped · 1` on the live wall), retry rate reached 49.5%, and the run managed only 95 steps. Cause: the live wall's 0.5 s Playwright screenshot competed with the step screenshot on the same page, and Playwright screenshots wait for fonts. Now every screenshot goes through one serialized CDP chain per page with a timeout and retry (a failed shot skips the step instead of ending the player), and more than 10 players run sequentially in rounds of 10 (waiting tiles show `queued`). The Day 4 20-player live control (`2026-12-17_154617`) ran 605 s, 700 steps, 3/20 finished, 5,325 MB peak, **no screenshot timeouts and no player stopped at step 1** (shortest run 21 steps).
- **The bench found 1 of 5 real hand-fixed bugs on Day 5 (1 confirmed), up from 0 of 5 on Day 4; Day 6 left the score unchanged at 1 of 5.** The general oracles added on Day 5 (expect-then-check, dead-input pixel probe, double-effect, six-shape edge/fit probe, same-twice replay comparison, console/error notes) caught the parcel skins that vanish on the second ride. Day 6 added an in-play fit probe (wide and narrow players, steps 3/10/20, DOM scan + model check, seen twice = note, checker replays the actions) and re-ran only the move-cue build and the live control: it raised 0 notes on both. The wide player's step-10 probe (right after Retry) did find the clipped Move cue once, but it was not seen at steps 3 or 20, so it stayed a miss. The other four are still missed: an intermittent hit target that did not miss in 10 first clicks, the Move cue clipped only while playing, a brake that tips a stack, and a Play click that also steers. The expect oracle is noisy (it fed 10 of 20 joined problems across bench and control), the dead-input probe is only reliable on DOM controls, and the live control raised 4 notes with 1 false confirmation on Day 5 and 3 notes with 0 confirmed on Day 6. Day 4 vs Day 5 vs Day 6 columns, false notes and per-oracle counts: [docs/BENCH.md](docs/BENCH.md).
- **The live game changed during Day 4.** The current <https://topheavy.mulualem.com> now includes a stacking puzzle before the ride, so the control run is against today's build, not the exact build the five fixes landed in; the before/after GIF uses the bench's own fix commit `4bfe9a8`.
- **Verification is one fresh checker per joined problem** (up to 15 steps, 5 in parallel, own clip). It catches false positives and tester error, but it can also miss an intermittent bug that does not repeat on a fresh load. In the Tablecloth 10-player run, 26 notes joined into 2 problems and both were `not_reproduced` by single checkers; the loading-screen slowness was real under 10-player GPU contention but did not happen for a single checker, so it stayed out of the top 5.
- **Short sessions.** Each player stops at 40 steps or 4 minutes, at 1280×800, 390×844, or 3440×1080 for the optional `--wide` player. Long levels, slow loaders and multi-minute tutorials get cut off.
- **One game at a time, muted, no logins.** Audio is muted with `--mute-audio`; no sound is tested. Games behind a login or heavy anti-bot check are out of scope.
- **"Finished" is the model saying `done`**, not an objective win-state detector. In `2026-12-17_140415` the `impatient` player's final note said "gave up" but it was still counted finished; later runs treat gave-up as not finished (so earlier finished counts are slightly generous).
- **Problem notes still start as one model's judgment.** Verification reduces false positives (2 found / 0 confirmed on Day 3 Tablecloth) but is not a human review; watch the clip before filing. The 2048 Day 2 run had clear tester-error risk (50 ms touch swipes, no explicit focus step), which Day 3 addressed with focus and prompt fixes.
- **Join dedupe is better but not solved.** In the Tablecloth 10-player run, 26 notes joined into 2 groups; in the Day 2 Tablecloth run 7 notes became 7 single-player groups because their titles differed. One text-only join call can still over- or under-merge.
- **Runs are local.** `_/runs/` is gitignored; raw videos are pruned after clips are cut (the report uses the small 4 s clips and screenshots). Only the chosen pictures in `docs/media/` are committed. Re-running produces fresh run directories; `pnpm report` opens the newest one.
- **Network fragility.** Empty/invalid output retries 2 times with a JSON reminder and network errors retry 3 times, then the step becomes a wait; no Day 3–4 player stopped with `model error`. Day 3 retry rates were 19.9%, 49.5% and 21.3%; Day 4's were 2.6%–15.5%. One Day 4 control attempt (`2026-12-17_153736`) failed at `page.goto` with a transient DNS `ERR_NAME_NOT_RESOLVED` (0 calls, 20 s) and was re-run successfully.
- **Model cost is API-reported** (`usage.cost`); it excludes the build sessions' own tokens (not logged in the repo). A five-player run costs about $0.10–$0.21; a ten-player run about $0.12–$0.20; verification adds about $0.01–$0.04.
- **Requirements:** Node 22, pnpm, Playwright Chromium (inside `.playwright-browsers/`), macOS Keychain for the Fireworks key, optional ffmpeg/ffprobe for clips. Only tested on macOS.

## Repo layout

| Path | What it is |
|---|---|
| `play.mjs` | Day 1 single-player loop (`pnpm play <url>`) |
| `swarm.mjs` | Multi-player swarm, live frame push, problem notes, clips, join, verification, report, Day 5 oracles and probe re-runs (`pnpm swarm <url>`) |
| `live.mjs` | Localhost live wall (`--live`): 0.5 s frames, last thought, red problem flash |
| `report.mjs` | Self-contained `report.html` builder and `pnpm report` opener |
| `docs/runs/*.md` | Per-game results with 2 screenshots and all joined problems |
| `docs/index.html` | Static judges page: bench table (Day 4/5/6), cost, speed, SVG diagram, links (no build step, no external fonts or scripts) |
| `docs/DEMO-SCRIPT.md` | 2-minute demo video script: shot list with times and spoken lines |
| `docs/SUBMISSION.md` | Form numbers: description, what is new, Nexus/models, cost and calls, team, links |
| `docs/BENCH.md` | Day 4–6 time-machine bench: 5 old Top Heavy builds, Day 4 vs Day 5 vs Day 6 found/confirmed, false notes on the control, GIF/PNG |
| `docs/media/` | Chosen screenshots, `live.png`, `live-day4.png`, `report.png`, `wall.png`, `wall.gif`, `bench-movecue.gif`, `bench-parcels.png` |
| `docs/BUILD-LOG.md` | Dated diary: what we tried, what failed, the outage and retries, numbers |
| `docs/NEXUS.md` | How Nexus was used: Pi harness, `auto`, prompts, model ids, cost, speed |
| `_/runs/` | Raw local runs (gitignored): `report.html`, `result.md`, `problems.json`, logs, screenshots, clips |
