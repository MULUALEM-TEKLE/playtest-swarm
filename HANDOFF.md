# Handoff
Updated: 2026-12-17 15:20 EAT, day 3 done

## Goal
Playtest Swarm (Fireworks Ultra-fast Buildathon, Indie track): paste a web game link; many AI players play it at once and report where people get stuck, what breaks and what they did not understand, with a clip per problem. All code is written through Fireworks Nexus (Pi + Nexus Auto, open models only).

## In flight
- Day 1 proven: `pnpm play <url>` (one player, 1280x800, WebGPU flags, `--mute-audio`).
- Day 2 proven: `pnpm swarm <url> [--players N] [--goal "..."]` — 5 characters, problem notes, per-step screenshots, 4 s clips, join call.
- Day 3 proven:
  - `pnpm swarm <url> [--players N] [--goal "..."] [--max-steps N] [--live]` (default 5 players, max 20; default goal "play this game like a new player and try to reach its first win or level end").
  - **Retries:** empty/invalid JSON retried up to 2 times with a short JSON reminder, then the step becomes a wait; network errors retried up to 3 times (0/1.2/3 s), then wait; a player only stops after 6 network-failed steps or the 4-min limit. No Day 3 player stopped with `model error`. Retry rate logged in `result.md`, `problems.json`, report.
  - **Tester-error fixes:** keyboard-only player gets the canvas focused/clicked once before step 1; prompt explains "nothing could move" (edge-blocked arrow) is not "the game did not react".
  - **Verification:** every joined problem gets a fresh checker player (new context, own video/clip, up to 15 steps, 5 in parallel) that marks it `confirmed` / `not_reproduced` / `tester_error`. Only confirmed problems enter the top 5. Severity `blocker`/`major`/`minor`; sorted severity then players hit. Counts shown ("2 found, 0 confirmed").
  - **Report:** `_/runs/<time>/report.html` (self-contained, relative clips/screenshots, works from disk): header, top 5 confirmed cards with video + steps + fix idea, verification ledger, player wall, footer "Played by AI players on Fireworks Nexus Auto (open models)". `pnpm report` opens the newest; `pnpm report <runDir>` opens a specific run.
  - **Live wall:** `--live` starts a localhost-only page on `127.0.0.1:<random port>` (URL printed at start, logged as `live=`): grid of every player's screen with a frame every 0.5 s, name, last thought in one line, red flash + PROBLEM badge when it notes a problem; tuned for 1920x1080. Code in `live.mjs`.
  - **Memory:** sampler sums node + Chromium RSS every 5 s, logs peak in `result.md`/`problems.json`.
- Day 3 runs (all on our own games; no play2048.co):
  - `2026-12-17_144036` Topheavy, 10 players, `--live`, default goal: 2/10 finished, 0 found / 0 confirmed, 236 steps, 232 calls, $0.204487, 356,627 tokens, 280 s, avg 5,413 / slowest 17,936 ms, retry rate 19.9% (47/236: parse 4, network 43, 4 network steps waited), peak 4,369 MB.
  - `2026-12-17_144540` Topheavy, 20 players, `--live`, default goal: 0/20 finished, 0 found / 0 confirmed, 95 steps, 95 calls, $0.069089, 137,629 tokens, 470 s, avg 7,701 / slowest 15,172 ms, retry rate 49.5%, peak 5,883 MB. 20 players fit in 16 GB RAM but CPU/GPU saturated: 8 `page.screenshot` 30 s timeouts, most hit 4-min limit at 1–9 steps. Use two rounds of 10 for real depth.
  - `2026-12-17_145358` Tablecloth, 10 players, `--live`, goal "play the first 3 tables": 0/10 finished, 26 notes → 2 joined problems, 0 confirmed (both `not_reproduced` by fresh checkers, each with its own clip), 210 steps, 216 calls, $0.118438, 285,507 tokens, 459 s, avg 5,675 / slowest 27,661 ms, retry rate 21.3%, peak 3,743 MB.
  - Day 3 smoke runs (6 short runs, 2–5 players, `--max-steps` 2–15): 187 calls, 285,803 tokens, $0.120100. All Day 3 runs total 730 calls, 1,065,566 tokens, $0.512114.
- Model returned by Nexus `auto` for every call so far: `deepseek-v4p1-flash-1214-ultrafast`.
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

## Next
- Submission before 21 Dec 10:59 EAT. Video and form still to do (Day 4 candidate).
- Optional polish: report page could show the original player clip next to the checker clip; live wall could keep the page open after a run ends; 20-player mode could automatically split into two rounds of 10.

## Do not touch
- Nothing.
