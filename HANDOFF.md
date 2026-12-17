# Handoff
Updated: 2026-12-17 14:16 EAT, day 2 done, coinop

## Goal
Playtest Swarm (Fireworks Ultra-fast Buildathon, Indie track): paste a web game link; many AI players play it at once and report where people get stuck, what breaks and what they did not understand, with a clip per problem. All code is written through Fireworks Nexus (Pi + Nexus Auto, open models only).

## In flight
- Day 1 proven: `pnpm play <url>` (one player, 1280x800, WebGPU flags, `--mute-audio`).
- Day 2 proven: `pnpm swarm <url> [--players N] [--goal "..."]` (default players 5, default goal "play this game like a new player and try to reach its first win or level end").
  - One Chromium, one context per player (desktop 1280x800; phone 390x844 with touch). All players run concurrently, so up to N model calls are in flight.
  - 5 characters, each with its own goal/style sent to the model every step: first-timer, impatient (gives up after 3 repeated real actions; waits don't count), phone (touch taps/CDP swipes only), keyboard-only (click/drag coerced to Tab), breaker (double clicks, off-screen drags, pause/resume + resize every 4th step).
  - Each step model returns action + optional `problem {kind, what, where}`. Notes are deduped per player by kind+what. Screenshot kept per step; Playwright `recordVideo` per context; ffmpeg cuts a 4 s clip (3 s before the step) per problem note. Clip timing verified against step screenshots.
  - Join step: text-only model call groups notes into `problems.json` (title, kind, players_hit, players, steps_to_repeat, clips, screenshots, notes). Model-missed notes fall back to one group each.
  - Stops per player at done / 40 steps / 4 min. Model calls retry up to 3 attempts (0/1.5/4 s). max_tokens raised to 3000; parse failures now log a raw snippet.
  - Tablecloth run `2026-12-17_141124` (goal "play the first 3 tables"): 1/5 finished, 7 joined problems, 7 clips, 179 calls, $0.122532, slowest call 27,620 ms, 278 s. 14 transient `fetch failed` retried, none fatal. Earlier run `2026-12-17_140415`: 3/5 finished, 2 problems, $0.096795, slowest 11,075 ms.
  - Topheavy run `2026-12-17_140703` (default goal): 2/5 finished (First Hill level end), 2 joined problems, 2 clips, 177 calls, $0.132625, slowest 9,251 ms, 255 s.
- API key is in Keychain as service `FireworksAI`, account `fireworks-api-key` (not service `fireworks-api-key`). Both scripts read it at run time via `security find-generic-password` in a child process, never print or store it.
- ffmpeg/ffprobe are installed at `/opt/homebrew/bin`. If missing, clips fall back to referencing the raw `video.webm`.

## Blocked / waiting
- Nothing.

## Decisions (last 2 weeks)
- 2026-12-16: Node + Playwright, one command, one report page. No accounts, no database, no payment. Only our own games in tests and the demo, never client games.
- 2026-12-16: never run `nexus claude` or `nexus codex` on this Mac. Only `nexus pi`.
- 2026-12-17: Playwright browsers live in `.playwright-browsers/` inside this folder (gitignored), not in the global cache. Scripts set `PLAYWRIGHT_BROWSERS_PATH` themselves.
- 2026-12-17: Screenshot → one JSON action loop; stop at `done`, 40 steps, or 5 min (day 1) / 4 min (day 2 swarm).
- 2026-12-17: Swarm uses one browser + one context per player (not one browser each); video recorded per context; `max_tokens` 3000 for `auto`; waits are not failed tries for impatient; "done" notes saying "gave up" count as not finished.
- 2026-12-17: Runs saved to `_/runs/<timestamp>/`; swarm layout: `result.md`, `problems.json`, `log.txt`, `join.log`, `players/<id>/{log.txt,browser.log,step-NN.png,video.webm,clips/*.mp4}`.

## Next
- 19 Dec: report page that reads `_/runs/<time>/problems.json` + `result.md` (problem cards with clips, per-player table, cost). 20 Dec: video and form. Submit before 21 Dec 10:59 EAT.
- Day 3 candidates: report page; maybe drop redundant repeated per-step notes in join (same player, same screen) and add a `--run <dir>` viewer; keep raw videos or prune after clips to save disk (~200 MB per 5-player run).

## Do not touch
- Nothing.
