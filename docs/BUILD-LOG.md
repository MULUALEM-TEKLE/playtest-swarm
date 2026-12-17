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
