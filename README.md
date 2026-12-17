# Playtest Swarm

AI players that play a web game and report where people get stuck, what breaks and what they did not understand (Fireworks Ultra-fast Buildathon, Indie track).

**Day 1:** one AI player plays one level of one web game to the end, driven by screenshots and Fireworks Nexus Auto vision.

**Day 2 (this repo right now):** many AI players with different characters play the same game at the same time. Each step the model can flag a problem, we keep the screenshot and a 3-second-before clip, and at the end the model joins the same problem across players into `problems.json`.

## What the swarm does

`swarm.mjs`:

1. Launches ONE Playwright Chromium (new headless, `--enable-unsafe-webgpu --enable-features=Vulkan,WebGPU --mute-audio`).
2. Opens one browser context per player: desktop players at 1280x800, the phone player at 390x844 with touch. Every context records video (Playwright `recordVideo`).
3. Runs all players at the same time (up to N parallel model calls). Each player loops: screenshot → send the image plus its own character, style and goal to Fireworks Nexus Auto (`https://api.fireworks.ai/inference/v1`, model `auto`) → parse ONE JSON action → do it.
4. Stops each player at `done`, 40 steps, or 4 minutes.
5. Each step the model can also return an optional `problem`:
   `{"kind":"stuck|broken|confusing|slow","what":"...","where":"..."}`.
   That step's screenshot is kept and a 4 s clip (3 s before the step) is cut from the player's video with ffmpeg (if ffmpeg is missing, the full video is referenced instead).
6. At the end, the model gets all problem notes (text only) and groups the same problem from different players. Results go to `problems.json` and `result.md`.
7. Every model call logs its own time, tokens, cost and the model id returned. Total cost and the slowest call are summed in `result.md`.

### Players (characters)

| id | Viewport | Style | Own rule |
|---|---|---|---|
| `first-timer` | 1280x800 | Reads nothing, clicks what looks clickable | — |
| `impatient` | 1280x800 | Fast actions, short waits and drags | Gives up after 3 failed tries (3 repeated real actions); waits are not tries |
| `phone` | 390x844, touch | Touch only, taps and swipes | Actions run as touch events (CDP touch swipe, tap); key actions coerced to wait |
| `keyboard-only` | 1280x800 | Keyboard only (Tab, Enter, Space, Arrows, Escape) | Click/drag coerced to Tab |
| `breaker` | 1280x800 | Odd input to break the game | Clicks become double clicks, even-step drags go off-screen, every 4th step does pause/resume and resizes the window |

With `--players N`, characters cycle in that order and repeats get ids like `phone-2`.

## Requirements

- Node 22
- pnpm (do not use npm)
- macOS Keychain item holding the Fireworks API key:
  - service `fireworks-api-key`, or service `FireworksAI` with account `fireworks-api-key`
  - The key is read at run time via `security find-generic-password` in a child process. It is never printed, logged, or written to a file.
- Optional: `ffmpeg` and `ffprobe` on PATH for cutting problem clips (without them the raw video is referenced).

## Setup

```bash
pnpm install
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" pnpm exec playwright install chromium
```

Browsers are kept in `.playwright-browsers/` inside this folder (gitignored). The scripts pick that path up automatically.

## Run

Day 1 — one player:

```bash
pnpm play https://tablecloth.mulualem.com
pnpm play <url> --goal "Reach the win screen, then answer done."
```

Day 2 — swarm of players:

```bash
pnpm swarm https://tablecloth.mulualem.com --players 5 --goal "play the first 3 tables"
pnpm swarm https://topheavy.mulualem.com --players 5
```

Options:

- `--players N` — number of simultaneous players (default 5, max 10).
- `--goal "<text>"` — goal sent to every player. Default: `play this game like a new player and try to reach its first win or level end`.

Env overrides: `FIREWORKS_MODEL` (default `auto`), `FIREWORKS_BASE_URL` (default `https://api.fireworks.ai/inference/v1`).

## Output

`_/runs/<YYYY-MM-DD_HHMMSS>/`:

