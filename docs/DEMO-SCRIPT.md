# 2-minute demo video script

**Recording:** screen capture of this Mac (QuickTime or `Cmd+Shift+5`), 1920×1080, microphone on. The owner narrates live in his own voice — read the lines in your own words if they feel stiff; the times are the target. Total **2:00**.

**Before you hit record (do these first, one browser at a time):**

1. `cd /Users/xar/orca/projects/playtest-swarm`
2. For the live wall shot, either use the recorded still `docs/media/live.png` / `live-day4.png`, or run a fresh wall in a terminal: `pnpm swarm https://topheavy.mulualem.com --players 10 --live` and record the `LIVE WALL: http://127.0.0.1:<port>` page in a second browser window (1920×1080). Close the browser and stop the terminal command when the shot is done.
3. Have these open in tabs, in this order: the live wall page (or `docs/media/live.png`), a run's `report.html` (from the newest `_/runs/<time>/report.html`, or `docs/media/report.png` as fallback), `docs/BENCH.md` with `docs/media/bench-movecue.gif` and `docs/media/bench-parcels.png`, and `docs/index.html`.
4. Keep every browser muted (`--mute-audio`); record no game sound. Close every browser and server when finished.

---

## Shot list and spoken lines

### 0:00–0:10 · Cold open: the live wall

**On screen:** the live wall at 1920×1080, 10–20 tiles of AI players playing Topheavy at once — names, screens, last thought in one line. Let it move. No title card needed.

**Say:**
> This is Playtest Swarm.
> Paste a web game link, and a swarm of AI players plays it at the same time.
> Each tile is one player with its own character: a first-timer, an impatient player, a phone player, keyboard-only, a breaker.

### 0:10–0:35 · The live wall in action

**On screen:** stay on the live wall. Point at the step counter, the last-thought line, the "PLAYTEST SWARM" header with players / elapsed / done / problems noted. If a red PROBLEM flash happens, catch it.

**Say:**
> Each player takes a screenshot, sends it to Fireworks Nexus, gets back one action, and does it.
> Ten players run at once. Twenty run in two rounds of ten.
> Every player has a different way of breaking the game.
> When a player notes a problem, the tile flashes red and keeps the screenshot and a four-second clip.

### 0:35–1:00 · The report

**On screen:** switch to `report.html` (or `docs/media/report.png`). Scroll slowly: the header counts ("3 found, 2 confirmed"), the top confirmed problem cards with a clip, the verification ledger, the player wall.

**Say:**
> When the run ends, one model call joins the notes that describe the same problem.
> Then a fresh checker player re-tests every single problem in a new browser.
> It marks each one: confirmed, not reproduced, or tester error.
> Only confirmed problems go into the top five.
> So the report never overclaims. You see what was found, and what failed to reproduce.

### 1:00–1:25 · The bench: before and after

**On screen:** `docs/BENCH.md` results table, then the GIF `docs/media/bench-movecue.gif` (top: old build with the Move cue clipped at 3440×1080; bottom: fix commit with the cue inside the edge).

**Say:**
> How do we know it finds real bugs?
> We rebuilt our own sled game, Top Heavy, from just before five bugs we had fixed by hand.
> We let the swarm play each old build, with no hint about the bug.
> On day four it found zero of five.
> So we added general oracles: expect and check, dead input, same twice, edge fit, console errors.
> On day five it found one of five, confirmed by a fresh checker.
> Four are still missed. We show them anyway.
> This one is the Move cue under the screen edge at 3440 by 1080. We still miss it.

### 1:25–1:45 · The parcel bug it did find

**On screen:** `docs/media/bench-parcels.png` — ride 1 on top with textured parcels, ride 2 on the bottom with plain brown boxes. Then cut to the confirmed card in the report if you have it open.

**Say:**
> This is the one it found.
> After you press Retry, the parcels lose their skins. Ride two is plain brown boxes.
> Six players noticed it on their own.
> The same-twice oracle compared the first ride with the second ride.
> The join call grouped their notes.
> And the checker replayed both rides and confirmed it.
> That is a real bug, found by a general rule that knows nothing about this game.

### 1:45–2:00 · Nexus line and close

**On screen:** `docs/index.html` judges page, top section with the hero wall and the four big numbers (1 of 5, $0.024 per player, 0.72 calls per second, 3.6 min). Slow zoom or just hold.

**Say:**
> My favorite feature about Fireworks Nexus is the auto model setting.
> I never picked a model. Nexus routed every call to open models like deepseek-v4p1-flash-1214-ultrafast, reported cost and tokens on every response, and the same endpoint took both the screenshot steps and the text-only join call.
> A ten-player run costs about twenty cents and finishes in five to seven minutes.
> All the code was written through Nexus.
> One link in, one honest report out.

---

## Timing cheat sheet

| Time | Shot | File / window |
|---|---|---|
| 0:00–0:10 | Live wall, cold open | `--live` wall or `docs/media/live.png` |
| 0:10–0:35 | Live wall details | same |
| 0:35–1:00 | Report page | newest `_/runs/<time>/report.html` or `docs/media/report.png` |
| 1:00–1:25 | Bench table + Move cue GIF | `docs/BENCH.md`, `docs/media/bench-movecue.gif` |
| 1:25–1:45 | Parcel bug found | `docs/media/bench-parcels.png` |
| 1:45–2:00 | Judges page + close | `docs/index.html` |

## Notes

- **Numbers to keep straight:** bench found **1 of 5** real bugs (1 confirmed) on Day 5; **0 of 5** on Day 4; Day 6 added the in-play fit probe and re-ran two rows, score unchanged. Live control: Day 5 raised 4 notes and 1 false confirmation; Day 6 raised 3 notes and 0 confirmed.
- **Say "AI players" and "AI checker"** at least once — the testers are models, not people.
- **No game audio.** Browsers are muted with `--mute-audio`; only the owner's voice is on the track.
- **If you need to cut for time,** trim the live-wall middle (0:10–0:35) to 15 seconds; keep the bench before/after and the parcel bug intact.
