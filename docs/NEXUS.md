# How Fireworks Nexus was used

Everything in this repo — the playtest scripts, the docs, the fixes — was built by **Pi** driven through **Fireworks Nexus** with the model set to **`auto`**. The Pi harness was invoked headlessly with the task prompts in `_/task-*.md` (reproduced below, word for word, no secrets). All application code is in `play.mjs` (Day 1, one player), `swarm.mjs` (Day 2–6, swarm + verification + serialized CDP screenshots + rounds of 10 + general oracles, in-play fit probe and probe re-runs), `live.mjs` (Day 3–4, live wall) and `report.mjs` (Day 3, report page).

## The harness

```bash
# Day 1
pi -p "$(cat _/task-day1.md)"

# Day 2
pi -p "$(cat _/task-day2.md)"

# Docs pass
pi -p "$(cat _/task-docs.md)"

# Day 3 (verification, report, live wall, scale)
pi -p "$(cat _/task-day3.md)"

# Day 4 (time-machine bench, screenshot fix, rounds of 10, --wide)
pi -p "$(cat _/task-day4.md)"

# Day 5 (general oracles, checker probe re-runs, bench re-run)
pi -p "$(cat _/task-day5.md)"

# Day 6 (in-play fit probe, judges page, demo script, submission numbers)
pi -p "$(cat _/task-day6.md)"
```

After Day 2, `_/chain.sh` ran the swarm twice more (Topheavy and 2048) and then the docs task, all on 17 Dec 2026. Day 3 was run the same way from `_/task-day3.md`; Day 4 from `_/task-day4.md`; Day 5 from `_/task-day5.md` (paused once for a Mac shutdown and resumed with `_/resume.sh`).

The playtest scripts themselves also call Fireworks Nexus directly. Every model call goes to the OpenAI-compatible endpoint:

- Base URL: `https://api.fireworks.ai/inference/v1` (override: `FIREWORKS_BASE_URL`)
- Request model: **`auto`** (override: `FIREWORKS_MODEL`)
- Endpoint: `POST /chat/completions`, one screenshot (image) + system/user text per step; the join call is text-only; the Day 3 verification checkers are the same screenshot loop with a verify prompt
- `max_tokens`: 512 on Day 1 and the first swarm run, raised to **3000** for later runs
- Timeout: 120 s per call on Days 1–2, **60 s** on Day 3; retries: network errors up to 3 attempts (0 / 1.2 / 3 s backoff); empty or invalid JSON output retried up to 2 times with a short reminder of the JSON format, then treated as a wait (a player is never ended on one bad answer)
- API key: read at run time from the macOS Keychain in a child process (`security find-generic-password`); never printed, logged, or written to a file, and not in this repo

## Model ids seen

| Where | Requested | Returned by the API |
|---|---|---|
| Day 1 single-player (`play.mjs`) | `auto` | `deepseek-v4p1-flash-1214-ultrafast` |
| All Day 1–2 swarm runs, step calls and join calls (`swarm.mjs`) | `auto` | `deepseek-v4p1-flash-1214-ultrafast` |
| Day 3 runs: step, join and verification checker calls (`swarm.mjs`) | `auto` | `deepseek-v4p1-flash-1214-ultrafast` |
| Day 4 bench + control runs (`swarm.mjs`) | `auto` | `deepseek-v4p1-flash-1214-ultrafast` for 2,549 of 2,551 calls; **`glm-5p3-flash` for 2 step calls** (both in control run `2026-12-17_154035`) |
| Day 5 bench + control runs + oracles (`swarm.mjs`) | `auto` | 2,383 logged step/oracle calls returned `deepseek-v4p1-flash-1214-ultrafast`; **7 returned `glm-5p3-flash`** (5 in `2026-12-17_164124`, 2 in the superseded `2026-12-17_165147`) |

