# Topheavy — swarm run `2026-12-17_140703`

Game: <https://topheavy.mulualem.com> (our own 3D sled game: stack boxes, tie ropes, steer downhill).  
Goal sent to every player (default): **"play this game like a new player and try to reach its first win or level end"**.  
Featured run: `2026-12-17_140703` — 5 players at once, **255 s** wall clock, **2/5 reached the First Hill level end**, **2 joined problems** from 2 clips.

![Keyboard-only player on the rope-tying puzzle: "Tie ropes 1/2", drag hook to hook](../media/topheavy-keyboard.png)

*`keyboard-only`, step 8: the rope puzzle says "Drag hook to hook · Tap or pull to untie"; Tab/Enter show no focus or response.*

![Impatient player on the First Hill results screen: NICE!, 4/8 delivered, 1 star, +40 coins](../media/topheavy-firsthill.png)

*`impatient`, step 31: reached the First Hill level-end screen (4/8 delivered, 1 star) and answered `done`.*

## Run numbers

| Metric | Value |
|---|---|
| URL | `https://topheavy.mulualem.com` |
| Goal | `play this game like a new player and try to reach its first win or level end` |
| Players | 5 (`first-timer`, `impatient`, `phone`, `keyboard-only`, `breaker`) |
| Finished (model said `done`) | **2/5** (`impatient`, `breaker`) |
| Steps / model calls | 176 steps / 177 calls (176 step calls + 1 join call) |
| Joined problems / clips | 2 problems / 2 clips |
| Cost shown by API | **$0.132625** |
| Tokens | 233,864 |
| Wall clock | 255 s |
| Model time | avg 2,624 ms, slowest 9,251 ms (`impatient` step 30) |
| Model returned by Nexus `auto` | `deepseek-v4p1-flash-1214-ultrafast` |
| Retries | 1 transient `fetch failed` retry (`phone` step 21) — recovered |

## Players

| Player | Viewport | Finished? | Steps | Stop reason | Problems | Cost | Slowest call |
|---|---|---|---|---|---|---|---|
| `first-timer` | 1280×800 | no | 40 | step limit (40) | 1 | $0.030879 | 6,187 ms (step 25) |
| `impatient` | 1280×800 | **yes** | 31 | done | 0 | $0.024163 | 9,251 ms (step 30) |
| `phone` | 390×844 touch | no | 40 | step limit (40) | 0 | $0.031630 | 4,681 ms (step 3) |
| `keyboard-only` | 1280×800 | no | 40 | step limit (40) | 1 | $0.025351 | 7,147 ms (step 2) |
| `breaker` | 1280×800 | **yes** | 25 | done | 0 | $0.019965 | 7,206 ms (step 24) |

## Joined problems (2)

Clips and full per-step screenshots live in the local run directory `_/runs/2026-12-17_140703/` (gitignored).

### 1. Cart does not respond to drag

- **Kind:** confusing · **Players hit:** 1 (`first-timer`)
- **Steps to repeat:**
  - `first-timer` step 25: click (700,760) → click (900,500) → drag (640,620)→(650,300) → drag (630,620)→(780,560) → drag (660,620)→(640,400)
  - Clicking and dragging on the cart and road produced no visible movement or steering.
- **Note:** "clicking and dragging on the cart and road produced no visible movement or steering" @ *center bottom cart and road*
- **Clip:** `players/first-timer/clips/step-25-confusing.mp4` · **Screenshot:** `players/first-timer/step-25.png`

### 2. Rope puzzle unusable with keyboard only

- **Kind:** confusing · **Players hit:** 1 (`keyboard-only`)
- **Steps to repeat:**
  - `keyboard-only` step 8: `Tab` → `Tab` → `Enter` → wait 1000 ms → wait 1000 ms
  - No visible focus indicator or response; the puzzle asks to drag hook to hook.
- **Note:** "No visible focus indicator or response to Tab/Enter; instructions ask to drag hook to hook which may not work with keyboard only" @ *rope-tying puzzle and bottom buttons*
- **Clip:** `players/keyboard-only/clips/step-08-confusing.mp4` · **Screenshot:** `players/keyboard-only/step-08.png`

## Second Topheavy run (`2026-12-17_141631`)

Same game, same default goal, same 5 characters, run later on 17 Dec: **0/5 finished**, 190 steps, 191 calls, 2 joined problems, $0.180524, 282,434 tokens, 287 s, avg 3,138 ms, slowest 8,512 ms, 6 retries (all recovered).

| Player | Finished? | Steps | Stop reason | Problems | Cost |
|---|---|---|---|---|---|
| `first-timer` | no | 40 | time limit (4 min) | 0 | $0.031556 |
| `impatient` | no | 40 | step limit (40) | 0 | $0.031678 |
| `phone` | no | 40 | step limit (40) | 1 | $0.049604 |
| `keyboard-only` | no | 37 | time limit (4 min) | 2 | $0.039112 |
| `breaker` | no | 33 | time limit (4 min) | 0 | $0.028028 |

Joined problems:

1. **Keyboard focus/activation broken on main menu** (stuck, `keyboard-only`): Tab then Enter on the main menu shows no focus indicator and does not start the game (2 notes, 2 clips: `players/keyboard-only/clips/step-19-stuck.mp4`, `step-23-stuck.mp4`).
2. **Rope drag does not untie rope** (stuck, `phone`): drag from the rope at (85,470) to (340,515); the rope stays tied and the counter still shows 2/2 tie ropes. Clip `players/phone/clips/step-17-stuck.mp4`.
