# How Fireworks Nexus was used

Everything in this repo — the playtest scripts, the docs, the fixes — was built by **Pi** driven through **Fireworks Nexus** with the model set to **`auto`**. The Pi harness was invoked headlessly with the three task prompts in `_/task-*.md` (reproduced below, word for word, no secrets). All application code is in `play.mjs` (Day 1, one player) and `swarm.mjs` (Day 2, swarm).

## The harness

```bash
# Day 1
pi -p "$(cat _/task-day1.md)"

# Day 2
pi -p "$(cat _/task-day2.md)"

# Day 3 (docs)
pi -p "$(cat _/task-docs.md)"
```

After Day 2, `_/chain.sh` ran the swarm twice more (Topheavy and 2048) and then the docs task, all on 17 Dec 2026.

The playtest scripts themselves also call Fireworks Nexus directly. Every model call goes to the OpenAI-compatible endpoint:

- Base URL: `https://api.fireworks.ai/inference/v1` (override: `FIREWORKS_BASE_URL`)
- Request model: **`auto`** (override: `FIREWORKS_MODEL`)
- Endpoint: `POST /chat/completions`, one screenshot (image) + system/user text per step; the join call is text-only
- `max_tokens`: 512 on Day 1 and the first swarm run, raised to **3000** for later runs
- Timeout: 120 s per call; retries: 3 attempts with 0 / 1.5 / 4 s backoff
- API key: read at run time from the macOS Keychain in a child process (`security find-generic-password`); never printed, logged, or written to a file, and not in this repo

## Model ids seen

| Where | Requested | Returned by the API |
|---|---|---|
| Day 1 single-player (`play.mjs`) | `auto` | `deepseek-v4p1-flash-1214-ultrafast` |
| All 6 swarm runs, step calls and join calls (`swarm.mjs`) | `auto` | `deepseek-v4p1-flash-1214-ultrafast` |

That is the only model id present in any `_/runs/*/log.txt` or `join.log`: **991 calls** (985 step calls + 6 join calls), all returned `deepseek-v4p1-flash-1214-ultrafast` from Nexus `auto`.

## Cost and tokens per run

Every call logs its own `model_ms`, token counts and the cost reported by the API (`usage.cost`). Totals are summed in each `result.md`.

| Run | Script | Game | Calls (step + join) | Tokens | Cost (API) | Wall clock | Avg call | Slowest call |
|---|---|---|---|---|---|---|---|---|
| `2026-12-17_135254` | `play` | Tablecloth table 1 | 4 | 4,602 | $0.002550 | 24 s | 3,120 ms | 3,747 ms |
| `2026-12-17_140113` | `swarm` | Tablecloth | 149 (148 + 1) | 208,569 | $0.147269 | 168 s | 2,555 ms | 6,146 ms |
| `2026-12-17_140415` | `swarm` | Tablecloth | 123 (122 + 1) | 159,614 | $0.096795 | 155 s | 2,439 ms | 11,075 ms |
| `2026-12-17_140703` | `swarm` | Topheavy | 177 (176 + 1) | 233,864 | $0.132625 | 255 s | 2,624 ms | 9,251 ms |
| `2026-12-17_141124` | `swarm` | Tablecloth | 179 (178 + 1) | 227,574 | $0.122532 | 278 s | 4,123 ms | 27,620 ms |
| `2026-12-17_141631` | `swarm` | Topheavy | 191 (190 + 1) | 282,434 | $0.180524 | 287 s | 3,138 ms | 8,512 ms |
| `2026-12-17_142119` | `swarm` | 2048 | 168 (167 + 1) | 276,545 | $0.208077 | 156 s | 2,082 ms | 7,064 ms |
| **Total** | | | **991** | **1,393,202** | **$0.890372** | | | |

A five-player swarm run costs about **$0.10–$0.21** and takes **2.5–4.8 minutes** of wall clock. The join call itself is cheap: 425–4,562 tokens and $0.000250–$0.005060 across the six runs.

The build sessions themselves (`pi -p ...`) also went through Nexus, but their token usage was not written into the repo; the numbers above cover the playtest scripts' calls only.

## Speed per step

Across all 985 step calls in the seven runs:

| Statistic | Model time per step |
|---|---|
| Average | 2,873 ms |
| Median | 2,438 ms |
| 95th percentile | 5,669 ms |
| Slowest single call | **27,620 ms** (`first-timer` step 29, run `2026-12-17_141124`) |

Per-run averages above are from `result.md` (they include the join call where present). The scripts run up to `--players` calls in flight at once, so 5 players × 40 steps finishes in 155–287 s rather than the sum of call times. The slow 27.6 s call and the 14 retries in `2026-12-17_141124` pushed that run's average to 4,123 ms; the fastest run (`2026-12-17_142119`, 2048) averaged 2,082 ms.

Failures handled by the scripts:

- **Unparseable output** (model hit the `max_tokens` cap or returned empty content): 1 on Day 1 (512 cap), 19 in `140113` (512 cap), then 3, 0, 2, 6, 6 after the cap was raised to 3000. Treated as a short wait and the player continues; raw snippet logged.
- **Transient `fetch failed`**: retried up to 3 times (0 / 1.5 / 4 s). Counts per run: 0, 1, 0, 1, 14 (+2 on join), 6, 12. In `2026-12-17_141631` and `2026-12-17_141124` every retry recovered. In `2026-12-17_142119` a network outage at the end caused 3 players to exhaust all 3 attempts (`first-timer` step 28, `impatient` step 37, `breaker` step 25) and stop with `model error: TypeError: fetch failed`; the other 2 players finished and the join call succeeded.

## Prompts given to Pi

### Day 1 — `_/task-day1.md`

