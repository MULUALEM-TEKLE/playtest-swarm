# Playtest Swarm

**Paste a web game link. 20 AI players play it at once and tell you where real players will get stuck.**

![Five AI players playing 2048 at once — the last 3 screens of each player from the latest swarm run](docs/media/wall.png)

▶ **[Watch the 10 s live wall (docs/media/wall.gif)](docs/media/wall.gif)** — 5 players, 40 steps, one frame per step. Hero from run `2026-12-17_142119` on play2048.co.

> Built at the Fireworks Ultra-fast Buildathon (Indie track). All code written by Pi through **Fireworks Nexus Auto** (open models only). Everything in this repo was built on 17 December 2026 — see [docs/BUILD-LOG.md](docs/BUILD-LOG.md) and [docs/NEXUS.md](docs/NEXUS.md).

## The problem

- You ship a web game and the only playtest you get is your own — on your laptop, with your mouse, knowing how it works.
- Real players show up on a phone, with only a keyboard, with no patience, and clicking the wrong thing first.
- Hiring testers is slow and expensive. A five-player AI swarm costs **$0.10–$0.21** and finishes in **2.5–4.8 minutes**, with a clip for every problem it hit.

## How it works

```mermaid
flowchart LR
  link["Game link"] --> chars["5 characters<br/>first-timer · impatient · phone · keyboard-only · breaker"]
  chars --> see["See<br/>screenshot"]
  see --> think["Think<br/>Fireworks Nexus Auto (model auto)<br/>one JSON action"]
  think --> act["Act<br/>click / drag / key / wait / done"]
  act --> see
  think --> note["Problem note<br/>kind · what · where"]
  note --> clip["Screenshot + 4 s clip<br/>3 s before the step"]
  clip --> join["Join call<br/>groups the same problem across players"]
  join --> report["problems.json + result.md"]
```

1. **One Chromium, one context per player.** Desktop players get 1280×800; the phone player gets 390×844 with real touch taps/swipes. Every context records video.
2. **All players run at once.** Each player loops: screenshot → send the image plus its character, style and goal to Nexus `auto` → parse one JSON action → do it. Up to N model calls are in flight.
3. **Each step can also flag a problem:** `{"kind":"stuck|broken|confusing|slow","what":"...","where":"..."}`. That step's screenshot is kept and ffmpeg cuts a 4 s clip (3 s before the step) from the player's video.
4. **Stops** each player at `done`, 40 steps, or 4 minutes. A player that gives up (the `impatient` rule) counts as **not finished**.
5. **Join step.** A text-only model call gets all problem notes and groups the same problem from different players into `problems.json` (title, kind, players hit, steps to repeat, clips, screenshots, notes) and `result.md` (per-player table, joined problems, cost, slowest call).

### The characters

| id | Viewport | Style | Own rule |
|---|---|---|---|
| `first-timer` | 1280×800 | Reads nothing, clicks what looks clickable | — |
| `impatient` | 1280×800 | Fast actions, short waits and fast drags | Gives up after 3 repeated real actions; waits do not count |
| `phone` | 390×844, touch | Touch only, taps and swipes | Click/drag run as touch events; key actions coerced to wait |
| `keyboard-only` | 1280×800 | Keyboard only: Tab, Enter, Space, Arrows, Escape | Click/drag coerced to Tab |
| `breaker` | 1280×800 | Odd input to break the game | Double clicks, off-screen drags, pause/resume + resize every 4th step |

`--players N` cycles these characters and adds ids like `phone-2` for repeats.

## Quick start

```bash
pnpm i
pnpm swarm <url> --players 5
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

- `--players N` — simultaneous players (default 5, max 10).
- `--goal "<text>"` — goal sent to every player. Default: `play this game like a new player and try to reach its first win or level end`.
- `pnpm play <url>` — Day 1 single-player mode (same loop, one player, 40 steps / 5 min).
- Env: `FIREWORKS_MODEL` (default `auto`), `FIREWORKS_BASE_URL` (default `https://api.fireworks.ai/inference/v1`).
- `ffmpeg`/`ffprobe` on PATH cut the 4 s clips; without them the raw `video.webm` is referenced.

