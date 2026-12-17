# Playtest Swarm

AI players that play a web game and report where people get stuck, what breaks and what they did not understand (Fireworks Ultra-fast Buildathon, Indie track).

**Day 1 scope (this repo right now):** one AI player plays one level of one web game to the end, driven by screenshots and Fireworks Nexus Auto vision.

## What the player does

`play.mjs`:

1. Launches Playwright Chromium at 1280x800 with `--enable-unsafe-webgpu --enable-features=Vulkan,WebGPU --mute-audio` (new headless, full Chromium channel).
2. Checks WebGPU is available. If it fails on `tablecloth.mulualem.com`, it says so and falls back to another game on `mulualem.com` (never any other site).
3. Loops: screenshot → send the image plus a short goal to Fireworks Nexus Auto (OpenAI-compatible API at `https://api.fireworks.ai/inference/v1`, model `auto`) → parse ONE JSON action → do it.
4. Supported actions: `click {x,y}`, `drag {x1,y1,x2,y2,duration}`, `key {key}`, `wait {ms}`, `done {note}`.
5. Stops at `done`, 40 steps, or 5 minutes.
6. Saves every screenshot, a one-line-per-step log, browser console log and `result.md` in `_/runs/<timestamp>/`.

Each log line has: step, action JSON, model time in ms, tokens (prompt/completion/total), cost when the API shows it, and the model id the API actually returned.

## Requirements

- Node 22
- pnpm (do not use npm)
- macOS Keychain item holding the Fireworks API key:
  - service `fireworks-api-key`, or service `FireworksAI` with account `fireworks-api-key`
  - The key is read at run time via `security find-generic-password` in a child process. It is never printed, logged, or written to a file.

## Setup

```bash
pnpm install
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" pnpm exec playwright install chromium
```

Browsers are kept in `.playwright-browsers/` inside this folder (gitignored). `play.mjs` picks that path up automatically.

## Run

```bash
pnpm play https://tablecloth.mulualem.com
```

Optional custom goal:

```bash
pnpm play <url> --goal "Reach the win screen, then answer done."
```

Env overrides: `FIREWORKS_MODEL` (default `auto`), `FIREWORKS_BASE_URL` (default `https://api.fireworks.ai/inference/v1`).

## Output

`_/runs/<YYYY-MM-DD_HHMMSS>/`:

- `step-01.png`, `step-02.png`, … — screenshot before each action
- `log.txt` — one line per step
- `browser.log` — page console errors/warnings
- `result.md` — finished or not, steps, average/slowest/fastest model time, tokens, cost shown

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

## Rules

- Every browser starts with `--mute-audio`; no sound.
- Browser is closed in a `finally` block.
- Nothing is installed outside this folder.
- Only our own games on `mulualem.com` are played in tests and demos.