- `result.md` — per player: finished?, steps, stop reason, problems, cost, slowest call; joined problems; total cost; slowest model call overall.
- `problems.json` — joined problems: `title`, `kind`, `players_hit`, `players`, `steps_to_repeat`, `clips`, `screenshots`, `notes` (plus url, goal, generated_at, players).
- `log.txt` — one line per step across all players, with action, model time, tokens, cost, model id, problem, character notes.
- `join.log` — the problem-joining model call.
- `players/<id>/log.txt`, `browser.log`, `step-NN.png` (screenshot before each action), `video.webm` (full context recording), `clips/step-NN-<kind>.mp4` (4 s clip: 3 s before the problem step).

Day 1 output (`pnpm play`): `step-01.png`, …, `log.txt`, `browser.log`, `result.md` in `_/runs/<timestamp>/`.

`_/` is gitignored and never committed.

## Day 1 result

Run `2026-12-17_135254` against `https://tablecloth.mulualem.com` (Table 1, "One Plate"):

- WebGPU worked (Apple / metal-3) in new-headless Chromium.
- Finished: **yes** — model clicked Play, dragged the cloth hem down fast, saw the "Clean!" 3-star win screen and answered `done` on step 4.
- 4 steps, 24 s wall clock.
- Model: `auto` → returned `deepseek-v4p1-flash-1214-ultrafast`.
- Model time: avg 3120 ms, slowest 3747 ms, fastest 2255 ms.
- Cost shown by API: $0.002550 total (4602 tokens).
- One step (step 3) hit the 512 completion-token cap and returned unparseable JSON; the player treated it as a 500 ms wait and continued.

## Day 2 results

### Tablecloth — goal "play the first 3 tables" (5 players)

Run `2026-12-17_141124` against `https://tablecloth.mulualem.com`:

- Finished: **1/5** — `first-timer` reached the Level 3 results screen and said done; `impatient` gave up after 3 failed tries; `phone` and `keyboard-only` hit the 40-step limit; `breaker` hit the 4-minute limit.
- 178 steps, 179 model calls (178 steps + 1 join), 278 s wall clock.
- 7 problem notes from players, joined into **7 problems** in `problems.json`, each with a clip (7 clips). Main findings: keyboard-only has no way to do the required drag and no visible focus; the "Get ready…" banner stalled for the phone player; Enter on Play/Resume did nothing for keyboard-only; a first-timer drag did not move the cloth.
- Cost shown by API: **$0.122532** total (227,574 tokens).
- Model time: avg 4123 ms, **slowest single call 27,620 ms** (`first-timer` step 29).
- 14 transient `fetch failed` errors were retried; no run failed.
- Earlier run with the same code path (`2026-12-17_140415`): 3/5 finished, 2 joined problems, $0.096795, slowest call 11,075 ms.

### Topheavy — default goal (5 players, second game proof)

Run `2026-12-17_140703` against `https://topheavy.mulualem.com` with no `--goal` (default: "play this game like a new player and try to reach its first win or level end"):

- Finished: **2/5** — `impatient` and `breaker` reached the "First Hill" level-end results screen; `first-timer`, `phone` and `keyboard-only` hit the 40-step limit.
- 176 steps, 177 model calls, 255 s wall clock.
- 2 problem notes → **2 problems** in `problems.json` with 2 clips: "Cart does not respond to drag" (first-timer) and "Rope puzzle unusable with keyboard only" (keyboard-only).
- Cost shown by API: **$0.132625** total (233,864 tokens).
- Model time: avg 2624 ms, **slowest single call 9251 ms** (`impatient` step 30).
- One transient `fetch failed` was retried.

## Rules

- Every browser starts with `--mute-audio`; no sound.
- Browsers and contexts are closed in `finally` blocks.
- The API key is read from Keychain at run time and never printed, logged or written to a file.
- Nothing is installed outside this folder.
- Only our own games on `mulualem.com` are played in tests and demos.
- `_/` is never committed.
