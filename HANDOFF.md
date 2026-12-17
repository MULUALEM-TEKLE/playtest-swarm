# Handoff
Updated: 2026-12-17 16:00 EAT, day 4 done

## Goal
Playtest Swarm (Fireworks Ultra-fast Buildathon, Indie track): paste a web game link; many AI players play it at once and report where people get stuck, what breaks and what they did not understand, with a clip per problem. All code is written through Fireworks Nexus (Pi + Nexus Auto, open models only).

## In flight
- Day 1 proven: `pnpm play <url>` (one player, 1280x800, WebGPU flags, `--mute-audio`).
- Day 2 proven: `pnpm swarm <url> [--players N] [--goal "..."]` — 5 characters, problem notes, per-step screenshots, 4 s clips, join call.
- Day 3 proven: retries with JSON reminder, keyboard focus + tester-error prompt fixes, fresh checker verification (`confirmed` / `not_reproduced` / `tester_error`), severity, `report.html` + `pnpm report`, `--live` localhost live wall, memory logging, 10/20 players.
- Day 4 proven:
  - **`stopped · 1` fixed.** Cause: the live wall took a Playwright screenshot every 0.5 s per player on the same page as the step screenshot; Playwright waits for fonts, so under 20 players they queued to the 30 s timeout and the thrown error ended the player at step 1. Now every screenshot (players and checkers) goes through **one serialized CDP chain per page** (`Page.captureScreenshot`, no font wait) with its own timeout and retry; a failed step screenshot skips the step and keeps the player alive. **More than 10 players run as sequential rounds of 10**; waiting tiles show `queued`. Live wall shows no dead `stopped · 1` tiles.
  - **`--wide`**: adds one extra 3440×1080 (32:9) player for layout checks (`--players 9 --wide` = 10 players).
  - **Time-machine bench** (`docs/BENCH.md`): five Top Heavy parents (`<fix>^`) exported read-only with `git archive`, all built in <1 s, served on localhost, 10 players each with the neutral default goal, checker verification as usual. **Found 0 of 5 real bugs that we had fixed by hand** (0 confirmed; 1 note raised and rejected as `tester_error`). Control on the live game: 0 found / 0 confirmed. Honest negative; see `docs/BENCH.md` for per-bug evidence and why the swarm missed them.
  - **Best evidence GIF:** `docs/media/bench-movecue.gif` (`4bfe9a8^` at 3440×1080 has no Move cue under the edge; fix `4bfe9a8` shows it) at the top of README under the pitch. There is no confirmed swarm clip to feature because 0 of 5 were found; the README says so.
- Day 4 runs:
  - `2026-12-17_151109` 1-player smoke (new CDP screenshots): 2 steps, 2 calls, $0.001115.
  - `2026-12-17_151138` bench `d5c6dcd^` (Play click misses): 3/10 finished, 0/0, 335 steps, 331 calls, $0.220229, 312 s.
  - `2026-12-17_151652` bench `9c56127^` (parcel skins): 3/10, 0/0, 291 steps, 284 calls, $0.185201, 360 s. Nobody pressed Next/Retry, so ride 2 was never reached.
  - `2026-12-17_152254` bench `4bfe9a8^` (Move cue at 32:9, 9 + 1 wide): 3/10, 0/0, 344 steps, 344 calls, $0.231610, 234 s. Wide player's step 4 shows the cue missing; no note.
  - `2026-12-17_152650` bench `0dc824b^` (unfair brake): 2/10, 1 found / 0 confirmed (1 `tester_error`), 324 steps, 340 calls, $0.230115, 235 s.
  - `2026-12-17_153046` bench `9291fee^` (Play click steer): 3/10, 0/0, 204 steps, 200 calls, $0.125805, 409 s.
  - `2026-12-17_153736` control attempt failed on transient DNS `ERR_NAME_NOT_RESOLVED` (0 calls, 20 s), re-run below.
  - `2026-12-17_154035` control live game, 10 players `--live`: 3/10, 0/0, 360 steps, 357 calls, $0.265185, 246 s.
  - `2026-12-17_154617` control live game, 20 players `--live`, two rounds of 10: 3/20, 0/0, 700 steps, 695 calls, $0.587740, 605 s, 5,325 MB peak, **no screenshot timeouts, no step-1 stops (shortest 21 steps)**. Live wall screenshot: `docs/media/live-day4.png`.
  - Day 4 documented total: 2,551 calls, 3,660,407 tokens, $1.845885. All runs to date: 4,274 calls, 6,121,604 tokens, $3.249486.
  - Model ids: 2,549 of 2,551 Day 4 calls returned `deepseek-v4p1-flash-1214-ultrafast`; 2 step calls in `2026-12-17_154035` returned `glm-5p3-flash`.
- Model returned by Nexus `auto` on Days 1–3: `deepseek-v4p1-flash-1214-ultrafast`.
- API key is in Keychain as service `FireworksAI`, account `fireworks-api-key` (also tries service `fireworks-api-key`). Both scripts read it at run time via `security find-generic-password` in a child process, never print or store it.
- ffmpeg/ffprobe at `/opt/homebrew/bin`. Raw videos are pruned after clips are cut. `_/` is never committed.

## Blocked / waiting
- Nothing.

## Decisions (last 2 weeks)
- 2026-12-16: Node + Playwright, one command, one report page. No accounts, no database, no payment. Only our own games in tests and the demo, never client games.
- 2026-12-16: never run `nexus claude` or `nexus codex` on this Mac. Only `nexus pi`.
- 2026-12-17: Playwright browsers live in `.playwright-browsers/` inside this folder (gitignored), not in the global cache. Scripts set `PLAYWRIGHT_BROWSERS_PATH` themselves.
- 2026-12-17: Swarm uses one browser + one context per player; video recorded per context; `max_tokens` 3000; waits are not failed tries for `impatient`; "gave up" notes count as not finished.
- 2026-12-17: Runs saved to `_/runs/<timestamp>/`; swarm layout adds `report.html` and `players/checker-N/`. Raw `video.webm` pruned after clips.
- 2026-12-17 (Day 3): A problem is only in the top 5 if a fresh checker confirmed it; report always shows found / confirmed / not reproduced / tester error. No play2048.co runs anymore (ads). 20 players max; live wall is localhost only.
- 2026-12-17 (Day 4): Screenshots never use Playwright's `page.screenshot` in the swarm/checkers (CDP `Page.captureScreenshot`, serialized per page, timeout + retry). More than 10 players run as sequential rounds of 10. Top Heavy repo is read-only; bench builds exported with `git archive` into `_/bench/` (never committed) and served on localhost only. Bench results are reported honestly even when 0 of 5.

## Next
- Submission before 21 Dec 10:59 EAT. Video and form still to do (Day 5 candidate).
- Optional polish from the bench: a goal/character that keeps going through Next/Retry and tries the same control more than once; a "what looks missing" check for visual cues; physics watching (brake/tipping); report page showing the original player clip next to the checker clip; live wall keeping the page open after a run ends.

## Do not touch
- `/Users/xar/work-stuff/portal-studio/top-heavy` — read only, never checkout/worktree/modify it, never commit its code here.
