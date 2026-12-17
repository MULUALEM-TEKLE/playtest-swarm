# The time-machine bench — does Playtest Swarm find real bugs?

**Day 5: found 1 of 5 real bugs that we had fixed by hand (1 confirmed).** Day 4 found **0 of 5** (0 confirmed). The control on the live game raised 4 notes and 1 false confirmation.

The bug it now finds is #2, *parcels lose their skins after Retry*: the **same-twice oracle** compared the first play with the second play of the same level, six players raised the note, the join call grouped them, and a fresh checker re-ran both plays and confirmed it. The other four are still missed; the oracle notes that were confirmed on the other builds are *other* observations (steering feel, Escape not pausing, a click on a result screen), not the seeded bugs. Details and false notes are below.

![Time-machine bench: parcel skins after Retry — ride 1 (top, textured parcels) vs ride 2 (bottom, plain brown boxes) on the `9c56127^` build; the same-twice oracle found it and the checker confirmed it](media/bench-parcels.png)

*`docs/media/bench-parcels.png` — the found bug #2 on the `9c56127^` build: the checker's re-run of ride 1 (top) and ride 2 (bottom). Ride 2's parcels are plain brown boxes with no labels, tape or colours.*

![Time-machine bench: 4bfe9a8^ at 3440x1080 has no Move cue (it sat under the screen edge); the fix commit 4bfe9a8 puts it inside the safe area. The swarm still did not report it.](media/bench-movecue.gif)

*`docs/media/bench-movecue.gif` — the bug the swarm still misses: `4bfe9a8^` at 3440×1080 (top) has the Move cue under the screen edge, `4bfe9a8` (bottom) keeps it inside. The Day 5 fit probe found 0 cut-off elements at 3440×1080 because the cue is hidden until a ride starts; the wide player played the buggy build for 223 steps and raised no note about it.*

## Method

- **Source, read only.** Exported with `git -C /Users/xar/work-stuff/portal-studio/top-heavy archive <sha> | tar -x -C _/bench/<name>` (no worktree, no checkout, the repo was never modified). Nothing from Top Heavy is committed here; `_/` is gitignored.
- **Build.** Each parent read its own `package.json`; `pnpm run build` (Vite 8) succeeded for all five in under 1 second (`dist/`). Served on `127.0.0.1` with a tiny local static server, one at a time.
- **Play.** `pnpm swarm http://127.0.0.1:<port> --players 10` (default neutral goal: *"play this game like a new player and try to reach its first win or level end"*). The move-cue version ran 9 standard players + 1 extra **wide** player at **3440×1080** (`--players 9 --wide`).
- **Verify.** Same join + fresh checker as every run. On Day 5 the checker also verifies oracle notes by **re-running the probe** (replay the recorded actions, re-run the pixel check, the edge scan or the model pair check).
- **Control.** The same 10-player run against the current live game <https://topheavy.mulualem.com> (`2026-12-17_224731`, `--live`): 4 found, **1 confirmed (false — not one of the seeded bugs)**, 3 not reproduced.
- **Day 5 general oracles (never tuned to these five bugs; each applies to any web game):**
  1. **Expect, then check.** The player writes a short expectation before every action; at the next step it is shown the previous and current screenshot plus its expectation and marks `met` / `not_met` / `surprise`. `not_met` or `surprise` twice in a row on the same thing is a note.
  2. **Dead input probe.** A click/tap on a control (DOM button/link/pointer, or the game canvas when the expectation was not met) is screenshotted 1.5 s later; if <0.06% of a 160×100 grid changed, it notes "input had no effect" with the click point. It also counts per player how often the same control is pressed 2+ times (and notes a control that failed on press 1 and worked on press 2).
  3. **Double effect probe.** When one input causes two different effects (the model flags `double_effect`; a chain of gameplay results is one effect), it is a note.
  4. **Edge and fit probe.** Once per game, the page loads at 390×844, 768×1024, 1280×800, 1920×1080, 2560×1080 and 3440×1080; DOM elements with text or controls that are cut off/outside the viewport are listed, and the model is asked whether any on-screen text, cue or button is cut off at the edges. Every note carries the screen shape.
  5. **Same twice probe.** When a player clicks Retry/Next/Again/Restart, the first screenshot of the new play is compared with the most similar screenshot of the first play and the model judges whether the same game objects look the same (ignoring expected progress). A visible change in how objects look is a note.
  6. **Console and errors.** Page errors, console errors, failed requests and HTTP ≥400 responses are collected per player; each distinct one is a note with its step.