On Days 1–3 that was the only model id present in any `_/runs/*/log.txt`, `join.log` or checker log: **1,534 calls** across the documented runs (991 on Day 1–2 + 543 on Day 3), and **1,721 calls** counting the short Day 3 smoke runs too, all returned `deepseek-v4p1-flash-1214-ultrafast` from Nexus `auto`. On Day 4 Nexus `auto` returned `glm-5p3-flash` for 2 of the 2,551 calls (both step calls in the control run: `keyboard-only` step 6 and `first-timer-2` step 31); every other Day 4 call returned `deepseek-v4p1-flash-1214-ultrafast`. On Day 5, 2,383 logged step/oracle calls returned `deepseek-v4p1-flash-1214-ultrafast` and 7 returned `glm-5p3-flash` (5 step calls in the move-cue run `2026-12-17_164124`, 2 step calls in the superseded fair-brake run `2026-12-17_165147`). On Day 6, every logged step/oracle call in both runs (`2026-12-18_012104`, `_012626`) returned `deepseek-v4p1-flash-1214-ultrafast`. Counting all smoke, superseded and interrupted runs too: **7,577 calls** across all runs that wrote a `result.md`.

## Cost and tokens per run

Every call logs its own `model_ms`, token counts and the cost reported by the API (`usage.cost`). Totals are summed in each `result.md`.

