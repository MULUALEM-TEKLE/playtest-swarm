# The time-machine bench — does Playtest Swarm find real bugs?

**Found 0 of 5 real bugs that we had fixed by hand (0 confirmed; 1 note raised, rejected by the checker as tester error).**

This is an honest negative result. Our own sled game Top Heavy had five real bugs that we found and fixed by hand. We rebuilt the game from the commit **just before each fix** (`<fix>^`), served each build on localhost, and let the normal 10-player swarm play it with the neutral default goal — never telling the players what the bug was. Every note the swarm raised went to a fresh checker player exactly as in a normal run.

![Time-machine bench: 4bfe9a8^ at 3440x1080 has no Move cue (it sat under the screen edge); the fix commit 4bfe9a8 puts it inside the safe area. The swarm did not report it.](media/bench-movecue.gif)

*`docs/media/bench-movecue.gif` — the bench is real: the buggy parent `4bfe9a8^` (top, wide player's step 4, 3440×1080) shows no Move cue at all; the fix commit `4bfe9a8` (bottom) clamps it inside the bottom edge. The swarm played the buggy build for 344 steps and did not raise a note about it.*

## Method

- **Source, read only.** Exported with `git -C /Users/xar/work-stuff/portal-studio/top-heavy archive <sha> | tar -x -C _/bench/<name>` (no worktree, no checkout, the repo was never modified). Nothing from Top Heavy is committed here; `_/` is gitignored.
- **Build.** Each parent read its own `package.json`; `pnpm run build` (Vite 8) succeeded for all five in under 1 second (`dist/`), so none was skipped. Served on `127.0.0.1` with a tiny local static server, one at a time.
- **Play.** `pnpm swarm http://127.0.0.1:<port> --players 10` (default neutral goal: *"play this game like a new player and try to reach its first win or level end"*). The move-cue version ran 9 standard players + 1 extra **wide** player at **3440×1080** (`--players 9 --wide`, a flag added on Day 4) so one screen was 32:9.
- **Verify.** Same join + fresh checker as every run (up to 15 steps, 5 in parallel, own clip).
- **Control.** The same 10-player run against the current live game <https://topheavy.mulualem.com> (run `2026-12-17_154035`): **0 found, 0 confirmed**, so the hand-fixed bugs did not come back.
- **Cost.** The five bench runs cost **$0.992960** in total (API-reported), 1,498 steps; the 10-player control cost **$0.265185**, 360 steps.
- Clips and screenshots are in the gitignored `_/runs/<run>/players/<id>/`; the committed GIF above is the one visual kept in `docs/media/`.

## Results

| # | Real bug (found by hand) | Fixed in | Version tested | Found by swarm? | Confirmed? | By which character | Steps | Cost | Clip |
|---|---|---|---|---|---|---|---|---|---|
| 1 | A plain click or tap on Play sometimes did not start the run (the button "breathed" and moved out from under the finger) | `d5c6dcd` | `d5c6dcd^` (`play-click`) | **No** — 0 notes | No | — | 0 notes in 335 steps (3/10 finished) | $0.220229 | — |
| 2 | After Retry or Next, parcels lost their skins and became plain boxes from the 2nd ride on | `9c56127` | `9c56127^` (`parcels-skins`) | **No** — 0 notes | No | — | 0 notes in 291 steps (3/10 finished) | $0.185201 | — |
| 3 | Move cue sat under the screen edge at very wide screens (32:9) | `4bfe9a8` | `4bfe9a8^` (`move-cue`, one player at 3440×1080) | **No** — 0 notes | No | — | 0 notes in 344 steps (3/10 finished) | $0.231610 | — |
| 4 | An unfair brake tipped a tall stack forward (brake losses) | `0dc824b` | `0dc824b^` (`fair-brake`) | **No** — 1 note, not this bug | No (`tester_error`) | `impatient` step 16 (gave up after 3 ArrowRight presses; checker: the key steered the sled into rocks and Retry was on screen) | 1 note in 324 steps (2/10 finished) | $0.230115 | `_/runs/2026-12-17_152650/players/impatient/clips/step-16-stuck.mp4`, checker `players/checker-1/clips/verify-01.mp4` |
| 5 | The Play click steered the sled (a click on Play also counted as a steer) | `9291fee` | `9291fee^` (`play-steer`) | **No** — 0 notes | No | — | 0 notes in 204 steps (3/10 finished) | $0.125805 | — |
| — | **Control: current live game** <https://topheavy.mulualem.com> | — | live | **No** — 0 notes | No | — | 0 notes in 360 steps (3/10 finished) | $0.265185 | — |

**Total: found 0 of 5 real bugs that we had fixed by hand** (0 confirmed; 1 note raised and rejected as tester error). Control: 0 found, 0 confirmed.

## What the players actually did (so the zero is not a rigged zero)

- **Play click (`d5c6dcd^`).** Every one of the 10 players' first click on Play (at ~(450,415) desktop, ~(195,598) phone) started the ride on the first try; nobody clicked Play twice. The breathing button is intermittent, and 10 first clicks never caught it. The models also have no way to know a click *sometimes* misses.
- **Parcel skins (`9c56127^`).** Three players reached the First Hill results screen (`keyboard-only` step 6, `keyboard-only-2` step 7, `breaker-2` step 26) and answered `done`; **no player pressed Next or Retry**, so nobody ever saw a 2nd ride — the bug state was never reached. The swarm stops at the results screen because the goal says "reach its first win or level end".
- **Move cue (`4bfe9a8^`).** The wide player (`wide`, 3440×1080) rode for 40 steps and the Move cue was in fact clipped under the bottom edge (the top frame of the GIF is its step 4: no cue visible). It never raised a problem: an absent cue does not look like a bug to a model that has never seen the game with the cue present.
- **Fair brake (`0dc824b^`).** Players rode the hill and braked at the line; nobody noted a tall stack tipping forward. The one note that came in was the `impatient` rule firing on repeated ArrowRight presses, and the checker replayed it, steered into rocks, saw the OUCH screen and Retry button, and marked it `tester_error`. The checker did its job.
- **Play click steer (`9291fee^`).** All nine non-keyboard players clicked Play at x≈448–450 (left of centre 640), which in this build sets the steer target left before the ride starts. They rode on without commenting on the initial steering offset; 0 notes.

## Why this is useful

- **Verification stayed honest.** With 0 notes in four runs there was nothing to confirm; the one note in the fifth was correctly thrown out. The bench did not manufacture a single confirmed bug.
- **What the bench shows the product needs.** These five are exactly the bugs a human found by *watching closely and comparing* — an intermittent hit target, a skin that disappears on ride 2, a missing cue on an unusual aspect ratio, a physics edge case. The current swarm is good at "I am stuck / this does not respond" and bad at "this looks subtly wrong". Reaching them would need: a goal that keeps going through Next/Retry, a visual-diff or "what is missing" check, more than one try at the same control, and physics-aware watching. None of that is in this repo yet.
- **The time machine itself works.** All five parents built from `git archive` in seconds and served locally; the buggy states are real (see the GIF). The bench can be re-run any time with the commands above.

## Day 4 swarm fixes that made the bench runs clean

Before the bench, the 20-player live run from Day 3 had 8 players stopping at step 1 (`stopped · 1` on the live wall) with `page.screenshot: Timeout 30000ms exceeded`. Cause: the live wall took a Playwright screenshot every 0.5 s per player on the same page as the step screenshot; Playwright screenshots also wait for fonts, so under 20 players they queued until the 30 s timeout and the error ended the player.

- **Screenshots** now go through one serialized CDP chain per page (`Page.captureScreenshot`, no font wait), with a timeout and a retry; a failed screenshot skips the step instead of ending the player (`swarm.mjs`).
- **More than 10 players run as rounds of 10** (sequentially); players waiting for round 2 show `queued` on the live wall instead of a dead tile.
- **`--wide`** adds one 3440×1080 player for 32:9 layout checks.

The 20-player live control run on the current game is recorded in `docs/BUILD-LOG.md` (Day 4).