Output lands in `_/runs/<YYYY-MM-DD_HHMMSS>/` (`result.md`, `problems.json`, `log.txt`, `join.log`, `players/<id>/log.txt`, `step-NN.png`, `video.webm`, `clips/*.mp4`). `_/` is gitignored and never committed.

## Results

Real numbers from `_/runs/*/result.md` and `problems.json` on 17 Dec 2026. Each game links to a page with 2 screenshots and every joined problem.

| Game | Players | Finished | Problems found | Top problem | Cost | Time |
|---|---|---|---|---|---|---|
| [Tablecloth Trick](docs/runs/tablecloth.md) — own WebGPU game | 5 | **1/5** | **7** | Keyboard-only blocked: Enter does nothing on Play/Resume and there is no keyboard way to drag the cloth (4 of the 7 notes) | $0.1225 | 278 s |
| [Topheavy](docs/runs/topheavy.md) — own 3D sled game | 5 | **2/5** | 2 | Rope puzzle unusable with keyboard only; cart does not respond to drag | $0.1326 | 255 s |
| [2048](docs/runs/2048.md) — public third-party test | 5 | **0/5** | 4 | Arrow keys ignored on 2048 board (2 players, 4 clips) | $0.2081 | 156 s |

The Tablecloth run is the richest: `keyboard-only` hit 4 blockers (no focus indicator, Enter does nothing on Play or Resume, and Level 1 only accepts a mouse drag), the `phone` player sat on a "Get ready..." banner for 7.5 s, and `first-timer` still reached the Level 3 results screen and answered `done`.

All six swarm runs, including the two earlier Tablecloth iterations and the second Topheavy run:

| Run | Game | Goal | Finished | Problems | Steps | Cost | Time | Avg / slowest call | Retries |
|---|---|---|---|---|---|---|---|---|---|
| `2026-12-17_140113` | Tablecloth | first 3 tables | 2/5 | 1 | 148 | $0.147269 | 168 s | 2,555 / 6,146 ms | 1 |
| `2026-12-17_140415` | Tablecloth | first 3 tables | 3/5 | 2 | 122 | $0.096795 | 155 s | 2,439 / 11,075 ms | 0 |
| `2026-12-17_140703` | Topheavy | default | 2/5 | 2 | 176 | $0.132625 | 255 s | 2,624 / 9,251 ms | 1 |
| `2026-12-17_141124` | Tablecloth | first 3 tables | 1/5 | 7 | 178 | $0.122532 | 278 s | 4,123 / 27,620 ms | 14 (+2 join) |
| `2026-12-17_141631` | Topheavy | default | 0/5 | 2 | 190 | $0.180524 | 287 s | 3,138 / 8,512 ms | 6 |
| `2026-12-17_142119` | 2048 | default | 0/5 | 4 | 167 | $0.208077 | 156 s | 2,082 / 7,064 ms | 12 |

Day 1 single player (`pnpm play`): run `2026-12-17_135254`, Tablecloth Table 1 — **won in 4 steps, 24 s, $0.002550** (4,602 tokens), average 3,120 ms, slowest 3,747 ms. See [docs/BUILD-LOG.md](docs/BUILD-LOG.md).

## Built with Fireworks Nexus

- **Everything here was written by Pi through Fireworks Nexus Auto (open models only).** Pi ran headlessly with the three prompts in `_/task-*.md` (copied word for word into [docs/NEXUS.md](docs/NEXUS.md)); no human-written application code.
- The playtest scripts call the OpenAI-compatible API at `https://api.fireworks.ai/inference/v1` with **`model: "auto"`**.
- **Model Nexus picked:** every one of the 991 calls (985 screenshot steps + 6 text-only join calls) returned **`deepseek-v4p1-flash-1214-ultrafast`**. No other model id appears in any log.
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
| **Total** | **991** | **1,393,202** | **$0.890372** |

