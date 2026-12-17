# Tablecloth Trick — swarm run `2026-12-17_141124`

Game: <https://tablecloth.mulualem.com> (our own WebGPU game: pull the tablecloth fast and keep the dishes standing).  
Goal sent to every player: **"play the first 3 tables"**.  
Featured run: `2026-12-17_141124` — 5 players at once, **278 s** wall clock, **1/5 finished**, **7 joined problems** from 7 clips.

![Keyboard-only player on Level 1: "Drag the cloth towards you, fast" — no keyboard way to drag](../media/tablecloth-keyboard.png)

*`keyboard-only`, step 11: the game asks for a fast mouse drag; Tab, Enter, Space and ArrowDown change nothing.*

![First-timer player on the Level 3 results screen after playing the first three tables](../media/tablecloth-win.png)

*`first-timer`, step 32: reached the Level 3 results screen ("Sloppy", 8/8 standing) and answered `done`.*

## Run numbers

| Metric | Value |
|---|---|
| URL | `https://tablecloth.mulualem.com` |
| Goal | `play the first 3 tables` |
| Players | 5 (`first-timer`, `impatient`, `phone`, `keyboard-only`, `breaker`) |
| Finished (model said `done`) | **1/5** |
| Steps / model calls | 178 steps / 179 calls (178 step calls + 1 join call) |
| Joined problems / clips | 7 problems / 7 clips (4 s each, 3 s before the step) |
| Cost shown by API | **$0.122532** |
| Tokens | 227,574 |
| Wall clock | 278 s |
| Model time | avg 4,123 ms, slowest 27,620 ms (`first-timer` step 29) |
| Model returned by Nexus `auto` | `deepseek-v4p1-flash-1214-ultrafast` |
| Retries | 14 transient `fetch failed` retries across 4 players; 2 more on the join call — all recovered |

## Players

| Player | Viewport | Finished? | Steps | Stop reason | Problems | Cost | Slowest call |
|---|---|---|---|---|---|---|---|
| `first-timer` | 1280×800 | **yes** | 32 | done | 1 | $0.027070 | 27,620 ms (step 29) |
| `impatient` | 1280×800 | no (gave up) | 33 | gave up after 3 failed tries | 1 | $0.021506 | 16,128 ms (step 31) |
| `phone` | 390×844 touch | no | 40 | step limit (40) | 1 | $0.023384 | 7,889 ms (step 36) |
| `keyboard-only` | 1280×800 | no | 40 | step limit (40) | 4 | $0.026826 | 25,306 ms (step 36) |
| `breaker` | 1280×800 | no | 33 | time limit (4 min) | 0 | $0.018686 | 16,183 ms (step 29) |

## Joined problems (7)

Clips and full per-step screenshots live in the local run directory `_/runs/2026-12-17_141124/` (gitignored; paths below are relative to it). The two screenshots chosen for the repo are in `docs/media/`.

### 1. ArrowDown presses don't visibly move the tablecloth; the instruction asks for a fast mouse drag but only keyboard keys are available

- **Kind:** stuck · **Players hit:** 1 (`keyboard-only`)
- **Steps to repeat:**
  - `keyboard-only` step 33: `Space` → `ArrowDown` → `ArrowDown` → `ArrowDown` → `ArrowDown`
  - Tablecloth does not visibly move; the bottom prompt still asks for a fast mouse drag.
- **Note:** "ArrowDown presses don't visibly move the tablecloth; the instruction asks for a fast mouse drag but only keyboard keys are available" @ *table with green-checkered cloth, bottom drag prompt*
- **Clip:** `players/keyboard-only/clips/step-33-stuck.mp4` · **Screenshot:** `players/keyboard-only/step-33.png`

### 2. Dragging the tablecloth onto the table had no effect; cloth stayed on the floor

- **Kind:** stuck · **Players hit:** 1 (`first-timer`)
- **Steps to repeat:**
  - `first-timer` step 6: click Play (640,576) → drag (640,500)→(640,760) → click (640,200) → click (1074,632) → drag (420,600)→(360,250)
  - Cloth stayed on the floor, table stayed bare.
- **Note:** "Dragging the tablecloth onto the table had no effect; cloth stayed on the floor" @ *checkered cloth on floor and wooden table*
- **Clip:** `players/first-timer/clips/step-06-stuck.mp4` · **Screenshot:** `players/first-timer/step-06.png`

### 3. Gave up after 3 failed tries (repeating click)

