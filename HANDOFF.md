# Handoff
Updated: 2026-12-17 23:10 EAT, day 5 done

## Goal
Playtest Swarm (Fireworks Ultra-fast Buildathon, Indie track): paste a web game link; many AI players play it at once and report where people get stuck, what breaks and what they did not understand, with a clip per problem. All code is written through Fireworks Nexus (Pi + Nexus Auto, open models only).

## In flight
- Day 1 proven: `pnpm play <url>` (one player, 1280x800, WebGPU flags, `--mute-audio`).
- Day 2 proven: `pnpm swarm <url> [--players N] [--goal "..."]` — 5 characters, problem notes, per-step screenshots, 4 s clips, join call.
- Day 3 proven: retries with JSON reminder, keyboard focus + tester-error prompt fixes, fresh checker verification (`confirmed` / `not_reproduced` / `tester_error`), severity, `report.html` + `pnpm report`, `--live` localhost live wall, memory logging, 10/20 players.
- Day 4 proven: `stopped · 1` fixed (serialized CDP screenshots, rounds of 10, `--wide`), time-machine bench: 0 of 5 real bugs found (honest), `docs/media/bench-movecue.gif`.
- Day 5 proven:
  - **Six general oracles in `swarm.mjs`** (never tuned to the five bench bugs; each applies to any web game):
    1. **Expect, then check** — the player writes `expect` before each action; from step 2 the model call includes the previous + current screenshot, its previous action/expectation, and returns `check` met/not_met/surprise (+ `check_note`). Not met or surprise twice in a row on the same thing = `oracle:expect` note.
    2. **Dead input probe** — 1.5 s after a click/tap on a DOM control or canvas, a 160×100 pixel diff < 0.06% = "input had no effect" with the click point (`oracle:dead`); counts per player how often the same control needs 2+ presses and notes a press-1 failure that works on press 2 (`oracle:repeat`). Canvas dead clicks need the model's check to be not_met/surprise.
    3. **Double effect probe** — model returns `double_effect` when one input causes two different effects (`oracle:double`); a chain of gameplay results is one effect.
    4. **Edge and fit probe** — once per game, before players: loads 390×844, 768×1024, 1280×800, 1920×1080, 2560×1080, 3440×1080; DOM scan for text/controls outside the viewport or clipped by an overflow ancestor + model check for anything cut off; every note carries the shape (`oracle:fit`).
    5. **Same twice probe** — after Retry/Next/Again/Restart, the first screenshot of the new ride is compared with the most similar screenshot of the first ride; the model judges whether the same game objects look the same (ignoring progress). A visible look change = `oracle:same`.
    6. **Console and errors** — page errors, console errors, failed requests, HTTP ≥400 per player with the step; each distinct one = `oracle:console`.
  - **Checker verifies oracle notes by re-running the probe** (`verifyOracleGroup` / `verifyOracleNote`): replay recorded actions with their timing gaps (scaled to ≤45 s, 1.3 s final wait) then re-run pixel diff (dead/repeat), model before/after judge (expect/double), two-play replay (same), DOM scan + model check (fit), or console watch (console). Expect judge can answer `tester_error` when a click missed its control; all-tester groups report `tester_error`.
  - **Bench re-run (Day 5, same 5 builds, 10 players, neutral goal, live control): found 1 of 5 real bugs (1 confirmed), up from 0 of 5 on Day 4.** The found bug is #2: parcel skins lost after Retry/Next (`9c56127^`), caught by the same-twice oracle (6 players' notes grouped), checker re-ran both plays and confirmed. Media: `docs/media/bench-parcels.png` (ride 1 vs ride 2, checker's re-run).
  - **Day 5 final bench runs** (one browser at a time, foreground):
    - `2026-12-17_162857` `d5c6dcd^` (play-click): 4/10, 5 found / 0 confirmed (4 not reproduced, 1 tester error), 275 steps, 355 calls, $0.352887, 297 s.
    - `2026-12-17_163356` `9c56127^` (parcels-skins): 3/10, 3 found / **1 confirmed** (the real bug), 275 steps, 317 calls, $0.319059, 446 s.
    - `2026-12-17_164124` `4bfe9a8^` (move-cue, 9 + 1 wide): 3/10, 3 found / 3 confirmed (none is the Move cue), 223 steps, 250 calls, $0.255151, 620 s. Fit probe found 0 cut-off at all 6 shapes (cue hidden at page load).
    - `2026-12-17_222643` `0dc824b^` (fair-brake): 4/10, 3 found / 1 confirmed ("Escape does not pause", not the brake bug), 252 steps, 299 calls, $0.307233, 723 s.
    - `2026-12-17_223904` `9291fee^` (play-steer): 4/10, 2 found / 1 confirmed ("Escape does not pause", not the Play-steer bug), 199 steps, 242 calls, $0.231031, 497 s.
    - `2026-12-17_224731` control live game 10 players `--live`: 2/10, 4 found / **1 false confirmed** (expect probe on the stacking puzzle: "Fast stacking drags don't pick up parcels"), 3 not reproduced (one is a same-twice note "Parcel artwork changes between plays"), 184 steps, 214 calls, $0.197165, 737 s.
    - Bench 5 runs: 1,224 steps, 1,463 calls, $1.465361. Control: 184 steps, 214 calls, $0.197165. All six: 1,408 steps, 1,677 calls, 4,040,807 tokens, $1.662526.
    - Oracle activity across the six runs: 1,343 expectations (853 met, 338 not met, 152 surprise); 1 dead input (canvas, confirmed); 43 controls pressed 2+ times (123 extra presses), 0 press-1 failures on DOM controls; 0 double effects; fit probe 0 DOM / 0 model cut-off at all 6 shapes; 34 same-twice pair checks → 7 notes (6 = real parcels bug confirmed, 1 control note not reproduced); 0 console errors.
  - **Smoke/superseded/interrupted runs (honest)**: five 1-player oracle smokes `_160143`, `_160246`, `_160410`, `_160851`, `_161150` (118 calls, $0.122663); two aborted bench attempts `_161413`, `_162621` (no `problems.json`); superseded play-click `_161807` (16 found / 1 confirmed tester miss, 340 calls, $0.336453); fair-brake `_165147` interrupted by the Mac shutdown during verification (325 calls, $0.332268, all 4 notes marked not_reproduced by a closed browser; re-run as `_222643`). Day 5 all runs that wrote `problems.json`: 2,460 calls, 5,906,488 tokens, $2.453911. All runs to date: 6,734 calls, 12,028,092 tokens, $5.703397.
    - Model ids Day 5: 2,383 logged step/oracle calls returned `deepseek-v4p1-flash-1214-ultrafast`; 7 returned `glm-5p3-flash` (5 in `_164124`, 2 in `_165147`), all completed normally.
  - **What the bench showed is still missed**: the intermittent Play click (never missed in 10 first clicks), the Move cue clipped only during play (page-load fit probe cannot see it), the unfair brake, the Play-click steering offset. Expect-check is noisy (fed 8 of 16 bench joined problems, 2 of 4 control) and two checker gaps remain: an expectation on a game-over screen was confirmed instead of `tester_error`, and "Escape does not pause" is confirmed even though the game has no pause feature. Details in `docs/BENCH.md`.