- **Speed per step:** 985 step calls, average 2,873 ms, median 2,438 ms, 95th percentile 5,669 ms, slowest 27,620 ms. Parallel players mean a five-player run finishes in 2.5–4.8 minutes.
- Retries: 3 attempts (0 / 1.5 / 4 s) per model call; `max_tokens` 3000. Full details, prompts and failure counts: [docs/NEXUS.md](docs/NEXUS.md).

## AI disclosure and what was built before the event

- **Built before the event: nothing.** The repo started on **17 December 2026** (first commit `28c81cc`, 13:50 EAT); all code, docs and runs in this repo were made on 17 December 2026.
- **AI-written:** all application code (`play.mjs`, `swarm.mjs`) and these docs were written by AI — Pi running through Fireworks Nexus Auto — with the task prompts recorded in [docs/NEXUS.md](docs/NEXUS.md). The humans set the goal, ran the chain, and reviewed the results.
- **AI players:** the testers are AI models looking at screenshots and choosing actions; their problem notes are model judgments, not human-verified bug reports.
- **Games tested:** our own games on `mulualem.com` (Tablecloth Trick, Topheavy) plus the public third-party `play2048.co` as an extra test. No client games, no accounts, no logins.

## Limits, honest

- **20 players is the pitch; 5 is what we ran.** The CLI caps `--players` at **10** (default 5), and every recorded run used 5. Each extra player is one more browser context and one more parallel model call; 20 has not been tested.
- **Short sessions.** Each player stops at 40 steps or 4 minutes, at 1280×800 or 390×844. Long levels, slow loaders and multi-minute tutorials get cut off.
- **One game at a time, muted, no logins.** Audio is muted with `--mute-audio`; no sound is tested. Games behind a login or heavy anti-bot check are out of scope.
- **"Finished" is the model saying `done`**, not an objective win-state detector. In `2026-12-17_140415` the `impatient` player's final note said "gave up" but it was still counted finished; later runs treat gave-up as not finished (so earlier finished counts are slightly generous).
- **Problem notes are unverified.** They are what one model saw on one screenshot; expect false positives and missed bugs. The 2048 run is the clearest example: our 50 ms touch swipes and lack of an explicit focus step may explain some "stuck" notes, and the tutorial overlay really does sit on the board. Always watch the clip before filing.
- **Join dedupe is weak.** In the featured Tablecloth run all 7 notes became 7 single-player groups because their titles differed; only the 2048 run grouped two players under one problem. One text-only join call is not enough to merge near-duplicates.
- **The report is files, not an app.** There is no web report page yet: `result.md` + `problems.json` plus clips and screenshots in `_/runs/<time>/`. A report UI is the next step.
- **Runs are local.** `_/runs/` is gitignored (raw videos are ~200 MB per 5-player run); only the chosen screenshots in `docs/media/` are committed. Re-running produces fresh run directories.
- **Network fragility.** Model calls retry 3 times, but an outage can still end a player: in `2026-12-17_142119` three players stopped on `fetch failed` after 3 attempts (the other two finished and the join call succeeded). `2026-12-17_141124` recovered from 14 retries plus 2 on the join call.
- **Model cost is API-reported** (`usage.cost`); it excludes the build sessions' own tokens (not logged in the repo). A five-player run costs about $0.10–$0.21.
- **Requirements:** Node 22, pnpm, Playwright Chromium (inside `.playwright-browsers/`), macOS Keychain for the Fireworks key, optional ffmpeg/ffprobe for clips. Only tested on macOS.

## Repo layout

| Path | What it is |
|---|---|
| `play.mjs` | Day 1 single-player loop (`pnpm play <url>`) |
| `swarm.mjs` | Multi-player swarm, problem notes, clips, join, report (`pnpm swarm <url>`) |
| `docs/runs/*.md` | Per-game results with 2 screenshots and all joined problems |
| `docs/media/` | Chosen screenshots, `wall.png` and `wall.gif` (3.3 MB total) |
| `docs/BUILD-LOG.md` | Dated diary: what we tried, what failed, the outage and retries, numbers |
| `docs/NEXUS.md` | How Nexus was used: Pi harness, `auto`, prompts, model ids, cost, speed |
| `_/runs/` | Raw local runs (gitignored): `result.md`, `problems.json`, logs, screenshots, videos, clips |
