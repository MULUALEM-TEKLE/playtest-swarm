# Playtest Swarm

**Paste a web game link. 20 AI players play it at once and tell you where real players will get stuck.**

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

1. **One Chromium, one context per player.** Desktop players get 1280×800; the phone player gets 390×844 with real touch taps/swipes. Every context records video. `--live` also grabs a JPEG frame every 0.5 s for the localhost live wall.
2. **All players run at once.** Each player loops: screenshot → send the image plus its character, style and goal to Nexus `auto` → parse one JSON action → do it. Up to N model calls are in flight. Empty or invalid JSON is retried up to 2 times with a short reminder of the JSON format; a bad answer never ends a player.
3. **Each step can also flag a problem:** `{"kind":"stuck|broken|confusing|slow","what":"...","where":"..."}`. That step's screenshot is kept and ffmpeg cuts a 4 s clip (3 s before the step) from the player's video. Keyboard players get the game canvas focused/clicked once before step 1, and the prompt teaches the difference between "the game did not react" and "nothing could move".
4. **Stops** each player at `done`, 40 steps, or 4 minutes. A player that gives up (the `impatient` rule) counts as **not finished**.
5. **Join step.** A text-only model call gets all problem notes and groups the same problem from different players into `problems.json` (title, kind, severity, players hit, steps to repeat, fix idea, clips, screenshots, notes).
6. **Verify every joined problem.** A fresh checker player follows the steps to repeat (up to 15 steps, 5 checkers in parallel) and marks it **confirmed / not reproduced / tester error**, with its own clip. Only confirmed problems go into the top 5, sorted by severity (blocker → major → minor) then players hit. The report shows the counts (e.g. "2 found, 0 confirmed").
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

The Day 2 Tablecloth run is still the richest raw run: `keyboard-only` hit 4 blockers (no focus indicator, Enter does nothing on Play or Resume, and Level 1 only accepts a mouse drag), the `phone` player sat on a "Get ready..." banner for 7.5 s, and `first-timer` still reached the Level 3 results screen and answered `done`. On Day 3 the canvas is focused before a keyboard player acts and the prompt separates "the game did not react" from "nothing could move", so the same game stopped raising those keyboard notes.

All nine documented swarm runs (Day 2 + Day 3):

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

Day 3 also had 6 short smoke runs during development (2–5 players, `--max-steps` 2–15; 187 calls, $0.120100) not listed above.

Day 1 single player (`pnpm play`): run `2026-12-17_135254`, Tablecloth Table 1 — **won in 4 steps, 24 s, $0.002550** (4,602 tokens), average 3,120 ms, slowest 3,747 ms. See [docs/BUILD-LOG.md](docs/BUILD-LOG.md).

## Built with Fireworks Nexus

- **Everything here was written by Pi through Fireworks Nexus Auto (open models only).** Pi ran headlessly with the four prompts in `_/task-*.md` (Day 1, Day 2, Day 3, docs pass; copied word for word into [docs/NEXUS.md](docs/NEXUS.md)); no human-written application code.
- The playtest scripts call the OpenAI-compatible API at `https://api.fireworks.ai/inference/v1` with **`model: "auto"`**.
- **Model Nexus picked:** every one of the **1,534 calls** in the documented runs (991 on Day 1–2 + 543 on Day 3, including 19 verification checker calls) returned **`deepseek-v4p1-flash-1214-ultrafast`**. Counting the 6 short Day 3 smoke runs too: 1,721 calls, same model id. No other model id appears in any log.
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
| **Documented total** | **1,534** | **2,172,965** | **$1.282386** |
| Day 3 smoke runs (6 short runs) | 187 | 285,803 | $0.120100 |
| **All runs total** | **1,721** | **2,458,768** | **$1.402486** |

- **Speed per step:** Day 1–2's 985 step calls averaged 2,873 ms (median 2,438 ms, 95th percentile 5,669 ms, slowest 27,620 ms). Day 3 runs averaged 5,413 ms (10 players), 7,701 ms (20 players) and 5,675 ms (10 players) per call under more network retries; slowest Day 3 call 27,661 ms. Parallel players mean a five-player run finishes in 2.5–4.8 minutes and a ten-player run in about 4.6–7.7 minutes including verification.
- **Retries (Day 3):** empty/invalid JSON is retried up to 2 times with a short reminder of the JSON format, then treated as a wait; network errors are retried up to 3 times. Retry rates were 19.9%, 49.5% and 21.3% of calls in the three Day 3 runs; **no Day 3 player stopped with `model error`**. Full details, prompts and failure counts: [docs/NEXUS.md](docs/NEXUS.md).

## AI disclosure and what was built before the event