| Run | Script | Game | Calls | Tokens | Cost (API) | Wall clock | Avg call | Slowest call |
|---|---|---|---|---|---|---|---|---|
| `2026-12-17_135254` | `play` | Tablecloth table 1 | 4 | 4,602 | $0.002550 | 24 s | 3,120 ms | 3,747 ms |
| `2026-12-17_140113` | `swarm` | Tablecloth | 149 (148 + 1) | 208,569 | $0.147269 | 168 s | 2,555 ms | 6,146 ms |
| `2026-12-17_140415` | `swarm` | Tablecloth | 123 (122 + 1) | 159,614 | $0.096795 | 155 s | 2,439 ms | 11,075 ms |
| `2026-12-17_140703` | `swarm` | Topheavy | 177 (176 + 1) | 233,864 | $0.132625 | 255 s | 2,624 ms | 9,251 ms |
| `2026-12-17_141124` | `swarm` | Tablecloth | 179 (178 + 1) | 227,574 | $0.122532 | 278 s | 4,123 ms | 27,620 ms |
| `2026-12-17_141631` | `swarm` | Topheavy | 191 (190 + 1) | 282,434 | $0.180524 | 287 s | 3,138 ms | 8,512 ms |
| `2026-12-17_142119` | `swarm` | 2048 | 168 (167 + 1) | 276,545 | $0.208077 | 156 s | 2,082 ms | 7,064 ms |
| `2026-12-17_144036` | `swarm` | Topheavy, 10 players, `--live` | 232 | 356,627 | $0.204487 | 280 s | 5,413 ms | 17,936 ms |
| `2026-12-17_144540` | `swarm` | Topheavy, 20 players, `--live` | 95 | 137,629 | $0.069089 | 470 s | 7,701 ms | 15,172 ms |
| `2026-12-17_145358` | `swarm` | Tablecloth, 10 players, `--live` | 216 | 285,507 | $0.118438 | 459 s | 5,675 ms | 27,661 ms |
| `2026-12-17_151138` | `swarm` | Topheavy `d5c6dcd^` bench, 10 players | 331 | 459,439 | $0.220229 | 312 s | 2,539 ms | 49,279 ms |
| `2026-12-17_151652` | `swarm` | Topheavy `9c56127^` bench, 10 players | 284 | 386,866 | $0.185201 | 360 s | 4,862 ms | 36,514 ms |
| `2026-12-17_152254` | `swarm` | Topheavy `4bfe9a8^` bench, 9 + 1 wide | 344 | 487,628 | $0.231610 | 234 s | 1,979 ms | 7,876 ms |
| `2026-12-17_152650` | `swarm` | Topheavy `0dc824b^` bench, 10 players | 340 | 473,341 | $0.230115 | 235 s | 2,468 ms | 11,482 ms |
| `2026-12-17_153046` | `swarm` | Topheavy `9291fee^` bench, 10 players | 200 | 266,512 | $0.125805 | 409 s | 7,093 ms | 18,534 ms |
| `2026-12-17_154035` | `swarm` | Topheavy control (live), 10 players, `--live` | 357 | 522,608 | $0.265185 | 246 s | 2,841 ms | 6,601 ms |
| `2026-12-17_154617` | `swarm` | Topheavy control (live), 20 players, `--live`, 2 rounds of 10 | 695 | 1,064,013 | $0.587740 | 605 s | 3,508 ms | 10,173 ms |
| `2026-12-17_162857` | `swarm` | Topheavy `d5c6dcd^` bench (Day 5), 10 players | 355 | 847,546 | $0.352887 | 297 s | 2,234 ms | 7,041 ms |
| `2026-12-17_163356` | `swarm` | Topheavy `9c56127^` bench (Day 5), 10 players | 317 | 769,981 | $0.319059 | 446 s | 3,467 ms | 14,840 ms |
| `2026-12-17_164124` | `swarm` | Topheavy `4bfe9a8^` bench (Day 5), 9 + 1 wide | 250 | 648,580 | $0.255151 | 620 s | 3,554 ms | 21,857 ms |
| `2026-12-17_222643` | `swarm` | Topheavy `0dc824b^` bench (Day 5), 10 players | 299 | 723,818 | $0.307233 | 723 s | 2,696 ms | 8,835 ms |
| `2026-12-17_223904` | `swarm` | Topheavy `9291fee^` bench (Day 5), 10 players | 242 | 551,794 | $0.231031 | 497 s | 5,209 ms | 22,006 ms |
| `2026-12-17_224731` | `swarm` | Topheavy control (live), 10 players, `--live` (Day 5) | 214 | 499,088 | $0.197165 | 737 s | 4,660 ms | 17,987 ms |
| `2026-12-18_012104` | `swarm` | Topheavy `4bfe9a8^` bench (Day 6), 9 + 1 wide | 356 | 896,614 | $0.370828 | 312 s | 1,749 ms | 4,532 ms |
| `2026-12-18_012626` | `swarm` | Topheavy control (live), 10 players, `--live` (Day 6) | 368 | 918,284 | $0.367851 | 432 s | 2,958 ms | 13,573 ms |
| **Documented total** | | | **6,486** | **11,689,077** | **$5.529476** | | | |
| Day 3 smoke runs (6 short runs) | `swarm` | Topheavy / Tablecloth, 2–5 players | 187 | 285,803 | $0.120100 | | | |
| Day 4 smoke run (1 player, 2 steps) | `swarm` | Topheavy `d5c6dcd^` bench | 2 | 2,429 | $0.001115 | 17 s | 2,346 ms | 3,225 ms |
| Day 5 smoke + superseded + interrupted runs (8 runs) | `swarm` | 1-player oracle smokes, superseded `play-click`, interrupted `fair-brake` | 783 | 1,865,681 | $0.791384 | | | |
| Day 6 smoke runs (3 runs) | `swarm` | move-cue 1 + 1 wide, two toy local pages (in-play fit probe) | 119 | 249,506 | $0.102384 | | | |
| **All runs total** | | | **7,577** | **14,092,496** | **$6.544460** | | | |

A five-player swarm run costs about **$0.10–$0.21** and takes **2.5–4.8 minutes** of wall clock. A ten-player run costs about **$0.12–$0.37** (Day 6: $0.370828 in 312 s and $0.367851 in 432 s); the 20-player scale run cost **$0.07** because network retries and the 4-minute limit kept the step count low (95 steps). Across all 25 documented runs: 6,486 calls in 8,997 s = **0.72 calls per second**; average cost per player **$0.0239**. Verification checkers add about **$0.01–$0.04** per run (19 checker calls in the Tablecloth run). The join call itself is cheap: 425–4,562 tokens and $0.000250–$0.005060 across the six Day 2 runs.

The build sessions themselves (`pi -p ...`) also went through Nexus, but their token usage was not written into the repo; the numbers above cover the playtest scripts' calls only.

## Speed per step

Across all 985 step calls in the seven runs:

| Statistic | Model time per step |
|---|---|
| Average | 2,873 ms |
| Median | 2,438 ms |
| 95th percentile | 5,669 ms |
| Slowest single call | **27,620 ms** (`first-timer` step 29, run `2026-12-17_141124`) |

