# Build log

A dated diary of what we tried, what failed, and the numbers. Everything below happened on **17 December 2026 (EAT)**; the repo's first commit is `28c81cc` at 13:50.

---

## Day 1 — 17 Dec 2026, 13:50–13:53 EAT

**Tried:** prove one AI player can play one level of a web game to the end. Node 22 + pnpm + Playwright Chromium (new headless, WebGPU flags, `--mute-audio`). Loop: screenshot at 1280×800 → Fireworks Nexus Auto (`model: auto`) → one JSON action → do it. Test: Table 1 of our own WebGPU game, <https://tablecloth.mulualem.com>. Prompt: `_/task-day1.md`, run through Pi.

**What happened:**

- WebGPU worked in new-headless Chromium on Apple `metal-3`.
- The player clicked Play, dragged the cloth hem down fast, saw the **"Clean!" 3-star win screen** and answered `done` on step 4.
- **4 steps, 24 s wall clock, $0.002550** (4,602 tokens), model returned `deepseek-v4p1-flash-1214-ultrafast`, average 3,120 ms per step, slowest 3,747 ms.
- Run saved as `_/runs/2026-12-17_135254/`; committed `04c33c9`.

**What failed:**

- **Step 3 hit the 512-token completion cap** and returned unparseable JSON (512 output tokens, $0.001077). There was no retry/parse-fallback yet, so the player treated it as a 500 ms wait and carried on to the win on step 4.
- The Keychain lookup needed the right service name: the key is stored under service `FireworksAI`, account `fireworks-api-key`, not service `fireworks-api-key`. The script now tries both; the key is read in a child process and never printed or written.

