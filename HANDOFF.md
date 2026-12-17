# Handoff
Updated: 2026-12-17 14:00 EAT, day 1 done, coinop

## Goal
Playtest Swarm (Fireworks Ultra-fast Buildathon, Indie track): paste a web game link; many AI players play it at once and report where people get stuck, what breaks and what they did not understand, with a clip per problem. All code is written through Fireworks Nexus (Pi + Nexus Auto, open models only).

## In flight
- Day 1 proven: `pnpm play <url>` (Node 22 + Playwright Chromium, 1280x800, new headless with WebGPU flags) drives Nexus Auto vision through https://api.fireworks.ai/inference/v1 with model `auto`.
- Run 2026-12-17_135254 on https://tablecloth.mulualem.com: WebGPU OK (Apple metal-3), Table 1 won in 4 steps / 24 s ("Clean!" 3 stars). Model returned `deepseek-v4p1-flash-1214-ultrafast`; model time avg 3120 ms, slowest 3747 ms; API cost $0.002550 total (4602 tokens). Run files in `_/runs/` (gitignored).
- API key is in Keychain as service `FireworksAI`, account `fireworks-api-key` (not service `fireworks-api-key`). `play.mjs` tries both, reads via `security find-generic-password` child process, never prints or stores it.
- Step 3 of the run hit max_tokens=512 and returned truncated/unparseable JSON (reasoning tokens); player treats invalid output as a 500 ms wait. Consider raising max_tokens or a stricter short-JSON prompt on day 2.

## Blocked / waiting
- Nothing.

## Decisions (last 2 weeks)
- 2026-12-16: Node + Playwright, one command, one report page. No accounts, no database, no payment. Only our own games in tests and the demo, never client games.
- 2026-12-16: never run `nexus claude` or `nexus codex` on this Mac. Only `nexus pi`.
- 2026-12-17: Playwright browsers live in `.playwright-browsers/` inside this folder (gitignored), not in the global cache. `play.mjs` sets `PLAYWRIGHT_BROWSERS_PATH` itself.
- 2026-12-17: Screenshot → one JSON action loop; stop at `done`, 40 steps, or 5 min. Runs saved to `_/runs/<timestamp>/` with screenshots, `log.txt`, `browser.log`, `result.md`.

## Next
- 18 Dec: many players at once, join the same problems. 19 Dec: report page. 20 Dec: video and form. Submit before 21 Dec 10:59 EAT.
- Day 2 candidates: parallel players with separate run dirs, raise max_tokens / harden JSON parsing, test other tables on tablecloth and other mulualem.com games, aggregate stuck points from logs + screenshots.

## Do not touch
- Nothing.