```text
You build Playtest Swarm in this folder (git repo, private, remote origin). Read HANDOFF.md first.

Day 1 task, budget 45 minutes: prove ONE AI player can play ONE level of a web game to the end.

1. Node 22 + pnpm (never npm) + Playwright (Chromium). One script: `pnpm play <url>`.
2. Loop: take a screenshot (1280x800), send it with a short goal to the vision model, get back ONE action as JSON (click x,y / drag x1,y1 to x2,y2 with duration / key / wait / done), do it, write one line to a log (step, action, model time in ms, tokens if given). Stop at "done", at 40 steps, or after 5 minutes.
3. Model: Fireworks Nexus Auto through the OpenAI-compatible API at https://api.fireworks.ai/inference/v1, model "auto" (check the Nexus docs for the exact model id for the API). The API key: read it at run time with `security find-generic-password -s fireworks-api-key -w` inside the script (child process). Never print it, never write it to a file or the repo.
4. Test game (our own, public): https://tablecloth.mulualem.com - table 1: grab the tablecloth and pull it away so the dishes stay on the table. It needs WebGPU: start Chromium with `--enable-unsafe-webgpu --enable-features=Vulkan,WebGPU --mute-audio` and a visible or new-headless window; if WebGPU fails, say so and use any other page of mulualem.com that has a game. Never use any other site.
5. Save the run in `_/runs/<time>/`: every screenshot, the log, a short `result.md` (did it finish, steps, average and slowest model time, any cost shown).
6. Write README.md (what it is, how to run) and update HANDOFF.md. Commit and push to origin. Never commit `_/` or secrets.

Rules: every browser starts with --mute-audio; close the browser in a finally block; no sound. Do not install anything outside this folder (pnpm add is fine). Stop every process you started before you end. At the end print a 5-line summary.
```

### Day 2 — `_/task-day2.md`

```text
Read HANDOFF.md and README.md. Day 1 works (`pnpm play <url>`). Day 2, budget 60 minutes:

1. `pnpm swarm <url> --players 5` runs N players at the same time (one Chromium, one context per player, 1280x800; phone player 390x844 with touch). Each player has a character with its own goal and style, sent to the model each step:
   - first-timer (reads nothing, clicks what looks clickable), impatient (gives up after 3 failed tries, fast actions), phone (touch drags only), keyboard-only, breaker (tries odd input: double clicks, drags off-screen, pause and resume, resize).
2. Each step the model also returns an optional `problem` object: {kind: stuck|broken|confusing|slow, what, where}. Save the screenshot of that step and the 3 s before it as a short clip (record video per context with Playwright, then cut with ffmpeg if available).
3. At the end, join problems: the model gets all problem notes (text only) and groups the same problem from many players; output `_/runs/<time>/problems.json` with: title, kind, how many players hit it, steps to repeat, clip paths.
4. Speed: send model calls in parallel; log model time per call and total cost; stop each player at 40 steps or 4 minutes.
5. Test on https://tablecloth.mulualem.com only: goal "play the first 3 tables". Write `_/runs/<time>/result.md` (per player: finished?, steps, problems; joined problems; cost; slowest model call).
6. Update README.md and HANDOFF.md, commit, push to origin. Never commit `_/` or secrets.

Rules as on day 1: --mute-audio on every browser, close browsers in finally, no sound, key only read at run time, never printed. Use pnpm. Stop all processes you started. End with a 5-line summary.

7. `pnpm swarm <url> --players N --goal "<text>"`: the goal is an option; without it the default goal is "play this game like a new player and try to reach its first win or level end". Also run it once on https://topheavy.mulualem.com (our own sled game) with the default goal, to prove it works on a second game.
```

### Day 3 — `_/task-docs.md`

```text
Read HANDOFF.md, README.md and every `_/runs/*/result.md` and `problems.json`. Budget 45 minutes. Goal: a judge who opens the repo understands it in 30 seconds and is impressed in 2 minutes. Judging: originality, ambition, works end to end, use of Fireworks Nexus.

1. README.md, top to bottom:
   - One-line pitch: "Paste a web game link. 20 AI players play it at once and tell you where real players will get stuck."
   - Hero image: a grid of the players' screens from the latest swarm run (make `docs/media/wall.png` from the run screenshots with sharp or ffmpeg; and `docs/media/wall.gif`, under 8 MB, 10 s, if ffmpeg is there).
   - The problem (solo game makers have no testers on launch day) in 3 lines.
   - How it works: a mermaid diagram (link -> characters -> see/think/act loop on Nexus Auto -> problem notes -> joined report).
   - Quick start: `pnpm i`, `pnpm swarm <url> --players 5`.
   - Results table: game, players, finished, problems found, top problem, cost, time. Real numbers from `_/runs` only. Link each to `docs/runs/<game>.md` with 2 screenshots and the joined problems.
   - "Built with Fireworks Nexus": all code written by Pi through Nexus Auto (open models only); models Nexus picked (from the logs), tokens and $ per run.
   - AI disclosure and what was built before the event (nothing; repo started 17 Dec).
   - Limits, honest.
2. `docs/BUILD-LOG.md`: a dated diary, one section per day (what we tried, what failed, numbers, one picture each). Day 1: one player won Tablecloth table 1 in 4 steps, 24 s, $0.0026. Include the network outage and the retry if it shows in the logs.
3. `docs/NEXUS.md`: how Nexus was used: Pi harness, `auto` model, the prompts given to Pi (copy `_/task-*.md` texts, no secrets), model ids seen, cost per run, speed per step.
4. Copy only the chosen screenshots into `docs/media/` (small PNG/JPG, under 20 MB total). Never copy a key, a token, the owner's email or anything from `~/.config`.
Commit and push to origin. End with a 5-line summary.
```

The `_/` directory is gitignored, so these prompts are copied here so the repo carries its own record.
