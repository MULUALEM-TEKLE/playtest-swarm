# Submission — Fireworks Ultra-fast Buildathon, Indie track

**Form closes:** 21 Dec 2026, 10:59 EAT. **Team:** solo.

## One-paragraph description

**Playtest Swarm** turns one web game link into a playtest team. You run `pnpm swarm <url> --players 10` and ten AI players — a first-timer, an impatient player, a phone player on touch, a keyboard-only player and a breaker, plus repeats, and an optional 3440×1080 `--wide` player — play the game at once in one muted Chromium. Each step a player takes a screenshot, sends it to **Fireworks Nexus Auto** (`model: "auto"`, open models), gets back one JSON action (click, drag, key, wait, done), does it, and can flag a problem; that step's screenshot and a 4-second clip are kept. Six general oracles apply to any web game: expect-then-check, dead-input pixel probe, double-effect flag, edge/fit scan (page load at six shapes, plus an in-play scan at steps 3, 10 and 20 for wide and narrow players), same-twice replay comparison after Retry/Next, and console/page/network error capture. A text-only join call groups the notes across players, then a fresh checker player re-tests every joined problem — replaying the recorded actions or re-running the oracle probe — and marks it `confirmed`, `not_reproduced` or `tester_error`. Only confirmed problems enter the top five of a self-contained `report.html`; a localhost `--live` wall shows every player's screen every 0.5 s. On a time-machine bench of five hand-fixed bugs in our own sled game Top Heavy, the swarm found **1 of 5 real bugs (1 confirmed)** on Day 5, up from 0 of 5 on Day 4, and reports the four it missed and its false notes honestly.

## What is new

- **Swarm of character-driven AI testers on one game link.** Five distinct player characters (first-timer, impatient, phone/touch, keyboard-only, breaker), each with its own viewport, input rules and failure rules, running in parallel in one browser with per-player video and clips. 20 players run as two rounds of 10.
- **General oracles for subtle bugs, not just "I am stuck".** Every rule applies to any web game and names no game or bug: expect-then-check on consecutive screenshots; a 1.5 s dead-input pixel probe with press-count tracking; double-effect detection; edge/fit probe at 390×844, 768×1024, 1280×800, 1920×1080, 2560×1080 and 3440×1080; an in-play fit probe at steps 3/10/20 for wide and narrow players (a cut-off item seen twice = a note); same-twice comparison of play 1 vs play 2 after Retry/Next; console/page/network errors.
- **Verification that re-runs the probe, not just the note.** A fresh checker replays the recorded actions with their timing and re-runs the pixel diff, the DOM scan + model fit check, the two-play comparison, the console watch or the model before/after judge. Counts are always `found / confirmed / not reproduced / tester error`; only confirmed problems reach the top 5.
- **Time-machine bench with honest negative results.** Five real hand-fixed bugs rebuilt from `git archive <fix>^` (read-only, never committed), played blind with a neutral goal, plus a live control. Day 4: 0 of 5. Day 5: 1 of 5 confirmed (parcel skins lost after Retry, caught by the same-twice oracle). Day 6: in-play fit probe added, two rows re-run, score unchanged (1 of 5). The four misses and the false notes on the control are in `docs/BENCH.md`.
- **Live wall and verified report.** `--live` serves a localhost wall of 10–20 players with 0.5 s frames, last thought and red problem flash; `report.html` is one self-contained file with confirmed problem cards, clips, fix ideas, a verification ledger and the player wall.

## How Fireworks Nexus and the Fireworks models were used

- **Nexus `auto` for every model call.** The playtest scripts call the OpenAI-compatible endpoint `https://api.fireworks.ai/inference/v1` with `model: "auto"`; the API key is read at run time from the macOS Keychain in a child process and never printed, logged or written to the repo. Every step call sends the screenshot and returns one JSON action; the join call is text-only; oracle and checker calls use the same endpoint. `max_tokens` 3000, 60 s timeout, retries for invalid JSON (2 with a format reminder) and network errors (3).
- **Models returned by Nexus (from the logs):** `deepseek-v4p1-flash-1214-ultrafast` for nearly every call, and **`glm-5p3-flash` for 9 calls** (2 step calls on Day 4 in control run `2026-12-17_154035`; 5 step calls on Day 5 in `2026-12-17_164124`; 2 step calls on Day 5 in the superseded `2026-12-17_165147`). All completed normally. On Day 6 all logged calls returned `deepseek-v4p1-flash-1214-ultrafast`.
- **Nexus wrote the code too.** Everything in the repo — `play.mjs`, `swarm.mjs`, `live.mjs`, `report.mjs`, the docs — was written by **Pi** driven through **Fireworks Nexus** with the model set to `auto`; the day-by-day prompts are copied word for word into `docs/NEXUS.md`. No human-written application code. Only `nexus pi` was used (never `nexus claude` or `nexus codex`).
- **Cost and tokens reported per call.** Every call logs the API-reported `usage.cost`, token counts and latency into the run's `result.md` and `problems.json`.

## Total cost and calls

| Set | Runs | Model calls | Tokens | Cost (API) |
|---|---|---|---|---|
| Documented runs (Day 1–6: 1 single-player, 6 five-player, 3 Day 3, 7 Day 4, 6 Day 5, 2 Day 6) | 25 | **6,486** | 11,689,077 | **$5.529476** |
| All runs in `_/runs/` including smoke, superseded, interrupted and aborted runs (2 aborted wrote no `problems.json`; 1 DNS-failed run had 0 calls) | 45 | **7,577** | 14,092,496 | **$6.544460** |

- Average cost per AI player across the 25 documented runs (231 player-runs): **$0.0239**.
- A 10-player run costs **$0.12–$0.37** and takes **4–12 minutes**; a 5-player run **$0.10–$0.21** and **2.5–4.8 minutes**.
- Speed: **6,486 model calls in 8,997 s** of wall clock across documented runs = **0.72 calls per second** (Day 6: 1.14 calls/s on the move-cue run, 0.85 calls/s on the live control); average model call 1.7–5.2 s.
- These totals exclude the build sessions' own tokens (`pi -p ...`), which were not logged in the repo.

## Links

- **Repo:** `<REPO_URL>` (e.g. the GitHub URL of this repo)
- **Judges page:** `docs/index.html` (static, no build step, works from GitHub Pages or opened as a file)
- **Video (2 min):** `<VIDEO_URL>`
- **Bench:** `docs/BENCH.md` · **Build log:** `docs/BUILD-LOG.md` · **Nexus usage:** `docs/NEXUS.md` · **One run report:** `docs/runs/topheavy.md`
- **Demo script:** `docs/DEMO-SCRIPT.md`