Per-run averages above are from `result.md` (they include the join and checker calls where present). The scripts run up to `--players` calls in flight at once, so 5 players × 40 steps finishes in 155–287 s rather than the sum of call times. The slow 27.6 s call and the 14 retries in `2026-12-17_141124` pushed that run's average to 4,123 ms; the fastest run (`2026-12-17_142119`, 2048) averaged 2,082 ms.

Day 3 speed and retries (all logged in `result.md` and `problems.json`):

| Run | Players | Avg call | Slowest call | Retry rate | Parse retries / unrecovered | Network retries / unrecovered | Peak memory |
|---|---|---|---|---|---|---|---|
| `2026-12-17_144036` | 10 | 5,413 ms | 17,936 ms | 19.9% (47/236) | 4 / 0 | 43 / 4 | 4,369 MB |
| `2026-12-17_144540` | 20 | 7,701 ms | 15,172 ms | 49.5% (47/95) | 5 / 0 | 42 / 0 | 5,883 MB |
| `2026-12-17_145358` | 10 | 5,675 ms | 27,661 ms | 21.3% (49/230) | 1 / 1 | 48 / 13 | 3,743 MB |
| `2026-12-17_151138` (bench `d5c6dcd^`) | 10 | 2,539 ms | 49,279 ms | 15.5% (52/335) | 0 / 1 | 52 / 3 | 4,056 MB |
| `2026-12-17_151652` (bench `9c56127^`) | 10 | 4,862 ms | 36,514 ms | 14.8% (43/291) | 0 / 0 | 43 / 7 | 4,319 MB |
| `2026-12-17_152254` (bench `4bfe9a8^`) | 10 | 1,979 ms | 7,876 ms | 2.6% (9/344) | 3 / 0 | 6 / 0 | 4,010 MB |
| `2026-12-17_152650` (bench `0dc824b^`) | 10 | 2,468 ms | 11,482 ms | 3.5% (12/340) | 1 / 0 | 11 / 0 | 4,451 MB |
| `2026-12-17_153046` (bench `9291fee^`) | 10 | 7,093 ms | 18,534 ms | 13.2% (27/204) | 2 / 1 | 25 / 3 | 3,583 MB |
| `2026-12-17_154035` (control 10p `--live`) | 10 | 2,841 ms | 6,601 ms | 7.2% (26/360) | 8 / 1 | 18 / 2 | 4,275 MB |
| `2026-12-17_154617` (control 20p `--live`, 2 rounds of 10) | 20 | 3,508 ms | 10,173 ms | 8.3% (58/700) | 26 / 2 | 32 / 3 | 5,325 MB |
| `2026-12-17_162857` (Day 5 bench `play-click`) | 10 | 2,234 ms | 7,041 ms | 2.0% (7/355) | 3 / 0 | 4 / 0 | 4,355 MB |
| `2026-12-17_163356` (Day 5 bench `parcels-skins`) | 10 | 3,467 ms | 14,840 ms | 4.1% (13/317) | 1 / 0 | 12 / 0 | 4,679 MB |
| `2026-12-17_164124` (Day 5 bench `move-cue`) | 10 | 3,554 ms | 21,857 ms | 6.0% (15/250) | 3 / 0 | 12 / 0 | 3,729 MB |
| `2026-12-17_222643` (Day 5 bench `fair-brake`) | 10 | 2,696 ms | 8,835 ms | 2.0% (6/299) | 2 / 1 | 4 / 0 | 3,751 MB |
| `2026-12-17_223904` (Day 5 bench `play-steer`) | 10 | 5,209 ms | 22,006 ms | 0.8% (2/242) | 2 / 0 | 0 / 1 | 4,428 MB |
| `2026-12-17_224731` (Day 5 control 10p `--live`) | 10 | 4,660 ms | 17,987 ms | 1.8% (4/214) | 4 / 1 | 0 / 2 | 4,188 MB |
| `2026-12-18_012104` (Day 6 bench `move-cue`) | 10 | 1,749 ms | 4,532 ms | 0.6% (2/356) | 2 / 0 | 0 / 0 | 4,605 MB |
| `2026-12-18_012626` (Day 6 control 10p `--live`) | 10 | 2,958 ms | 13,573 ms | 0.3% (1/368) | 1 / 0 | 0 / 0 | 4,885 MB |