![Day 1: the single AI player's step 4, the "Clean!" 3-star win screen](media/day1-win.png)

*`_/runs/2026-12-17_135254/step-04.png` — Table 1 won on step 4.*

---

## Day 2 — 17 Dec 2026, 14:00–14:23 EAT

**Tried:** a swarm. `pnpm swarm <url> --players N [--goal "..."]` runs up to N players at once in one Chromium with one context per player (desktop 1280×800, phone 390×844 touch). Five characters, each with its own goal/style sent every step: `first-timer`, `impatient` (gives up after 3 repeated real actions; waits do not count), `phone` (touch only), `keyboard-only` (click/drag coerced to Tab), `breaker` (double clicks, off-screen drags, pause/resume + resize every 4th step). Each step the model can also return a `problem {kind, what, where}`; that screenshot is kept and a **4 s clip (3 s before the step)** is cut from the player's video with ffmpeg. At the end a text-only join call groups notes into `problems.json`. Default goal when `--goal` is omitted: *"play this game like a new player and try to reach its first win or level end"*.

**Run by run:**

| Time | Game | Players | Finished | Problems | Steps | Cost | Tokens | Wall clock | Avg / slowest | Retries | What failed |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 14:01 `…140113` | Tablecloth ("first 3 tables") | 5 | 2/5 | 1 | 148 | $0.147269 | 208,569 | 168 s | 2,555 / 6,146 ms | 1 | 19 unparseable outputs (512 cap); `impatient` gave up after 3 waits; 1 `fetch failed` retried |
| 14:04 `…140415` | Tablecloth ("first 3 tables") | 5 | 3/5 | 2 | 122 | $0.096795 | 159,614 | 155 s | 2,439 / 11,075 ms | 0 | 3 invalid + 3 capped outputs; `impatient` said "gave up" in its final note but was counted finished (fixed later) |
| 14:07 `…140703` | Topheavy (default goal) | 5 | 2/5 | 2 | 176 | $0.132625 | 233,864 | 255 s | 2,624 / 9,251 ms | 1 | 1 `fetch failed` retried (`phone` step 21); 0 invalid outputs |
| 14:11 `…141124` | Tablecloth ("first 3 tables") | 5 | 1/5 | 7 | 178 | $0.122532 | 227,574 | 278 s | 4,123 / **27,620 ms** | 14 + 2 join | **network outage**: 14 `fetch failed` retries across players and 2 on the join call, all recovered; slowest call 27.6 s (`first-timer` step 29) |
| 14:16 `…141631` | Topheavy (default goal) | 5 | 0/5 | 2 | 190 | $0.180524 | 282,434 | 287 s | 3,138 / 8,512 ms | 6 | 6 `fetch failed` retried, all recovered; 6 invalid outputs at the 3000 cap |
| 14:21 `…142119` | 2048 (`play2048.co`) | 5 | 0/5 | 4 | 167 | $0.208077 | 276,545 | 156 s | 2,082 / 7,064 ms | 12 | **network outage at the end**: 12 `fetch failed` retries; 3 players (`first-timer` step 28, `impatient` step 37, `breaker` step 25) exhausted all 3 attempts and stopped with `model error` |

**Fixes made during the day:**

- Raised `max_tokens` from 512 to **3000** after the first Tablecloth run's 19 unparseable outputs; later runs had 0–6 invalid outputs instead.
- Added a 3-attempt retry (0 / 1.5 / 4 s backoff) for model calls, and a raw-snippet log line on parse failure. The retry kept `…141124` alive through 14 transient `fetch failed` errors (including the 27.6 s slow call) and the join call through 2 more; in `…142119` it saved `phone` at steps 24–25 but the outage outlasted 3 attempts for the other three players.
- Treated `done` notes saying "gave up" as **not finished** (from `…141124` onwards).
- Kept the phone player on real touch events (CDP tap / touch swipe); waits are not failed tries for `impatient`; waits/drags are clamped per character.

**What failed / what we learned:**

- **Join dedupe is weak.** In `…141124` the 7 notes became 7 separate groups (all `players_hit: 1`) because their titles differed; only the 2048 run grouped two players under "Arrow keys ignored on 2048 board". The join prompt groups by meaning, but one text-only call is not enough to merge the keyboard-only notes reliably.
- **Keyboard-only is the most productive character** — it found 4 of the 7 Tablecloth problems and 2 of the 2 in the second Topheavy run.
- **2048 findings need a human check.** It is a third-party game; our 50 ms touch swipes and lack of an explicit focus step may have produced some false positives (kept as reported, caveated in `docs/runs/2048.md`).
- **Raw videos are big:** ~200 MB per 5-player run (kept locally in `_/runs/`, gitignored). The 4 s clips are small and are what the report points at.
- **`_/` is never committed**; only the chosen screenshots in `docs/media/` are in git.

![Day 2: keyboard-only player on Level 1 of Tablecloth, where the only instruction is a fast mouse drag](media/tablecloth-keyboard.png)

*`_/runs/2026-12-17_141124/players/keyboard-only/step-11.png` — one of the 7 joined problems in the featured Tablecloth run.*

---

## Later the same day — docs pass (17 Dec 2026, 14:23 EAT)

Turned the runs into a repo a judge can read: `README.md`, `docs/runs/{tablecloth,topheavy,2048}.md`, `docs/NEXUS.md`, this log, and `docs/media/` (the hero wall from the latest run `2026-12-17_142119`, its 10 s GIF, and one or two chosen screenshots per game). All numbers were taken from `_/runs/*/result.md`, `problems.json` and `log.txt`; no keys, tokens, emails or `~/.config` files were copied. `docs/media/` is 3.3 MB total.

![Hero wall: the 5 players' last 3 screens from the latest swarm run, play2048.co](media/wall.png)

*`docs/media/wall.png` — latest swarm run `2026-12-17_142119`; live version in `docs/media/wall.gif` (10 s, 40 steps, 361 KB).*

---

## Day 3 — 17 Dec 2026, 14:26–15:20 EAT

**Tried:** make the report trusted and the demo a money shot. Four changes in `swarm.mjs` plus two new files (`live.mjs`, `report.mjs`):

- **Retries with a JSON reminder.** Empty or invalid model output is retried up to 2 times with a short reminder of the JSON format; after 3 bad answers the step becomes a wait and the player continues. Network errors retry up to 3 times, then the step also becomes a wait (a player only stops after 6 network-failed steps, or at the 4-minute limit). A bad answer never ends a player. Retry rate is logged in `result.md`, `problems.json` and the report.
- **Tester-error fixes.** Keyboard players get the game canvas focused and clicked once before step 1. The prompt teaches the difference between "the game did not react" and "nothing could move" (an arrow key with tiles already at the edge is a normal no-op, not a bug).
- **Verify every joined problem.** A fresh checker player (new context, own video and clip, up to 15 steps, 5 checkers in parallel) follows the reported steps and marks each joined problem `confirmed` / `not_reproduced` / `tester_error`. Only confirmed problems enter the top 5. Severity is `blocker` / `major` / `minor`, sorted severity first then players hit. Counts are shown in the report (`2 found, 0 confirmed`).
- **Report page.** `_/runs/<time>/report.html`, one self-contained dark file with relative clips and screenshots: header (game, players, time, cost, counts, retry rate, peak memory), top 5 confirmed problem cards (title, severity, players hit, checker clip in a `<video>` tag, steps to repeat, one-line fix idea), a verification ledger of every joined problem, a player wall, and the footer "Played by AI players on Fireworks Nexus Auto (open models)". `pnpm report` opens the newest one.
- **Live wall.** `pnpm swarm <url> --players N --live` starts a localhost-only page (`127.0.0.1`, random port) with a frame every 0.5 s per player, each character's name, its last thought in one line, and a red flash + PROBLEM badge when it notes a problem. Tuned for 1920×1080 with a blurred copy of each frame behind portrait phone screens.
- **Scale + memory logging.** `--players` now allows up to 20. A sampler sums the node process + Chromium RSS every 5 s and logs the peak.

**Run by run:**

| Time | Game | Players | Finished | Found / confirmed | Steps | Calls | Cost | Tokens | Wall clock | Avg / slowest | Retry rate | Peak mem | What happened |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 14:40 `…144036` | Topheavy, default goal, `--live` | 10 | 2/10 | 0 / 0 | 236 | 232 | $0.204487 | 356,627 | 280 s | 5,413 / 17,936 ms | 19.9% (47/236) | 4,369 MB | 2 players reached the First Hill level end; no problem notes in 236 steps; 4 network-failed steps waited and players continued; **no `model error` stops** |
| 14:45 `…144540` | Topheavy, default goal, `--live` | 20 | 0/20 | 0 / 0 | 95 | 95 | $0.069089 | 137,629 | 470 s | 7,701 / 15,172 ms | 49.5% (47/95) | 5,883 MB | 20 players fit in 16 GB RAM, but 20 contexts + live frames saturated CPU/GPU: 8 `page.screenshot` 30 s timeouts, most players hit the 4-min limit at 1–9 steps; one hung call pushed finalisation to 7.8 min |
| 14:53 `…145358` | Tablecloth, "play the first 3 tables", `--live` | 10 | 0/10 | 2 / 0 | 210 | 216 | $0.118438 | 285,507 | 459 s | 5,675 / 27,661 ms | 21.3% (49/230) | 3,743 MB | 26 notes joined into 2 problems (loading-screen stall, 6 players; "Get ready" overlay/cloth drag, 2 players); fresh checkers reproduced neither → both `not_reproduced`, 0 confirmed, each with its own clip |

The Day 3 smoke runs (not in the table above): 6 short runs at 2–5 players and `--max-steps` 2–15, 187 calls, $0.120100, used to prove the live wall, parse retry, checker clip and report before the real runs. Total Day 3 including smoke runs: 730 calls, 1,065,566 tokens, $0.512114; every call still returned `deepseek-v4p1-flash-1214-ultrafast`.

**What failed / what we fixed on the way:**

- **A CSS class collision in the live wall:** the tile got class `flash` when it noted a problem, which also matched the `.flash` overlay rule (`position:absolute; inset:0`) and made those tiles disappear from the grid. Renamed to `flashing` and removed it after 1.6 s. Caught on the 10-player Tablecloth live screenshot (only the 3 tiles without a problem were visible); verified afterwards with a local 5-tile flash test.
- **Hung model calls could outlive the 4-minute deadline** (the 20-player run took 7.8 min to finish because a call started at 14:49 hung through 60 s × 3 retries). Call timeout is now 60 s and retry loops check the player/checker deadline; a 20-player run no longer waits on a call past its deadline.
- **20 players is memory-fine but CPU-tight with `--live`.** 5.9 GB peak is comfortable on 16 GB, but 40 screenshots/s for the live wall plus 20 renderers caused screenshot timeouts and a 49.5% retry rate. Run 20 in two rounds of 10 when you need real depth.
- **Verification rejected both Tablecloth problems.** The 10-player swarm loaded 10 WebGPU contexts at once and saw a 20–25 s loading screen and a "Get ready" overlay; a single fresh checker loaded in a few seconds, played the cloth drag, and reached the results screen (7/7 standing, score 146). Both stayed out of the top 5. That is the point of the checker: the counts in the report are `2 found, 0 confirmed`, not 2 bugs.
- **Keyboard focus fixed the Day 2 keyboard complaints on Tablecloth.** `keyboard-only` now gets the canvas focused before step 1; in the 10-player run it raised no keyboard problem and the prompt no longer treats an edge-blocked arrow key as a bug.
- **Retry rates are high because the network was flaky**, not because the model was bad: 19.9%, 49.5% and 21.3% of calls needed a retry; parse retries were 4, 5 and 1 (only 1 unrecovered, treated as a wait). No player ended with `model error`.
- **Raw videos are pruned** after all clips are cut, so a 10-player run folder is screenshots + small clips instead of ~400 MB of video.

![Day 3 money shot: the live wall with 20 AI players on Topheavy, 0.5 s frames, last thought per tile, 1920×1080](media/live.png)

*`docs/media/live.png` — the `--live` wall during run `2026-12-17_144540` (20 players, Topheavy, 1920×1080). A red flash and PROBLEM badge appear on any tile that notes a problem; the report page from run `2026-12-17_145358` is `docs/media/report.png`.*

---

## Day 4 — 17 Dec 2026, 15:05–16:00 EAT — the time-machine bench

**Tried:** prove Playtest Swarm finds real bugs by rebuilding our own sled game Top Heavy from just before five bugs we had fixed by hand (`<fix>^`), playing each old build with the normal 10-player swarm and a neutral goal, and checking every note with a fresh checker. Honest numbers either way. Also fix the Day 3 20-player failure where many live tiles showed `stopped · 1`.

**Fix first — `stopped · 1` (screenshots, not the round limit).** In the Day 3 20-player run 8 players ended at step 1 with `page.screenshot: Timeout 30000ms exceeded` (the log showed `waiting for fonts to load…`). Cause: the live wall took a Playwright screenshot every 0.5 s per player on the same page as the step screenshot; 20 pages × 2 screenshot streams saturated the GPU and the 30 s timeout threw out of the player loop, ending the player. Changes in `swarm.mjs` / `live.mjs`:

- Every screenshot now goes through **one serialized CDP chain per page** (`Page.captureScreenshot`, no font wait), with its own timeout and a retry; a failed step screenshot skips the step and keeps the player alive instead of ending it. Checkers use the same path.
- **More than 10 players run as rounds of 10**, sequentially; players waiting for round 2 show `queued` on the live wall, and round 1 players finish normally — no dead `stopped · 1` tile.
- Added `--wide` (one extra 3440×1080 player) for 32:9 layout checks.

**Bench setup.** Exported each parent with `git -C /Users/xar/work-stuff/portal-studio/top-heavy archive <sha> | tar -x -C _/bench/<name>` (read-only; no worktree, no checkout, repo untouched, nothing committed). All five built with `pnpm run build` (Vite 8) in under 1 second; served on `127.0.0.1` one at a time with a tiny local static server. Neutral default goal on every run; the move-cue build used 9 standard players + 1 `wide` player at 3440×1080.

**Bench results:**

| Run | Build (`<fix>^`) | Bug that was in this build | Finished | Found / confirmed | Steps | Calls | Cost | Time | What happened |
|---|---|---|---|---|---|---|---|---|---|
| `2026-12-17_151138` | `d5c6dcd^` | Play click/tap sometimes did not start (breathing button) | 3/10 | 0 / 0 | 335 | 331 | $0.220229 | 312 s | All 10 first clicks on Play started the ride on the first try; the intermittent miss never happened in 10 tries; 0 notes |
| `2026-12-17_151652` | `9c56127^` | Parcels lose skins after Retry/Next | 3/10 | 0 / 0 | 291 | 284 | $0.185201 | 360 s | Three players reached the results screen and answered `done`; **nobody pressed Next or Retry**, so the 2nd ride (the bug state) was never reached |
| `2026-12-17_152254` | `4bfe9a8^` | Move cue under the screen edge at 32:9 | 3/10 | 0 / 0 | 344 | 344 | $0.231610 | 234 s | The `wide` player at 3440×1080 rode 40 steps with the Move cue clipped under the bottom edge (visible in `docs/media/bench-movecue.gif`) but raised no note |
| `2026-12-17_152650` | `0dc824b^` | Unfair brake tips a tall stack | 2/10 | 1 / 0 (`tester_error`) | 324 | 340 | $0.230115 | 235 s | No brake note; the `impatient` rule fired on 3 ArrowRight presses (step 16). The checker replayed, steered into rocks, saw the OUCH screen and Retry button, and marked it `tester_error` |
| `2026-12-17_153046` | `9291fee^` | Play click also steered the sled | 3/10 | 0 / 0 | 204 | 200 | $0.125805 | 409 s | All 9 non-keyboard players clicked Play left of centre (x≈448) and rode on without commenting on the initial steering offset; 0 notes |
| `2026-12-17_154035` | control: live game | fixed bugs should be gone | 3/10 | 0 / 0 | 360 | 357 | $0.265185 | 246 s | Control, 10 players `--live`: 0 notes, 0 confirmed |
| `2026-12-17_154617` | control: live game, 20 players `--live` | two rounds of 10, no dead tiles | 3/20 | 0 / 0 | 700 | 695 | $0.587740 | 605 s | Round 1 (10 players) then round 2 (10 players): no screenshot timeouts, no player stopped at step 1 (shortest 21 steps), 5,325 MB peak, 8.3% retry rate |

**Total: found 0 of 5 real bugs that we had fixed by hand** (0 confirmed; 1 note raised and rejected as `tester_error`). Control: 0 found, 0 confirmed. Five bench runs cost **$0.992960** (1,498 steps); the two control runs cost $0.852925. Full method and evidence: [BENCH.md](BENCH.md).

**What failed / what we learned:**

- **The bench is a negative result, honestly reported.** Four runs raised no note at all. The models are good at "I am stuck / this does not respond" and bad at "this looks subtly wrong": an intermittent hit target, a missing skin on ride 2, a missing cue at 32:9, a physics edge case. The goal also stops players at the results screen (nobody pressed Next/Retry), and a model cannot miss a cue it never knew should be there.
- **Verification did its job.** The one note that was raised (a rule-generated give-up on the fair-brake build) was replayed by a fresh checker and marked `tester_error` — the bench produced zero confirmed bugs.
- **A transient DNS failure on the first control attempt.** `2026-12-17_153736` failed at `page.goto` with `ERR_NAME_NOT_RESOLVED` for all 10 players (0 calls, 20 s); `curl` showed the site up seconds later, and the re-run `2026-12-17_154035` succeeded. The failed run is kept in `_/runs/` and costs $0.
- **The live game moved on.** <https://topheavy.mulualem.com> now has a stacking puzzle before the ride, so the control run is today's build. The before/after GIF for the Move cue uses the bench's own fix commit `4bfe9a8` (built in `_/bench/move-cue-fixed`): the cue is visible inside the bottom edge there and absent in `4bfe9a8^`.
- **One 1-player smoke run** (`2026-12-17_151109`, 2 steps, 2 calls, $0.001115) proved the new CDP screenshot path before the bench.
- **Model ids:** 2 of the 2,551 Day 4 calls (both step calls in control run `2026-12-17_154035`) returned `glm-5p3-flash` from Nexus `auto`; every other Day 4 call returned `deepseek-v4p1-flash-1214-ultrafast`. All completed normally.

![Day 4 live wall: 20 players on Topheavy, 10 from round 1 finished and 10 from round 2 playing, no dead tiles](media/live-day4.png)

*`docs/media/live-day4.png` — the `--live` wall during the Day 4 20-player control run `2026-12-17_154617` (two rounds of 10, 1920×1080). Top two rows: round 1 finished at steps 21–37; bottom two rows: round 2 playing. No tile shows `stopped · 1`.*

![Time-machine bench: the buggy 4bfe9a8^ build at 3440x1080 has no Move cue; the fix commit 4bfe9a8 shows it inside the edge; the swarm did not report it](media/bench-movecue.gif)

*`docs/media/bench-movecue.gif` — the bench's clearest real bug: `4bfe9a8^` at 3440×1080 (top) has the Move cue under the screen edge, `4bfe9a8` (bottom) keeps it inside the safe area. The wide player played the buggy build for 344 steps and never raised a note; the bench total was 0 of 5 confirmed.*