- **Cost.** The five bench runs cost **$1.465361** in total (API-reported), 1,224 steps; the 10-player control cost **$0.197165**, 184 steps. All six runs: 1,677 calls, 1,408 steps, $1.662526, 4,040,807 tokens.
- Clips and screenshots are in the gitignored `_/runs/<run>/players/<id>/`; the two committed visuals are in `docs/media/`.

## Results: Day 4 vs Day 5

| # | Real bug (found by hand) | Fixed in | Version tested | Day 4 found / confirmed | Day 5 found / confirmed | Day 5 what happened | Day 5 steps | Day 5 cost | Clip / shot |
|---|---|---|---|---|---|---|---|---|---|
| 1 | A plain click or tap on Play sometimes did not start the run (the button "breathed" and moved out from under the finger) | `d5c6dcd` | `d5c6dcd^` (`play-click`) | No / No — 0 notes | **No / No** | 5 notes raised, 0 confirmed (4 not reproduced, 1 tester error); 0 dead inputs; 7 controls were pressed 2+ times, none failed on press 1; the intermittent miss did not happen in 10 first clicks | 275 (4/10 finished) | $0.352887 | — |
| 2 | After Retry or Next, parcels lost their skins and became plain boxes from the 2nd ride on | `9c56127` | `9c56127^` (`parcels-skins`) | No / No — 0 notes | **Yes / Yes** | **Found by the same-twice oracle**: 6 players' notes ("parcels are plain brown boxes, no textures/labels/colours") joined into 1 problem; the checker re-ran both plays and confirmed. 2 other notes not reproduced | 275 (3/10 finished) | $0.319059 | `docs/media/bench-parcels.png`; run `_/runs/2026-12-17_163356/players/checker-1/probe-ride1.png`, `probe-ride2.png` |
| 3 | Move cue sat under the screen edge at very wide screens (32:9) | `4bfe9a8` | `4bfe9a8^` (`move-cue`, 9 + 1 wide at 3440×1080) | No / No — 0 notes | **No / No** | 3 notes raised, 3 confirmed — **none is this bug**: "steering too weak/unresponsive" (model + expect), "drag steering inverted" (expect probe on an OUCH screen), "click on finish/result screen does nothing" (dead-input probe on the canvas). The edge probe found 0 cut-off elements at 3440×1080 (the cue is hidden at page load) and nobody reported the missing cue | 223 (3/10 finished) | $0.255151 | `docs/media/bench-movecue.gif` |
| 4 | An unfair brake tipped a tall stack forward (brake losses) | `0dc824b` | `0dc824b^` (`fair-brake`) | No / No — 1 note (`tester_error`) | **No / No** | 3 notes raised, 1 confirmed — **not this bug**: "Escape key does not pause the game" (a real observation about the game, but not the brake bug). 2 notes not reproduced; no brake note | 252 (4/10 finished) | $0.307233 | — |
| 5 | The Play click steered the sled (a click on Play also counted as a steer) | `9291fee` | `9291fee^` (`play-steer`) | No / No — 0 notes | **No / No** | 2 notes raised, 1 confirmed — **not this bug**: "Escape does not pause game" (same false positive as #4). 1 note not reproduced; no note about the initial steering offset | 199 (4/10 finished) | $0.231031 | — |
| — | **Control: current live game** <https://topheavy.mulualem.com> | — | live, 10 players `--live` | No / No — 0 notes | **No / No — 4 found, 1 false confirmed** | 1 confirmed: "Fast stacking drags don't pick up parcels" (expect probe on the live game's stacking puzzle, re-run also said not_met — not one of the seeded bugs). 3 not reproduced (a rock crash, off-screen right-pad drags, and a same-twice "parcel artwork changes between plays" note) | 184 (2/10 finished) | $0.197165 | `_/runs/2026-12-17_224731/players/checker-1/probe-before.png` |

**Totals: Day 5 found 1 of 5 real bugs (1 confirmed).** Day 4 found 0 of 5 (0 confirmed). On the bench builds Day 5 raised 16 notes, joined into 16 problems, of which 5 were confirmed: 1 real seeded bug and 4 other observations (steering feel, drag steering on a game-over screen, a dead click on the result screen, Escape not pausing). On the control Day 5 raised 4 notes and 1 false confirmation.

## Day 5 run by run

| Run | Build | Finished | Found / confirmed | Steps | Calls | Cost | Time | What happened |
|---|---|---|---|---|---|---|---|---|
| `2026-12-17_162857` | `d5c6dcd^` (`play-click`) | 4/10 | 5 / 0 (4 not reproduced, 1 tester error) | 275 | 355 | $0.352887 | 297 s | No Play-click miss happened in 10 first clicks; no dead inputs; 7 controls pressed 2+ times (no press-1 failure) |
| `2026-12-17_163356` | `9c56127^` (`parcels-skins`) | 3/10 | 3 / **1** (2 not reproduced) | 275 | 317 | $0.319059 | 446 s | **Same-twice oracle caught the parcel skins on replay; checker re-ran both plays and confirmed** |
| `2026-12-17_164124` | `4bfe9a8^` (`move-cue`, 9 + 1 wide) | 3/10 | 3 / 3 (0 not reproduced) | 223 | 250 | $0.255151 | 620 s | 3 confirmed notes, none the missing Move cue; fit probe saw 0 cut-off at all 6 shapes |
| `2026-12-17_222643` | `0dc824b^` (`fair-brake`) | 4/10 | 3 / 1 (2 not reproduced) | 252 | 299 | $0.307233 | 723 s | 1 confirmed note ("Escape does not pause"), not the brake bug |
| `2026-12-17_223904` | `9291fee^` (`play-steer`) | 4/10 | 2 / 1 (1 not reproduced) | 199 | 242 | $0.231031 | 497 s | 1 confirmed note ("Escape does not pause"), not the Play-steer bug |
| `2026-12-17_224731` | control: live game, 10 players `--live` | 2/10 | 4 / 1 (3 not reproduced) | 184 | 214 | $0.197165 | 737 s | 1 false confirmed note on the stacking puzzle; the 3 others not reproduced |

### Oracle activity across the six Day 5 runs

| Oracle | What it did | Notes raised | Confirmed | Notes on the seeded bugs |
|---|---|---|---|---|
| Expect, then check | 1,343 expectations checked (853 met, 338 not met, 152 surprise) | included in 10 of the 20 joined problems (8 bench, 2 control; some groups mix sources) | 4 (3 on bench builds, 1 on the control) | 0 (the 4 confirmations are steering feel, drag on a game-over screen, Escape/pause, and the control's stacking drag) |
| Dead input probe | 1 dead click (move-cue, canvas at 1130,570); 43 controls pressed 2+ times (123 extra presses) | 1 | 1 (click on finish/result screen) | 0 (no DOM control failed on press 1; the intermittent Play miss never occurred) |
| Double effect probe | 0 flagged | 0 | 0 | 0 |
| Edge and fit probe | 6 shapes × 6 runs; 0 DOM cut-off items, 0 model cut-off items | 0 | 0 | 0 (the Move cue is hidden at page load, so a page-load fit probe cannot see it) |
| Same twice probe | 34 first-play/second-play pairs judged (7 notes) | 7 notes → 2 problems | 1 (the real parcels bug) | **1 of 5** |
| Console and errors | 0 page errors, 0 console errors, 0 failed requests, 0 HTTP ≥400 | 0 | 0 | 0 |

## False notes on the control (honest)

The live control run `2026-12-17_224731` raised **4 problems and 1 false confirmation** (Day 4's control raised 0):

1. **"Fast stacking drags don't pick up parcels" — confirmed (false positive).** The `expect` oracle noted that a swipe in the stacking puzzle did not move a parcel; the re-run probe replayed the same swipe and the judge also said `not_met`. It is a real observation about that particular drag, not one of the five seeded bugs, and the live game is a different build (it has a stacking puzzle before the ride). Counted as a false note on the control.
2. "Sled repeatedly crashes into rocks" — not reproduced (checker delivered 8/8 boxes).
3. "Off-screen right-pad drags ignored or double-counted" — not reproduced (checker hit the step limit).
4. "Parcel artwork changes between plays" — same-twice note, not reproduced (the checker re-ran both plays and the parcels looked the same).

## Why the other four are still missed (and what Day 5 showed)

- **The oracles find what a model can be made to expect.** The same-twice oracle works because the comparison is framed for it: two screenshots of the same moment, "do the same objects look the same, ignoring progress". Six players independently flagged the plain brown boxes, and the checker's re-run confirmed it.
- **The edge probe is a page-load probe.** At load the Move cue is hidden, so no DOM element is cut off and the model sees nothing missing. Catching a cue that is clipped only during play needs a probe during play (e.g., a fit check on a playing step at unusual aspect ratios, or a DOM scan each step).
- **Expect-check is noisy and mostly physics opinions.** It fed 10 of the 20 joined problems across the bench builds and control, and its confirmations were about steering feel, a game-over screen, a missing pause and a stacking drag — not the seeded bugs. Two checker gaps showed up: an expectation on a game-over screen was confirmed as "not met" instead of `tester_error`, and "Escape does not pause" is confirmed as true even though the game has no pause feature. A human or a stricter checker rule would throw those out; the honest count keeps them visible.
- **Dead input works on DOM controls, and its canvas fallback is noisy.** The Play button in this build is a DOM control, so a dead Play click would have been caught if it had happened; it did not happen in 10 first clicks. The one dead click that was confirmed was on the canvas (empty area of the result screen), which is a normal no-op for a game.
- **The physics and "click also steers" bugs still need watching.** Nobody reported the unfair brake or the Play-click steering offset; the players adapt to both without noticing.

## What the players actually did (Day 5)

- **Play click (`d5c6dcd^`).** All 10 first clicks on Play started the ride; no dead input was measured on a control; 7 controls were pressed 2+ times across the run, but none failed on press 1 (repeat presses were players pressing Retry or a menu button again). 4/10 finished.
- **Parcel skins (`9c56127^`).** Six players clicked Retry/Next and the same-twice oracle compared the new ride's first screenshot with the first ride; every one of the six raised the note; the checker replayed both rides (with the players' recorded action timing) and the model confirmed the plain boxes. 3/10 finished.
- **Move cue (`4bfe9a8^`).** The wide player at 3440×1080 played 223 steps across the team; the fit probe at 3440×1080 reported 0 cut-off elements at page load; no note mentioned the cue. 3/10 finished.
- **Fair brake (`0dc824b^`).** Nobody raised a brake or tipping note. The one confirmed note was the breaker pressing Escape and seeing no pause. 4/10 finished.
- **Play click steer (`9291fee^`).** Nobody noted the initial steering offset; the one confirmed note was again Escape not pausing. 4/10 finished.

## Day 5 fixes that made the bench clean

- **Oracles in `swarm.mjs`** (expect/check in the same model call with the previous screenshot; dead-input pixel probe at 1.5 s on a 160×100 grid with a 0.06% threshold; double-effect field; edge/fit probe at 6 shapes before the players; same-twice pair check after Retry/Next; console/error notes). All oracle notes flow through the same join and verification ledger and carry `source: oracle:*` and `oracle: {...}`.
- **Checker re-runs the probes.** Oracle notes are verified by replaying the recorded actions (with the player's recorded timing, scaled to ≤45 s) and re-running the pixel diff, the edge scan, the console watch or the model pair check. Two `tester_error` rules were added after a smoke run: the expect probe can answer `tester_error` when a click missed the control, and a group whose probes are all tester errors is reported as `tester_error`.
- **Verified smoke runs** (`2026-12-17_160143` … `_161150`, five 1-player runs, 118 calls, $0.122663) proved the dead probe, the fit probe, and the same-twice probe; the first parcels smoke (`_160410`) found the plain boxes but the checker's replay missed the Retry click, which led to recording per-action timing gaps and a 1.3 s final wait. The second parcels smoke (`_161150`) confirmed the bug with the checker.
- **Two bench attempts were aborted while tuning the oracles** (`2026-12-17_161413`, `_162621`) and one completed play-click run on earlier code (`_161807`, 16 found / 1 confirmed — a phone tap at y=590 that was below the Retry button, i.e. a tester miss) was superseded by `_162857`; the Mac shut down during the fair-brake verification of `_165147`, so its 4 notes were all marked `not_reproduced` by a closed browser and the run was repeated as `_222643`. The superseded runs are kept in `_/runs/` and counted in the Day 5 totals below.
- **Cost of all Day 5 runs** (including smokes, aborted and superseded runs that wrote a `problems.json`): 2,460 calls, 5,906,488 tokens, $2.453911. The two aborted attempts (`_161413`, `_162621`) did not write `problems.json` and their cost is not in that total.

## The time machine itself works

All five parents build from `git archive` in seconds and serve locally; the buggy states are real (see both media files). The bench can be re-run any time with the commands above and the committed `_/bench-day5.sh` pattern (never committed; lives in `_/`).