- API key is in Keychain as service `FireworksAI`, account `fireworks-api-key` (also tries service `fireworks-api-key`). Both scripts read it at run time via `security find-generic-password` in a child process, never print or store it.
- ffmpeg/ffprobe at `/opt/homebrew/bin`. Raw videos are pruned after clips are cut. `_/` is never committed. `_/serve.mjs`, `_/bench/`, `_/bench-day5.sh` live in `_/` only.

## Blocked / waiting
- Nothing. Every process started on Day 5 is stopped (browsers, ffmpeg, localhost servers `_serve-6114`/`_serve-6115` were killed after the restart; verify with `ps` before running anything).

## Decisions (last 2 weeks)
- 2026-12-16: Node + Playwright, one command, one report page. No accounts, no database, no payment. Only our own games in tests and the demo, never client games.
- 2026-12-16: never run `nexus claude` or `nexus codex` on this Mac. Only `nexus pi`.
- 2026-12-17: Playwright browsers live in `.playwright-browsers/` inside this folder (gitignored), not in the global cache. Scripts set `PLAYWRIGHT_BROWSERS_PATH` themselves.
- 2026-12-17: Swarm uses one browser + one context per player; video recorded per context; `max_tokens` 3000; waits are not failed tries for `impatient`; "gave up" notes count as not finished.
- 2026-12-17: Runs saved to `_/runs/<timestamp>/`; swarm layout adds `report.html` and `players/checker-N/`. Raw `video.webm` pruned after clips.
- 2026-12-17 (Day 3): A problem is only in the top 5 if a fresh checker confirmed it; report always shows found / confirmed / not reproduced / tester error. No play2048.co runs anymore (ads). 20 players max; live wall is localhost only.
- 2026-12-17 (Day 4): Screenshots never use Playwright's `page.screenshot` in the swarm/checkers (CDP `Page.captureScreenshot`, serialized per page, timeout + retry). More than 10 players run as sequential rounds of 10. Top Heavy repo is read-only; bench builds exported with `git archive` into `_/bench/` (never committed) and served on localhost only. Bench results are reported honestly even when 0 of 5.
- 2026-12-17 (Day 5): Oracles are general probes for any web game — no rule names a game or a bench bug. Oracle notes go through the same join + verification ledger with `source: oracle:*`; the checker re-runs the probe (replay with recorded action timing) instead of only reading the note. One browser at a time, foreground, never detached; close every server and browser before the next run. Bench re-run must use the same 5 builds, 10 players, neutral goal and live control as Day 4.

## Next
- Submission before 21 Dec 10:59 EAT. Video and form still to do (highest priority now).
- Optional polish from Day 5: an in-play fit check at unusual aspect ratios (page-load fit probe misses cues hidden until play); stricter expect-checker rules (`tester_error` on a game-over/result screen, ignore confirmed "missing feature" notes like Escape/pause); fewer expect notes by asking for an immediate, observable effect; same-twice alignment by step offset (not only visual similarity); report page showing oracle probe screenshots next to notes; live wall keeping the page open after a run ends.

## Do not touch
- `/Users/xar/work-stuff/portal-studio/top-heavy` — read only, never checkout/worktree/modify it, never commit its code here.