Failures handled by the scripts:

- **Unparseable output** (model hit the `max_tokens` cap or returned empty content): 1 on Day 1 (512 cap), 19 in `140113` (512 cap), then 3, 0, 2, 6, 6 after the cap was raised to 3000. From Day 3 the model call is retried up to 2 more times with a short reminder of the JSON format; a step still invalid after 3 tries is logged as `parse_failed_after=3 fallback=wait` and the player continues. Day 3 parse retries: 4, 5 and 1; 1 unrecovered (waited, player continued).
- **Transient `fetch failed`**: retried up to 3 times (0 / 1.5 / 4 s on Day 2, 0 / 1.2 / 3 s on Day 3). Counts per Day 1–2 run: 0, 1, 0, 1, 14 (+2 on join), 6, 12. In `2026-12-17_141631` and `2026-12-17_141124` every retry recovered. In `2026-12-17_142119` a network outage at the end caused 3 players to exhaust all 3 attempts (`first-timer` step 28, `impatient` step 37, `breaker` step 25) and stop with `model error: TypeError: fetch failed`; the other 2 players finished and the join call succeeded. On Day 3 a step that still fails after all network retries becomes a wait and the player continues; **no player stopped with `model error` in any Day 3 run** (4, 0 and 13 unrecovered network steps waited; players only stopped on time limit, step limit, gave up, done, or — in the 20-player run — 8 `page.screenshot` 30 s timeouts under CPU load).
- **Tester errors** (Day 3): keyboard-only players now focus/click the canvas once before step 1, and the prompt teaches that an arrow key moving nothing because pieces are at the edge ("nothing could move") is not "the game did not react". Fresh verification checkers re-test every joined problem and mark it `confirmed` / `not_reproduced` / `tester_error`; in the Tablecloth 10-player run both joined problems (6 players hit the loading screen, 2 the "Get ready" overlay) were `not_reproduced` by single fresh checkers, so they did not enter the top 5.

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

### Day 3 — `_/task-day3.md`

```text
Read HANDOFF.md, README.md, docs/BUILD-LOG.md and the last runs in `_/runs/`. Day 3, budget 90 minutes. Goal: the report is trusted, and the demo has a money shot.

Lessons from day 2 (fix these first):
- Several players stopped with "model error" (empty or invalid model output). Retry up to 2 times with a short reminder of the JSON format; never end a player on one bad answer; log the retry rate.
- Some "problems" were our own tester's fault, not the game's: keyboard input that never reached the page (no focus), or a key that moves nothing because the tiles were already at the edge. Before keyboard players act, click or focus the game canvas once. Teach the model the difference between "the game did not react" and "nothing could move".

1. **Verify every joined problem.** A fresh checker player follows its steps to repeat (up to 15 steps) and marks it: confirmed / not reproduced / tester error, with the checker's own clip. Only confirmed problems go into the top 5. Show the counts in the report ("9 found, 4 confirmed").
2. **Severity:** blocker (cannot go on), major (most players struggle), minor. Sort by severity, then players hit.
3. **Report page:** `_/runs/<time>/report.html`, one self-contained file (clips as relative paths, works when opened from disk): header with game, players, time, cost; the top 5 confirmed problems as cards (title, severity, players hit, clip in a video tag, steps to repeat, a one-line fix idea); a strip of the player wall; a footer "Played by AI players on Fireworks Nexus Auto (open models)". Clean, dark, readable design. `pnpm report` opens the newest one.
4. **Live wall:** `pnpm swarm ... --live` starts a local page (localhost only) that shows every player's screen live in a grid (a frame every 0.5 s), with each character's name, its last thought in one line, and a red flash on the tile when it notes a problem. This is the demo money shot: make it look great at 1920x1080.
5. **Scale:** try 10 players, then 20 (in rounds of 10 if this Mac cannot hold 20). Log memory and time.
6. Run it on https://topheavy.mulualem.com (our sled game, the main demo game) with 10 players and `--live`. Do not use play2048.co again (it shows ads).
7. Update docs/BUILD-LOG.md (Day 3 with numbers and one picture), README results table, docs/NEXUS.md, HANDOFF.md. Commit and push.

Rules as before: pnpm, --mute-audio, close all browsers in finally, no sound, the key read only at run time and never printed or written, never commit `_/`. Stop every process you started. End with a 5-line summary.
```