- **Built before the event: nothing.** The repo started on **17 December 2026** (first commit `28c81cc`, 13:50 EAT); all code, docs and runs in this repo were made on 17 December 2026.
- **AI-written:** all application code (`play.mjs`, `swarm.mjs`) and these docs were written by AI — Pi running through Fireworks Nexus Auto — with the task prompts recorded in [docs/NEXUS.md](docs/NEXUS.md). The humans set the goal, ran the chain, and reviewed the results.
- **AI players:** the testers are AI models looking at screenshots and choosing actions; their problem notes are model judgments, and the fresh verification checkers are AI models too. "Confirmed" means a second AI player reproduced it in a fresh context — not a human bug report.
- **Games tested:** our own games on `mulualem.com` (Tablecloth Trick, Topheavy) plus the public third-party `play2048.co` as a Day 2 extra test (not used again on Day 3 because it shows ads). No client games, no accounts, no logins.

## Limits, honest

- **20 players ran, on a 16 GB Mac — with a caveat.** 10 players peaked at **4,369 MB** and took 280 s (Topheavy) / 459 s with verification (Tablecloth). 20 players peaked at **5,883 MB** and took 470 s, but 20 parallel contexts plus the live wall saturated CPU/GPU: 8 players hit `page.screenshot` 30 s timeouts, retry rate reached 49.5%, and the run managed only 95 steps (0/20 finished). For real depth at 20, run two rounds of 10; the CLI allows up to 20.
- **Verification is one fresh checker per joined problem** (up to 15 steps, 5 in parallel, own clip). It catches false positives and tester error, but it can also miss an intermittent bug that does not repeat on a fresh load. In the Tablecloth 10-player run, 26 notes joined into 2 problems and both were `not_reproduced` by single checkers; the loading-screen slowness was real under 10-player GPU contention but did not happen for a single checker, so it stayed out of the top 5.
- **Short sessions.** Each player stops at 40 steps or 4 minutes, at 1280×800 or 390×844. Long levels, slow loaders and multi-minute tutorials get cut off.
- **One game at a time, muted, no logins.** Audio is muted with `--mute-audio`; no sound is tested. Games behind a login or heavy anti-bot check are out of scope.
- **"Finished" is the model saying `done`**, not an objective win-state detector. In `2026-12-17_140415` the `impatient` player's final note said "gave up" but it was still counted finished; later runs treat gave-up as not finished (so earlier finished counts are slightly generous).
- **Problem notes still start as one model's judgment.** Verification reduces false positives (2 found / 0 confirmed on Day 3 Tablecloth) but is not a human review; watch the clip before filing. The 2048 Day 2 run had clear tester-error risk (50 ms touch swipes, no explicit focus step), which Day 3 addressed with focus and prompt fixes.
- **Join dedupe is better but not solved.** In the Tablecloth 10-player run, 26 notes joined into 2 groups; in the Day 2 Tablecloth run 7 notes became 7 single-player groups because their titles differed. One text-only join call can still over- or under-merge.
- **Runs are local.** `_/runs/` is gitignored; raw videos are pruned after clips are cut (the report uses the small 4 s clips and screenshots). Only the chosen pictures in `docs/media/` are committed. Re-running produces fresh run directories; `pnpm report` opens the newest one.
- **Network fragility.** Empty/invalid output retries 2 times with a JSON reminder and network errors retry 3 times, then the step becomes a wait; no Day 3 player stopped with `model error`. Day 3 retry rates were 19.9%, 49.5% and 21.3% (network was flaky); in the 20-player run CPU load caused 8 screenshot timeouts.
- **Model cost is API-reported** (`usage.cost`); it excludes the build sessions' own tokens (not logged in the repo). A five-player run costs about $0.10–$0.21; a ten-player run about $0.12–$0.20; verification adds about $0.01–$0.04.
- **Requirements:** Node 22, pnpm, Playwright Chromium (inside `.playwright-browsers/`), macOS Keychain for the Fireworks key, optional ffmpeg/ffprobe for clips. Only tested on macOS.

## Repo layout

| Path | What it is |
|---|---|
| `play.mjs` | Day 1 single-player loop (`pnpm play <url>`) |
| `swarm.mjs` | Multi-player swarm, live frame push, problem notes, clips, join, verification, report (`pnpm swarm <url>`) |
| `live.mjs` | Localhost live wall (`--live`): 0.5 s frames, last thought, red problem flash |
| `report.mjs` | Self-contained `report.html` builder and `pnpm report` opener |
| `docs/runs/*.md` | Per-game results with 2 screenshots and all joined problems |
| `docs/media/` | Chosen screenshots, `live.png`, `report.png`, `wall.png`, `wall.gif` (~8 MB total) |
| `docs/BUILD-LOG.md` | Dated diary: what we tried, what failed, the outage and retries, numbers |
| `docs/NEXUS.md` | How Nexus was used: Pi harness, `auto`, prompts, model ids, cost, speed |
| `_/runs/` | Raw local runs (gitignored): `report.html`, `result.md`, `problems.json`, logs, screenshots, clips |