- **Kind:** stuck · **Players hit:** 1 (`impatient`)
- **Steps to repeat:**
  - `impatient` step 33: wait 300 ms → click (640,756) → wait 300 ms → wait 300 ms → click (640,754)
  - Nothing changed; the impatient rule fired: "gave up after 3 failed tries (repeating click)".
- **Source:** character rule (not a model note) · **Clip:** `players/impatient/clips/step-33-stuck.mp4` · **Screenshot:** `players/impatient/step-33.png`

### 4. Level 1 requires a mouse drag ('Drag the cloth towards you, fast'); Tab, Enter, Space and ArrowDown produced no change and there is no keyboard way to drag the cloth.

- **Kind:** stuck · **Players hit:** 1 (`keyboard-only`)
- **Steps to repeat:**
  - `keyboard-only` step 11: `Enter` → `Space` → `Tab` → `Enter` → `ArrowDown`
  - No change; the level prompt only accepts a drag.
- **Note:** "Level 1 requires a mouse drag ('Drag the cloth towards you, fast'); Tab, Enter, Space and ArrowDown produced no change and there is no keyboard way to drag the cloth." @ *center table / bottom instruction banner*
- **Clip:** `players/keyboard-only/clips/step-11-stuck.mp4` · **Screenshot:** `players/keyboard-only/step-11.png`

### 5. Pressing Enter multiple times on the menu did not start the game; menu still shown

- **Kind:** stuck · **Players hit:** 1 (`keyboard-only`)
- **Steps to repeat:**
  - `keyboard-only` step 7: `Enter` → `Tab` → `Enter` → `Enter` → `Enter`
  - Main menu still shown.
- **Note:** "Pressing Enter multiple times on the menu did not start the game; menu still shown" @ *center Play button*
- **Clip:** `players/keyboard-only/clips/step-07-stuck.mp4` · **Screenshot:** `players/keyboard-only/step-07.png`

### 6. Pressing Enter repeatedly did nothing on the highlighted Resume button

- **Kind:** stuck · **Players hit:** 1 (`keyboard-only`)
- **Steps to repeat:**
  - `keyboard-only` step 15: `ArrowDown` → `Escape` → `Enter` → `Enter` → `Enter`
  - Paused menu stays open even though Resume looks highlighted.
- **Note:** "Pressing Enter repeatedly did nothing on the highlighted Resume button" @ *Paused menu center*
- **Clip:** `players/keyboard-only/clips/step-15-stuck.mp4` · **Screenshot:** `players/keyboard-only/step-15.png`

### 7. Screen stays on 'Get ready...' banner after ~7.5s of waiting; countdown/level never starts

- **Kind:** stuck · **Players hit:** 1 (`phone`)
- **Steps to repeat:**
  - `phone` step 9: wait 1500 ms → wait 1000 ms → wait 1500 ms → wait 1500 ms → wait 2000 ms
  - "Get ready..." banner stays up; the level never starts on the phone viewport.
- **Note:** "Screen stays on 'Get ready...' banner after ~7.5s of waiting; countdown/level never starts" @ *top-center banner and table area*
- **Clip:** `players/phone/clips/step-09-stuck.mp4` · **Screenshot:** `players/phone/step-09.png`

## Other Tablecloth runs (same goal, same 5 characters)

| Run | Finished | Problems | Steps | Cost | Tokens | Time | Notes |
|---|---|---|---|---|---|---|---|
| `2026-12-17_140113` | 2/5 | 1 | 148 | $0.147269 | 208,569 | 168 s | First swarm run; 19 unparseable model outputs (512-token cap); 1 retry |
| `2026-12-17_140415` | 3/5 | 2 | 122 | $0.096795 | 159,614 | 155 s | `max_tokens` raised; 0 retries |
| `2026-12-17_141124` | **1/5** | **7** | 178 | $0.122532 | 227,574 | 278 s | Featured run above; slowest call 27.6 s; 14 retries + 2 join retries |

Joined problems from the earlier runs:

- `2026-12-17_140113` — **1. Waiting does not advance past stuck screen** (stuck, `impatient`): click (640,576) then wait 300 ms three times; nothing changes and the rule gives up. Clip `players/impatient/clips/step-05-stuck.mp4`.
- `2026-12-17_140415` — **1. Loading screen stalls on 'Warming up GPU pipelines...'** (slow, `impatient`): click center, wait 300 ms 3–5 times; progress bar stays nearly full (4 notes, 4 clips). **2. No visible keyboard focus indicator on main menu** (confusing, `keyboard-only`): Tab then Enter leaves the menu unchanged. Clip `players/keyboard-only/clips/step-03-confusing.mp4`.