### Day 4 — `_/task-day4.md`

```text
Read HANDOFF.md, README.md, docs/BUILD-LOG.md, the newest runs in `_/runs/`. Day 4, budget 100 minutes. Goal: prove that Playtest Swarm finds REAL bugs: the "time machine" bench.

Idea: our own sled game Top Heavy had bugs that we found and fixed by hand. Rebuild the game from just BEFORE each fix, let the swarm play it, and count how many of those real bugs it finds. Honest numbers either way.

1. Fix first: in the 20-player live run many players show "stopped · 1" (they stopped after 1 step). Find why (screenshot timeouts? the round limit?) and fix it; run 20 players as two rounds of 10 if needed. The live wall should not show a dead tile.
2. Bench source (read only, never change that repo, never commit its code here): the Top Heavy repo is at /Users/xar/work-stuff/portal-studio/top-heavy. Export each old version with `git -C <repo> archive <sha> | tar -x -C _/bench/<name>` (no worktree, no checkout in that repo). Build and serve each one locally (read its package.json; pnpm; a static server on localhost only).
   Bugs (the version to test is the PARENT of each fix commit: `<sha>^`):
   - d5c6dcd^ : a plain click or tap on Play sometimes did not start the run (the button "breathed" and moved out from under the finger).
   - 9c56127^ : after Retry or Next, the parcels lost their skins and became plain boxes from the 2nd ride on.
   - 4bfe9a8^ : the Move cue sat under the screen edge at very wide screens (32:9). Test one player at 3440x1080.
   - 0dc824b^ : an unfair brake tipped a tall stack forward (brake losses).
   - 9291fee^ : the Play click steered the sled (a click on Play also counted as a steer).
   If a version does not build in 10 minutes, skip it and say why.
3. For each version: `pnpm swarm http://localhost:<port> --players 10` with a neutral goal (never tell the players what the bug is). Then the checker verifies. Record: found and confirmed? which player? how many steps? clip.
4. Also run the CURRENT live game (https://topheavy.mulualem.com) the same way as the control: the fixed bugs should be gone.
5. Write `docs/BENCH.md`: a table (bug, fixed in commit, found by the swarm?, confirmed?, by which character, steps, cost, clip link) and a one-line total ("found X of N real bugs that we had fixed by hand"). Put the best confirmed clip as a GIF in `docs/media/` and at the top of README under the pitch. Update BUILD-LOG (Day 4), NEXUS.md, HANDOFF.md. Commit and push.

Rules: pnpm only; --mute-audio; close every browser and every local server in finally; no sound; the key only at run time, never printed or written; never commit `_/`; never modify the Top Heavy repo. Stop every process you started. End with a 5-line summary.
```

### Docs pass — `_/task-docs.md`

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


### Day 5 — `_/task-day5.md`

```text
Read HANDOFF.md, docs/BENCH.md, docs/BUILD-LOG.md. Day 5, budget 120 minutes.

The bench found 0 of 5 real bugs. Why: our players only report when they feel stuck. Real bugs are often subtle: a click that sometimes does nothing, a look that changes after Retry, UI under the screen edge, an input that does two things. A good human tester does more than play: they EXPECT something, and notice when it does not happen. Add general "oracles" (never tuned to the five bench bugs; each must make sense for any web game):

1. **Expect, then check.** Before each action the model writes one short expectation ("the run starts", "the sled turns left", "nothing should move"). After the action it compares the new screenshot with the expectation and the previous screenshot, and marks met / not met / surprise. Not met or surprise twice in a row on the same thing = a note.
2. **Dead input probe.** After a click or tap on something that looks like a button, if the screen changes less than a small pixel threshold within 1.5 s, note "input had no effect" with the click point. Count per player how often the same control needs 2+ presses.
3. **Double effect probe.** When one input causes two different effects (a menu click that also moves the game), note it.
4. **Edge and fit probe.** Once per game, load the page at 6 screen shapes (390x844, 768x1024, 1280x800, 1920x1080, 2560x1080, 3440x1080). At each: list DOM elements with text or buttons that are cut off or outside the viewport, and ask the model if any on-screen text, cue or button is cut off at the edges of the screenshot. Note each with the screen shape.
5. **Same twice probe.** When a player plays a level a second time (Retry or Next), compare the look of the same moment in ride 1 and ride 2 (screenshot pairs, model judges "same game objects look the same?"). A visible change that is not progress (colours, textures, missing parts) = a note.
6. **Console and errors.** Collect page errors, console errors and failed requests per player; each distinct one is a note with the step.
7. Checker: verifies oracle notes too (for probes, re-run the probe).
8. Re-run the bench exactly as on day 4 (same 5 builds, 10 players, neutral goal, plus the live control). Report honestly in docs/BENCH.md: day 4 vs day 5 columns, found and confirmed per bug, false notes on the control. Do not overfit: no rule that names a bench bug.
9. Update README (lead with the best honest number), BUILD-LOG (Day 5), NEXUS.md, HANDOFF.md. Commit and push.

Rules as before: pnpm, --mute-audio, close all browsers and servers in finally, no sound, the key only at run time, never printed or written, never commit `_/`, never modify the Top Heavy repo. Stop every process you started. End with a 5-line summary.
```

### Day 6 — `_/task-day6.md`

```text
Read HANDOFF.md, docs/BENCH.md, docs/BUILD-LOG.md. Day 6, budget 120 minutes. Goal: make the entry impress judges with honest results and a clear story. Hackathon: Fireworks Ultra-fast Buildathon, Indie track, form closes 21 Dec 10:59 EAT.

1. **In-play fit probe (general, not tuned to a bench bug).** The day 5 edge probe ran only at page load. Add: for each player whose viewport is one of the wide or narrow shapes, at its 3rd, 10th and 20th step take a DOM scan of visible text and controls cut off or outside the viewport, and ask the model if any cue, text or button is cut off at the screenshot edges. A cut-off item seen twice = a note. Checker re-runs it. Re-run only the move-cue build (4bfe9a8^, 9 + 1 wide) and the live control; update BENCH.md with a Day 6 column for those two rows only, honest whatever the result.
2. **Judge page.** One static page docs/index.html (no build step, works from GitHub Pages or opened as a file): what Playtest Swarm is in one line, the hero wall image, the bench table (day 4, 5, 6), cost per run and per player, speed (calls per second, wall time), a "how it works" diagram in plain SVG, links to BENCH.md, BUILD-LOG.md, NEXUS.md and one run report. Clean, readable, no external fonts or scripts.
3. **Demo video script** in docs/DEMO-SCRIPT.md for a 2-minute screen recording that the owner narrates with his own voice: shot list with times (live wall of 10 to 20 players, the report, the bench before/after, the parcel bug found), and the spoken lines in short plain sentences. Include one line that starts "My favorite feature about Fireworks Nexus is..." based on what we really used (see NEXUS.md).
4. **Numbers for the form** in docs/SUBMISSION.md: one-paragraph description, what is new, how Nexus and the Fireworks models were used (model names from the logs), total cost and calls, team (solo), links placeholders for repo and video.
5. Update README (top: the best honest number and a link to docs/index.html), BUILD-LOG (Day 6), HANDOFF.md. Commit and push.

Rules as before: pnpm, --mute-audio, one browser at a time, never detached (no nohup, no &), close all browsers and servers in finally, no sound, the key only at run time, never printed or written, never commit `_/`, never modify the Top Heavy repo. Stop every process you started. End with a 5-line summary.
```

The `_/` directory is gitignored, so these prompts are copied here so the repo carries its own record.
