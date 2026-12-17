#!/usr/bin/env node
// Playtest Swarm — many AI players with different characters play a web game at once.
// Usage: pnpm swarm <url> [--players N] [--goal "..."]

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync, existsSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { startLiveServer } from './live.mjs';
import { buildReport } from './report.mjs';

// Keep Playwright browsers inside this folder (never install outside it).
const localBrowsers = resolve('.playwright-browsers');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(localBrowsers)) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = localBrowsers;
}
const { chromium } = await import('playwright');

const API_BASE = process.env.FIREWORKS_BASE_URL || 'https://api.fireworks.ai/inference/v1';
const MODEL = process.env.FIREWORKS_MODEL || 'auto';
const MAX_STEPS = 40;
const PLAYER_TIME_MS = 4 * 60 * 1000;
const MAX_TOKENS = 3000;
const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const PHONE_VIEWPORT = { width: 390, height: 844 };
const WIDE_VIEWPORT = { width: 3440, height: 1080 };
const viewportOf = (char) => (char.phone ? PHONE_VIEWPORT : char.wide ? WIDE_VIEWPORT : DESKTOP_VIEWPORT);
const MAX_PLAYERS = 20;
const MAX_VERIFY_STEPS = 15;
const VERIFY_TIME_MS = 3 * 60 * 1000;
const VERIFY_CONCURRENCY = 5;

// Oracles (Day 5): general probes that make sense for any web game.
const DEAD_WAIT_MS = 1500; // how long a click gets to change the screen
const PIXEL_CHANGE_MIN_FRAC = 0.0006; // < 0.06% of 160x100 cells changed = no visible change
const FIT_SHAPES = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1080 },
  { width: 3440, height: 1080 },
];
const RESTART_RE = /retry|next|again|restart|replay|new game|next level|continue/i;
// Day 6: in-play fit probe at wide (>=2560 px) and narrow (<=430 px) viewports, at steps 3, 10 and 20.
// A cut-off item seen at two probe steps becomes a note; the checker replays the actions and re-runs it.
const IN_PLAY_FIT_STEPS = new Set([3, 10, 20]);
const isWideOrNarrow = (vp) => vp.width <= 430 || vp.width >= 2560;

const DEFAULT_GOAL = 'play this game like a new player and try to reach its first win or level end';

const CHARACTERS = [
  {
    id: 'first-timer',
    label: 'First-timer',
    goalSuffix: 'You have never seen this game before.',
    style:
      'First time seeing this game. Reads nothing: no instructions, no tutorial text, no HUD labels. ' +
      'Looks only at the picture and clicks whatever looks clickable or fun.',
    extra:
      'Prefer click/tap actions. If a click changes nothing, try another thing that looks clickable. ' +
      'Do not look for help or read long text.',
    waitMs: 700,
  },
  {
    id: 'impatient',
    label: 'Impatient',
    goalSuffix: 'You want it done as fast as possible.',
    style:
      'Hates waiting. Acts fast with short waits and fast drags. Gives up after 3 failed tries.',
    extra:
      'Use short waits (<=300ms) and fast drags (duration <=200). ' +
      'If the same action does not change anything 3 tries in a row, stop trying and answer done with note "gave up".',
    waitMs: 150,
  },
  {
    id: 'phone',
    label: 'Phone player',
    goalSuffix: 'You are playing on a phone, touch only.',
    style:
      'Playing on a phone (390x844 screen), touch only. No mouse, no keyboard. ' +
      'Taps and swipes/drags with one finger.',
    extra:
      'Use only drag (touch swipe) or click (tap). Never use key actions. ' +
      'Coordinates are in 390x844 screenshot pixels. Swipe smoothly (duration 300-600ms) so the game registers the gesture.',
    waitMs: 700,
    phone: true,
  },
  {
    id: 'keyboard-only',
    label: 'Keyboard-only',
    goalSuffix: 'You have no mouse and no touch screen.',
    style:
      'Has no mouse or touch. Only uses the keyboard: Tab, Shift+Tab, Enter, Space, Arrow keys, Escape.',
    extra:
      'Use ONLY key actions (or wait/done). Navigate with Tab, activate with Enter or Space, move with Arrow keys. ' +
      'Never click or drag. The page/canvas is focused for you before step 1. ' +
      'If a key does nothing, try another key (e.g. Tab to a control, then Enter) before calling it a problem. ' +
      'A key that moves nothing because everything is already at the edge or nothing can move is NOT a problem.',
    waitMs: 700,
    keyboardOnly: true,
  },
  {
    id: 'breaker',
    label: 'Breaker',
    goalSuffix: 'You try to break the game while playing it.',
    style:
      'Tries odd input to break the game: double clicks, drags off-screen, pause and resume, resizing the window.',
    extra:
      'Be curious and rough: try double clicks, drags that go past the screen edge, pause/resume keys. ' +
      'Expect the window to be resized. Report anything that breaks or looks wrong as a problem.',
    waitMs: 500,
    breaker: true,
  },
];

function parseArgs(argv) {
  const out = { url: null, goal: DEFAULT_GOAL, players: 5, live: false, wide: false, maxSteps: MAX_STEPS };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--goal' && argv[i + 1]) out.goal = argv[++i];
    else if (argv[i] === '--players' && argv[i + 1]) {
      const n = parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n >= 1) out.players = Math.min(n, MAX_PLAYERS);
    } else if (argv[i] === '--max-steps' && argv[i + 1]) {
      const n = parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n >= 1) out.maxSteps = Math.min(n, MAX_STEPS);
    } else if (argv[i] === '--live') out.live = true;
    else if (argv[i] === '--wide') out.wide = true;
    else if (!out.url) out.url = argv[i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.url) {
  console.error('Usage: pnpm swarm <url> [--players N] [--goal "..."] [--live]');
  process.exit(1);
}

// Read the Fireworks API key from the macOS Keychain at run time (child process).
// Never print, log, or write it anywhere.
function readApiKey() {
  const candidates = [
    ['find-generic-password', '-s', 'fireworks-api-key', '-w'],
    ['find-generic-password', '-s', 'FireworksAI', '-a', 'fireworks-api-key', '-w'],
    ['find-generic-password', '-s', 'FireworksAI', '-w'],
  ];
  for (const a of candidates) {
    try {
      const key = execFileSync('security', a, { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
      if (key) return key;
    } catch {
      // try next candidate
    }
  }
  throw new Error('Could not read Fireworks API key from Keychain (service fireworks-api-key)');
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(
    d.getMinutes(),
  )}${p(d.getSeconds())}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Build the player roster: cycle through the 5 characters, disambiguate repeats.
function buildRoster(n, wide = false) {
  const roster = [];
  const counts = new Map();
  for (let i = 0; i < n; i++) {
    const char = CHARACTERS[i % CHARACTERS.length];
    const c = (counts.get(char.id) || 0) + 1;
    counts.set(char.id, c);
    roster.push({
      ...char,
      id: c > 1 ? `${char.id}-${c}` : char.id,
      index: i,
    });
  }
  if (wide) {
    // One extra player on a very wide screen (3440x1080, 32:9) for layout checks.
    roster.push({
      ...CHARACTERS[0],
      id: 'wide',
      label: 'Wide screen',
      wide: true,
      goalSuffix: 'You are playing on a very wide 3440x1080 monitor (32:9).',
      index: n,
    });
  }
  return roster;
}

const roster = buildRoster(args.players, args.wide);

const startedAt = Date.now();
const runDir = resolve('_', 'runs', stamp());
mkdirSync(runDir, { recursive: true });
const logPath = join(runDir, 'log.txt');
const joinLogPath = join(runDir, 'join.log');
const resultPath = join(runDir, 'result.md');
const problemsPath = join(runDir, 'problems.json');

const rel = (p) => relative(runDir, p);
let live = null;

function logLine(line) {
  appendFileSync(logPath, line + '\n');
  console.log(line);
}

function makePlayerLog(pdir) {
  const lp = join(pdir, 'log.txt');
  return (line) => {
    appendFileSync(lp, line + '\n');
  };
}

// ---------- model ----------

function extractJson(text) {
  if (!text) return null;
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

const PARSE_REMINDER =
  'Your last reply was not valid JSON or had no usable action. Reply with ONLY one JSON object, no prose, no markdown, no code fences. ' +
  'Example: {"action":"click","x":640,"y":576} or {"action":"key","key":"ArrowLeft"} or {"action":"wait","ms":800}. ' +
  'Include the optional "problem" object only if this step really shows a problem.';

async function callModel(apiKey, { system, userContent, maxTokens = MAX_TOKENS, reminder = '', timeoutMs = 60_000 }) {
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: userContent },
  ];
  if (reminder) messages.push({ role: 'user', content: reminder });
  const body = {
    model: MODEL,
    messages,
    max_tokens: maxTokens,
  };
  const t0 = performance.now();
  const res = await fetch(`${API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  const ms = Math.round(performance.now() - t0);
  if (!res.ok) {
    throw new Error(`Model API ${res.status}: ${text.slice(0, 300)}`);
  }
  const json = JSON.parse(text);
  const content = json.choices?.[0]?.message?.content ?? '';
  const usage = json.usage || {};
  return {
    ms,
    content,
    model: json.model || MODEL,
    promptTokens: usage.prompt_tokens,
    completionTokens: usage.completion_tokens,
    totalTokens: usage.total_tokens,
    cost: typeof usage.cost === 'number' ? usage.cost : null,
  };
}

// Retry network errors (up to 2 extra tries) and empty/invalid JSON answers
// (up to 2 extra tries with a short reminder of the JSON format).
// Returns { ok, res, parsed, value, parseFailed, error, attempts, parseAttempts }.
async function callStructured(apiKey, { system, userContent, parse, onLog, deadline = 0 }) {
  const parseAttempts = 3; // first try + up to 2 reminder retries
  let reminder = '';
  let lastRes = null;
  let lastParsed = null;
  let lastErr = null;
  const pastDeadline = () => deadline && Date.now() >= deadline;
  for (let attempt = 0; attempt < parseAttempts; attempt++) {
    if (pastDeadline()) {
      lastErr = lastErr || new Error('player deadline reached');
      break;
    }
    if (attempt > 0) {
      retryStats.parseRetries++;
      await sleep(350);
    }
    let res = null;
    let netOk = false;
    for (let net = 0; net < 3; net++) {
      if (pastDeadline()) {
        lastErr = lastErr || new Error('player deadline reached');
        break;
      }
      if (net > 0) {
        retryStats.networkRetries++;
        await sleep(net === 1 ? 1200 : 3000);
      }
      try {
        const remaining = deadline ? Math.max(5_000, Math.min(60_000, deadline - Date.now())) : 60_000;
        res = await callModel(apiKey, { system, userContent, maxTokens: MAX_TOKENS, reminder, timeoutMs: remaining });
        netOk = true;
        break;
      } catch (e) {
        lastErr = e;
        try {
          onLog?.(`network_retry attempt=${net + 1} error=${JSON.stringify(String(e).slice(0, 200))}`);
        } catch {
          // ignore log errors
        }
      }
    }
    if (!netOk) {
      retryStats.networkFailures++;
      return { ok: false, error: lastErr, res: null, parsed: null, value: null, parseFailed: false, attempts: attempt + 1 };
    }
    lastRes = res;
    const parsed = extractJson(res.content);
    lastParsed = parsed;
    const value = parse(parsed, res.content);
    if (value) {
      return { ok: true, res, parsed, value, attempts: attempt + 1, parseAttempts: attempt + 1 };
    }
    try {
      const raw = String(res.content || '').replace(/\s+/g, ' ').slice(0, 120);
      onLog?.(
        `parse_retry attempt=${attempt + 1} error=${JSON.stringify(
          raw ? `invalid/empty output: ${raw}` : 'empty content',
        )}`,
      );
    } catch {
      // ignore log errors
    }
    reminder = PARSE_REMINDER;
  }
  retryStats.parseFailures++;
  return { ok: false, res: lastRes, parsed: lastParsed, value: null, parseFailed: true, error: null, attempts: parseAttempts };
}

// ---------- shared run stats (model calls happen in parallel) ----------

const calls = []; // {kind, player, step, ms, cost, tokens, model, at}
const errors = [];
const noteList = []; // all problem notes across players
const playerResults = [];
const retryStats = {
  stepCalls: 0,
  verifyCalls: 0,
  joinCalls: 0,
  oracleCalls: 0,
  parseRetries: 0,
  parseFailures: 0,
  networkRetries: 0,
  networkFailures: 0,
};

function recordCall(kind, player, step, result) {
  const entry = {
    kind,
    player,
    step,
    ms: result.ms,
    cost: result.cost,
    tokens: result.totalTokens ?? 0,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    model: result.model,
  };
  calls.push(entry);
  return entry;
}

function totals() {
  const totalCost = calls.reduce((a, c) => a + (typeof c.cost === 'number' ? c.cost : 0), 0);
  const costShown = calls.some((c) => typeof c.cost === 'number');
  const totalTokens = calls.reduce((a, c) => a + (c.tokens || 0), 0);
  const times = calls.map((c) => c.ms);
  const slowest = calls.length
    ? calls.reduce((a, b) => (b.ms > a.ms ? b : a), calls[0])
    : null;
  const avg = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;
  return { totalCost, costShown, totalTokens, slowest, avg, callCount: calls.length };
}

// ---------- prompt + parsing ----------

function buildSystemPrompt(char, goal, viewport) {
  return `You are an AI playtest player playing a web game from a screenshot (${viewport.width}x${viewport.height} pixels).
Character: ${char.label}
Style: ${char.style}
Goal: ${goal}. ${char.goalSuffix}
${char.extra}

Before each action, write ONE short expectation of what your action will do in "expect" (for example "the run starts", "the sled turns left", "nothing should move").
From step 2 on you are also shown the PREVIOUS screenshot (before your last action) and the CURRENT screenshot (after it), together with your previous action and your previous expectation. Compare them and add "check":
- "met": the expectation happened (even if it took a moment).
- "not_met": the expectation did not happen.
- "surprise": something visible changed that you did not expect.
Add "check_note": one short sentence saying why (optional when "met").
If your last action caused TWO different effects (for example a menu or button was activated AND the game world also moved or changed at the same time), add "double_effect": {"what":"short description","where":"screen area"}. A single game action with a chain of gameplay results (one drag steers the sled, the sled hits rocks, boxes fall) is ONE effect, not two.

Look at the screenshot and choose ONE next action. Reply with ONLY one JSON object, no prose, no markdown:
- {"check":"met","check_note":"the run started","expect":"the run starts","action":"click","x":640,"y":576}
- {"expect":"the sled turns left","action":"drag","x1":300,"y1":500,"x2":900,"y2":500,"duration":500}
- {"expect":"the menu opens","action":"key","key":"Space"}
- {"expect":"nothing should move","action":"wait","ms":1000}
- {"expect":"the level is complete","action":"done","note":"why the goal is complete"}
Coordinates are in screenshot pixels from the top-left.
If this step shows a problem, add "problem": {"kind":"stuck|broken|confusing|slow","what":"short description","where":"screen area or element"}. Report a problem when something broke or froze, when the game ignored an input that should have worked, when you had to repeat yourself with no progress, or when you could not tell what to do. Omit "problem" when the step went fine.
Input facts: an action that changes nothing is not always a problem. In a grid or puzzle game, pressing an arrow key when pieces are already against that edge, or tapping something that cannot move, is a normal no-op ("nothing could move"), not "the game did not react". Only report input as ignored when there was a legal move or an obvious control and nothing happened. If nothing could move, choose a different action and do not report a problem.
Use done only when the goal is actually complete. Reply with the JSON object immediately and keep reasoning brief.`;
}

function userText(history, prev) {
  let s = history.length ? `Previous actions:\n${history.slice(-5).join('\n')}\n\n` : '';
  if (prev && prev.expect) {
    s += `Your last action: ${JSON.stringify(prev.action)} — your expectation was: ${JSON.stringify(prev.expect)}.\n`;
    s += 'The PREVIOUS screenshot is before that action; the CURRENT screenshot is after it. Compare them and give "check" (met / not_met / surprise) for that expectation.\n';
  }
  s += 'Write your next short "expect" and choose the one next action. Reply with only the JSON object.';
  return s;
}

function normalizeProblem(p) {
  if (!p || typeof p !== 'object') return null;
  let raw = String(p.kind ?? '').toLowerCase().trim();
  let kind = 'confusing';
  if (/stuck|block|trapped|no progress/.test(raw)) kind = 'stuck';
  else if (/broken|bug|crash|error|glitch/.test(raw)) kind = 'broken';
  else if (/slow|lag|delay|freeze/.test(raw)) kind = 'slow';
  else if (/confus|unclear|don'?t know|not sure/.test(raw)) kind = 'confusing';
  else if (['stuck', 'broken', 'confusing', 'slow'].includes(raw)) kind = raw;
  const what = String(p.what ?? p.description ?? '').trim().slice(0, 300);
  const where = String(p.where ?? p.location ?? '').trim().slice(0, 200);
  if (!what && !where) return null;
  return { kind, what: what || '(no description)', where: where || '(unspecified)' };
}

const KEY_ALIASES = {
  space: 'Space',
  spacebar: 'Space',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  arrowup: 'ArrowUp',
  arrowdown: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  arrowright: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  'shift+tab': 'Shift+Tab',
};

function normalizeKey(raw) {
  const k = String(raw ?? '').trim();
  if (!k) return null;
  const low = k.toLowerCase();
  if (KEY_ALIASES[low]) return KEY_ALIASES[low];
  if (low.length === 1) return low;
  if (/^[a-z0-9]+(\+[a-z0-9]+)+$/i.test(low)) {
    return low
      .split('+')
      .map((p) => (p.length === 1 ? p : p[0].toUpperCase() + p.slice(1)))
      .join('+');
  }
  return k[0].toUpperCase() + k.slice(1);
}

function normalizeAction(obj, viewport, char) {
  if (!obj || typeof obj !== 'object') return null;
  const raw = String(obj.action ?? obj.type ?? obj.name ?? '').toLowerCase().trim();
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v));
  const lo = char.breaker ? -400 : 0;
  const clamp = (v, hi) => Math.min(hi + (char.breaker ? 400 : 0), Math.max(lo, v));
  if (raw === 'click' || raw === 'tap') {
    const x = num(obj.x ?? obj.x1);
    const y = num(obj.y ?? obj.y1);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return {
      action: 'click',
      x: Math.round(clamp(x, viewport.width)),
      y: Math.round(clamp(y, viewport.height)),
    };
  }
  if (raw === 'drag' || raw === 'pull' || raw === 'swipe') {
    const x1 = num(obj.x1 ?? obj.fromX ?? obj.x);
    const y1 = num(obj.y1 ?? obj.fromY ?? obj.y);
    const x2 = num(obj.x2 ?? obj.toX ?? obj.x);
    const y2 = num(obj.y2 ?? obj.toY ?? obj.y);
    const duration = clamp(num(obj.duration ?? obj.durationMs ?? 400) || 400, 50, 3000);
    if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
    return {
      action: 'drag',
      x1: Math.round(clamp(x1, viewport.width)),
      y1: Math.round(clamp(y1, viewport.height)),
      x2: Math.round(clamp(x2, viewport.width)),
      y2: Math.round(clamp(y2, viewport.height)),
      duration: Math.round(duration),
    };
  }
  if (raw === 'key' || raw === 'press' || raw === 'keypress') {
    const key = normalizeKey(obj.key ?? obj.value ?? '');
    if (!key) return null;
    return { action: 'key', key };
  }
  if (raw === 'wait' || raw === 'sleep') {
    const ms = Math.min(5000, Math.max(0, Math.round(num(obj.ms ?? obj.duration ?? 1000) || 1000)));
    return { action: 'wait', ms };
  }
  if (raw === 'done' || raw === 'finish' || raw === 'complete') {
    return { action: 'done', note: typeof obj.note === 'string' ? obj.note.slice(0, 300) : '' };
  }
  return null;
}

// Character rules applied to the chosen action before execution.
function shapeAction(char, action, step) {
  const notes = [];
  if (char.keyboardOnly && (action.action === 'click' || action.action === 'drag')) {
    notes.push(`coerced=${action.action}->key:Tab`);
    return { action: { action: 'key', key: 'Tab' }, notes };
  }
  if (char.phone && action.action === 'key') {
    notes.push('coerced=key->wait');
    return { action: { action: 'wait', ms: 400 }, notes };
  }
  if (char.id === 'impatient') {
    if (action.action === 'wait' && action.ms > 300) {
      action = { ...action, ms: 300 };
      notes.push('fast=wait-clamped');
    }
    if (action.action === 'drag' && action.duration > 200) {
      action = { ...action, duration: 200 };
      notes.push('fast=drag-clamped');
    }
  }
  if (char.breaker) {
    const vp = viewportOf(char);
    if (action.action === 'click') {
      notes.push('odd=double-click');
    } else if (action.action === 'drag') {
      if (step % 2 === 0) {
        action = {
          ...action,
          x2: action.x2 >= vp.width / 2 ? vp.width + 250 : -250,
        };
        notes.push('odd=drag-offscreen');
      }
    }
  }
  return { action, notes };
}

function actionsSimilar(a, b) {
  if (!a || !b || a.action !== b.action) return false;
  if (a.action === 'click') return Math.abs(a.x - b.x) <= 8 && Math.abs(a.y - b.y) <= 8;
  if (a.action === 'drag')
    return (
      Math.abs(a.x1 - b.x1) <= 8 &&
      Math.abs(a.y1 - b.y1) <= 8 &&
      Math.abs(a.x2 - b.x2) <= 8 &&
      Math.abs(a.y2 - b.y2) <= 8
    );
  if (a.action === 'key') return a.key === b.key;
  if (a.action === 'wait') return true;
  return false;
}

// ---------- browser actions ----------

// Click/focus the game canvas once so keyboard input actually reaches the page.
async function focusCanvas(page, log) {
  try {
    const info = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      const el = c || document.body;
      if (el && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      try {
        el.focus?.();
      } catch {
        // ignore
      }
      try {
        window.focus?.();
      } catch {
        // ignore
      }
      return { tag: el?.tagName || 'none', active: document.activeElement?.tagName || 'none' };
    });
    let clicked = null;
    const canvas = page.locator('canvas').first();
    if ((await canvas.count()) > 0) {
      try {
        await canvas.click({ position: { x: 4, y: 4 }, timeout: 1500 });
        clicked = 'canvas@4,4';
      } catch {
        clicked = 'canvas-click-failed';
      }
    } else {
      try {
        await page.mouse.click(4, 4);
        clicked = 'body@4,4';
      } catch {
        clicked = 'body-click-failed';
      }
    }
    const out = { ...info, clicked };
    log?.(out);
    return out;
  } catch (e) {
    log?.({ error: String(e).slice(0, 120) });
    return null;
  }
}

function actionSummary(a) {
  if (!a) return '…';
  if (a.action === 'click') return `click ${a.x},${a.y}`;
  if (a.action === 'drag') return `drag ${a.x1},${a.y1} -> ${a.x2},${a.y2}`;
  if (a.action === 'key') return `key ${a.key}`;
  if (a.action === 'wait') return `wait ${a.ms}ms`;
  if (a.action === 'done') return `done: ${a.note || ''}`.slice(0, 90);
  return a.action;
}

async function touchSwipe(page, cdp, a) {
  const steps = 12;
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: a.x1, y: a.y1, id: 1 }],
  });
  const stepMs = a.duration / steps;
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        {
          x: a.x1 + (a.x2 - a.x1) * f,
          y: a.y1 + (a.y2 - a.y1) * f,
          id: 1,
        },
      ],
    });
    if (stepMs >= 5) await page.waitForTimeout(stepMs);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function executeAction(page, action, char, cdp, step) {
  const odd = [];
  if (action.action === 'click') {
    if (char.phone) {
      await page.touchscreen.tap(action.x, action.y);
    } else if (char.breaker) {
      await page.mouse.move(action.x, action.y);
      await page.mouse.click(action.x, action.y);
      await page.waitForTimeout(90);
      await page.mouse.click(action.x, action.y);
    } else {
      await page.mouse.move(action.x, action.y);
      await page.mouse.click(action.x, action.y);
    }
  } else if (action.action === 'drag') {
    if (char.phone) {
      await touchSwipe(page, cdp, action);
    } else {
      const steps = 15;
      await page.mouse.move(action.x1, action.y1);
      await page.mouse.down();
      const stepMs = action.duration / steps;
      for (let i = 1; i <= steps; i++) {
        const f = i / steps;
        await page.mouse.move(
          action.x1 + (action.x2 - action.x1) * f,
          action.y1 + (action.y2 - action.y1) * f,
        );
        if (stepMs >= 5) await page.waitForTimeout(stepMs);
      }
      await page.mouse.up();
    }
  } else if (action.action === 'key') {
    await page.keyboard.press(action.key);
  } else if (action.action === 'wait') {
    await page.waitForTimeout(action.ms);
  }
  // Breaker: pause and resume, then resize the window every 4th step.
  if (char.breaker && step % 4 === 0) {
    try {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await page.setViewportSize({ width: 1024, height: 640 });
      await page.waitForTimeout(300);
      await page.setViewportSize(viewportOf(char));
      await page.waitForTimeout(200);
      odd.push('pause-resume', 'resize');
    } catch (e) {
      odd.push('odd-failed:' + String(e).slice(0, 80));
    }
  }
  return odd;
}

// ---------- screenshots ----------

// One page must never have two screenshots queued at once: the live wall grabbed a
// frame every 0.5 s while the step loop took its own, and under 20 players Playwright's
// page.screenshot (which also waits for fonts) queued until it hit its 30 s timeout and
// killed the player at step 1. Every screenshot now goes through CDP on one serialized
// chain per page, with its own timeout and a retry; a failed shot never ends a player.
function makeCapturer(page, cdp) {
  let chain = Promise.resolve();
  let pending = 0;
  const send = async ({ format = 'png', quality, timeoutMs = 20_000 }) => {
    const req = cdp.send('Page.captureScreenshot', {
      format,
      ...(format === 'jpeg' && quality ? { quality } : {}),
      fromSurface: true,
      captureBeyondViewport: false,
    });
    let timer = null;
    try {
      const res = await Promise.race([
        req,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`screenshot timeout (${timeoutMs} ms)`)), timeoutMs);
        }),
      ]);
      return Buffer.from(res.data, 'base64');
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  return {
    busy: () => pending > 0,
    shot(opts = {}) {
      pending++;
      const run = chain.then(() => send(opts));
      chain = run.then(
        () => {
          pending--;
        },
        () => {
          pending--;
        },
      );
      return run;
    },
  };
}

async function shotWithRetry(capturer, opts, { tries = 2, waitMs = 800, onFail } = {}) {
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    try {
      return await capturer.shot(opts);
    } catch (e) {
      lastErr = e;
      try {
        onFail?.(e, i + 1);
      } catch {
        // ignore log errors
      }
      if (i < tries - 1) await sleep(waitMs);
    }
  }
  throw lastErr;
}

// ---------- oracle helpers (general probes, any web game) ----------

// Compare two PNG buffers inside the page (canvas 2d), downsampled to 96x60 cells.
async function pixelDiff(page, bufA, bufB) {
  if (!bufA || !bufB) return { changedFrac: 1, meanDiff: 255 };
  const a = `data:image/png;base64,${bufA.toString('base64')}`;
  const b = `data:image/png;base64,${bufB.toString('base64')}`;
  try {
    return await page.evaluate(async ([ua, ub]) => {
      const load = async (u) => {
        const img = new Image();
        img.src = u;
        await img.decode();
        const W = 160, H = 100;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, W, H);
        return ctx.getImageData(0, 0, W, H).data;
      };
      const da = await load(ua);
      const db = await load(ub);
      let changed = 0, sum = 0;
      const total = da.length / 4;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(
          Math.abs(da[i] - db[i]),
          Math.abs(da[i + 1] - db[i + 1]),
          Math.abs(da[i + 2] - db[i + 2]),
        );
        if (d > 24) changed++;
        sum += d;
      }
      return { changedFrac: changed / total, meanDiff: sum / total };
    }, [a, b]);
  } catch (e) {
    return { changedFrac: 1, meanDiff: 255, error: String(e).slice(0, 120) };
  }
}

// What sits under a click point: does it look like a control (button, link, pointer, or the game canvas)?
async function targetAt(page, x, y) {
  try {
    return await page.evaluate(([px, py]) => {
      const el = document.elementFromPoint(px, py);
      if (!el) return { tag: 'none', text: '', isControl: false, isCanvas: false };
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role') || '';
      let cs = {};
      try { cs = getComputedStyle(el); } catch { /* ignore */ }
      const text = (
        el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || ''
      ).replace(/\s+/g, ' ').trim().slice(0, 80);
      const isCanvas = tag === 'canvas';
      const isControl =
        ['button', 'a', 'input', 'select', 'textarea', 'summary', 'label'].includes(tag) ||
        /button|link|tab|menuitem|checkbox|switch/i.test(role) ||
        el.hasAttribute('onclick') ||
        cs.cursor === 'pointer';
      return { tag, role, text, id: el.id || '', cls: String(el.className || '').slice(0, 60), isControl, isCanvas };
    }, [x, y]);
  } catch {
    return { tag: 'none', text: '', isControl: false, isCanvas: false };
  }
}

// Edge and fit scan: DOM elements with text or controls that are cut off or outside the viewport.
async function domFitScan(page) {
  try {
    return await page.evaluate(() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const items = [];
      const seen = new Set();
      const all = document.querySelectorAll('body *');
      for (const el of all) {
        let cs;
        try { cs = getComputedStyle(el); } catch { continue; }
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.05) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute('role') || '';
        const ownText = [...el.childNodes]
          .filter((n) => n.nodeType === 3)
          .map((n) => n.textContent.trim())
          .join(' ')
          .trim();
        const isControl =
          ['button', 'a', 'input', 'select', 'textarea', 'summary', 'label'].includes(tag) ||
          /button|link|tab|menuitem|checkbox|switch/i.test(role);
        const text = (ownText || el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80);
        if (!text && !isControl) continue;
        let clip = { left: 0, top: 0, right: vw, bottom: vh };
        let a = el.parentElement;
        while (a) {
          let acs;
          try { acs = getComputedStyle(a); } catch { break; }
          const ov = acs.overflow + ' ' + acs.overflowX + ' ' + acs.overflowY;
          if (/(hidden|auto|scroll|clip)/.test(ov)) {
            const ar = a.getBoundingClientRect();
            clip.left = Math.max(clip.left, ar.left);
            clip.top = Math.max(clip.top, ar.top);
            clip.right = Math.min(clip.right, ar.right);
            clip.bottom = Math.min(clip.bottom, ar.bottom);
          }
          a = a.parentElement;
        }
        const outsideViewport = r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1;
        const clipped = r.left < clip.left - 1 || r.top < clip.top - 1 || r.right > clip.right + 1 || r.bottom > clip.bottom + 1;
        if (!outsideViewport && !clipped) continue;
        const intersects = r.right > -8 && r.left < vw + 8 && r.bottom > -8 && r.top < vh + 8;
        if (!intersects) continue;
        const visW = Math.max(0, Math.min(r.right, clip.right) - Math.max(r.left, clip.left));
        const visH = Math.max(0, Math.min(r.bottom, clip.bottom) - Math.max(r.top, clip.top));
        if (visW <= 0 || visH <= 0) continue;
        const key = `${tag}|${text}|${Math.round(r.left)},${Math.round(r.top)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({
          tag,
          role,
          text,
          isControl,
          rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
          clip: { x: Math.round(clip.left), y: Math.round(clip.top), w: Math.round(clip.right - clip.left), h: Math.round(clip.bottom - clip.top) },
          outsideViewport,
          clipped,
        });
        if (items.length >= 20) break;
      }
      return { vw, vh, items };
    });
  } catch (e) {
    return { vw: 0, vh: 0, items: [], error: String(e).slice(0, 120) };
  }
}

function normWords(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function textJaccard(a, b) {
  const A = new Set(normWords(a));
  const B = new Set(normWords(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

// Do two in-play cut-off observations describe the same item? (DOM text vs model text vs DOM text)
function fitItemSame(a, b) {
  const aw = normWords(a.text);
  const bw = normWords(b.text);
  if (aw.length && bw.length) {
    const A = new Set(aw);
    const B = new Set(bw);
    let inter = 0;
    for (const w of A) if (B.has(w)) inter++;
    const j = inter / (A.size + B.size - inter);
    if (j >= 0.5) return true;
    const ar = String(a.text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const br = String(b.text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (ar.length > 4 && br.length > 4 && (ar.includes(br) || br.includes(ar))) return true;
    return false;
  }
  // DOM items with no usable text: match by tag and position.
  if (a.domItem && b.domItem) {
    return (
      a.domItem.tag === b.domItem.tag &&
      Math.abs(a.domItem.rect.x - b.domItem.rect.x) <= 12 &&
      Math.abs(a.domItem.rect.y - b.domItem.rect.y) <= 12
    );
  }
  return false;
}

// Replay recorded actions on a fresh page (used by oracle checker probes).
// Entries may be plain actions or { action, gapMs } recorded from the player's timing.
async function replayActions(page, actions, char, cdp, { perActionMs = 500, maxTotalMs = 45_000 } = {}) {
  const list = (actions || []).slice(0, 32).map((entry) => {
    if (entry && entry.action && typeof entry.action === 'object') {
      return { a: entry.action, gap: typeof entry.gapMs === 'number' ? entry.gapMs : perActionMs };
    }
    return { a: entry, gap: perActionMs };
  });
  const totalGap = list.reduce((s, x) => s + Math.min(6000, Math.max(150, x.gap || 0)), 0);
  const scale = totalGap > maxTotalMs ? maxTotalMs / totalGap : 1;
  for (let i = 0; i < list.length; i++) {
    const { a, gap } = list[i];
    try {
      await executeAction(page, a, char, cdp, 1);
    } catch {
      // keep going; the probe decides from what the screen shows
    }
    const base = Math.min(6000, Math.max(150, gap || 0)) * scale;
    const wait = Math.round(i === list.length - 1 ? Math.max(1300, base) : base);
    await page.waitForTimeout(wait);
  }
}

// ---------- one player ----------

async function runPlayer(browser, apiKey, char) {
  const pdir = join(runDir, 'players', char.id);
  mkdirSync(pdir, { recursive: true });
  const videoDir = join(pdir, 'raw-video');
  mkdirSync(videoDir, { recursive: true });
  const plog = makePlayerLog(pdir);
  const browserLogPath = join(pdir, 'browser.log');
  const blog = (line) => appendFileSync(browserLogPath, line + '\n');

  const viewport = viewportOf(char);
  const result = {
    id: char.id,
    character: char.label,
    viewport,
    finished: false,
    gaveUp: false,
    steps: 0,
    stopReason: '',
    finalNote: '',
    problems: [],
    errors: [],
    modelTimes: [],
    cost: 0,
    costShown: false,
    tokens: 0,
    slowestCall: null,
    durationS: 0,
    video: null,
    videoStartAt: null,
    videoEndAt: null,
    finalScreenshot: null,
    lastScreenshot: null,
    lastThought: '',
    focus: null,
    oracleStats: {
      expectations: 0,
      met: 0,
      not_met: 0,
      surprise: 0,
      dead_inputs: 0,
      repeat_press_controls: 0,
      presses_needing_2plus: 0,
      double_effects: 0,
      same_twice_checks: 0,
      same_twice_notes: 0,
      in_play_fit_probes: 0,
      in_play_fit_notes: 0,
      console_errors: 0,
    },
  };

  let context = null;
  let video = null;
  let page = null;
  let cdp = null;
  let capturer = null;
  let liveTimer = null;
  let lastShotPath = null;
  const playerStart = Date.now();
  const history = [];
  const actionLog = [];
  let currentStep = 0;
  const consoleSeen = new Map();
  const oracleStats = result.oracleStats;
  const pushOracleNote = (note) => {
    noteList.push(note);
    result.problems.push(note);
    live?.pushProblem(char.id, note.what.slice(0, 90));
    const line = `player=${char.id} step=${note.step} oracle_note=${JSON.stringify({ source: note.source, what: note.what, where: note.where })}`;
    plog(line);
    logLine(line);
  };
  const cloneActions = (log) => log.map((e) => ({ action: e.action, gapMs: e.gapMs }));
  const noteConsole = (kindTag, what, where) => {
    const sig = `${kindTag}|${what}`.slice(0, 260);
    if (consoleSeen.has(sig)) return;
    consoleSeen.set(sig, currentStep || 1);
    oracleStats.console_errors++;
    pushOracleNote({
      id: `${char.id}-c${consoleSeen.size}`,
      player: char.id,
      character: char.label,
      step: currentStep || 1,
      kind: 'broken',
      what: `${kindTag}: ${String(what).slice(0, 260)}`,
      where: where || kindTag,
      at: Date.now(),
      screenshot: lastShotPath ? rel(lastShotPath) : null,
      clip: null,
      actions_before: [...history.slice(-5)],
      source: 'oracle:console',
      replay_actions: cloneActions(actionLog),
      oracle: {
        type: 'console',
        errorKind: kindTag,
        message: String(what).slice(0, 300),
        where: where || kindTag,
        viewport: { width: viewport.width, height: viewport.height },
      },
    });
  };

  try {
    context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      hasTouch: !!char.phone,
      isMobile: !!char.phone,
      recordVideo: { dir: videoDir, size: viewport },
      permissions: [],
    });
    page = await context.newPage();
    video = page.video();
    page.on('console', (m) => {
      blog(`[console.${m.type()}] ${m.text().slice(0, 500)}`);
      if (m.type() === 'error') noteConsole('console.error', m.text().slice(0, 300));
    });
    page.on('pageerror', (e) => {
      blog(`[pageerror] ${String(e).slice(0, 500)}`);
      noteConsole('pageerror', String(e).slice(0, 300));
    });
    page.on('requestfailed', (r) => {
      const u = r.url();
      if (/favicon\.ico/.test(u)) return;
      const err = r.failure()?.errorText || 'failed';
      blog(`[requestfailed] ${u} ${err}`);
      noteConsole('requestfailed', `${r.method()} ${u} — ${err}`, u);
    });
    page.on('response', (r) => {
      if (r.status() < 400) return;
      const u = r.url();
      if (/favicon\.ico/.test(u)) return;
      blog(`[http ${r.status()}] ${u}`);
      noteConsole(`http${r.status()}`, `HTTP ${r.status()} for ${u}`, u);
    });
    cdp = await context.newCDPSession(page);
    capturer = makeCapturer(page, cdp);

    result.videoStartAt = Date.now();
    await page.goto(args.url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForTimeout(2500);

    if (char.keyboardOnly) {
      const f = await focusCanvas(page, (info) => {
        const line = `player=${char.id} focus=${JSON.stringify(info)}`;
        plog(line);
        logLine(line);
      });
      if (f) result.focus = f;
    }

    if (live) {
      live.pushStatus(char.id, 'playing');
      const grab = async () => {
        if (capturer.busy() || !page || page.isClosed()) return;
        try {
          const buf = await capturer.shot({ format: 'jpeg', quality: 50, timeoutMs: 8000 });
          live.pushFrame(char.id, buf);
        } catch {
          // ignore frame capture errors; the step loop keeps its own screenshot
        }
      };
      grab();
      liveTimer = setInterval(grab, 500);
    }

    const gpu = await page.evaluate(async () => {
      if (!navigator.gpu) return { ok: false, why: 'navigator.gpu missing' };
      try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) return { ok: false, why: 'no GPU adapter' };
        const info = adapter.info || {};
        return { ok: true, vendor: info.vendor || '', architecture: info.architecture || '' };
      } catch (e) {
        return { ok: false, why: String(e) };
      }
    });
    plog(`player=${char.id} url=${args.url} viewport=${viewport.width}x${viewport.height} webgpu=${JSON.stringify(gpu)}`);

    const system = buildSystemPrompt(char, args.goal, viewport);
    const seenProblems = new Set();
    let prevAction = null;
    let consecutiveFailed = 0;
    let consecutiveNetworkFailures = 0;
    const deadline = playerStart + PLAYER_TIME_MS;
    // Oracle state
    let prevStepShot = null; // PNG buffer of the screenshot before the last action
    let prevExpect = null; // { expect, action, replayBefore, step }
    let expectStreak = { key: '', count: 0, action: null, firstStep: 0 };
    let pendingCanvasDead = null;
    const pressMap = new Map();
    const rides = [{ shots: [] }]; // screenshots per play of a level (ride 0 = first play)
    let rideIndex = 0;
    let rideChecks = 0;
    let lastActionEndAt = 0;
    const inPlayFit = {
      eligible: isWideOrNarrow(viewport),
      seen: [], // { text, domItem, model, steps: [], noted }
    };

    for (let step = 1; step <= args.maxSteps; step++) {
      currentStep = step;
      if (Date.now() >= deadline) {
        result.stopReason = 'time limit (4 min)';
        break;
      }
      const stepAt = Date.now();
      const shotName = `step-${String(step).padStart(2, '0')}.png`;
      const shotPath = join(pdir, shotName);
      let shot;
      try {
        shot = await shotWithRetry(capturer, { format: 'png', timeoutMs: 20_000 }, {
          tries: 2,
          onFail: (e, n) => {
            const msg = `player=${char.id} step=${step} screenshot_retry attempt=${n} error=${JSON.stringify(String(e).slice(0, 120))}`;
            plog(msg);
            logLine(msg);
          },
        });
      } catch (e) {
        const errStr = String(e).slice(0, 140);
        const msg = `player=${char.id} step=${step} screenshot_failed error=${JSON.stringify(errStr)}`;
        plog(msg);
        logLine(msg);
        result.errors.push(`step ${step}: screenshot failed: ${errStr}`);
        await sleep(1200);
        continue;
      }
      writeFileSync(shotPath, shot);
      lastShotPath = shotPath;
      result.lastScreenshot = rel(shotPath);
      for (const n of result.problems) if (!n.screenshot) n.screenshot = rel(shotPath);
      const dataUrl = `data:image/png;base64,${shot.toString('base64')}`;
      const prevDataUrl = prevStepShot ? `data:image/png;base64,${prevStepShot.toString('base64')}` : null;

      // ---- Day 6: in-play fit probe (wide/narrow players only, at steps 3, 10 and 20) ----
      // DOM scan of visible text/controls cut off or outside the viewport + model check on this
      // step's screenshot. A cut-off item seen at two probe steps becomes a note (oracle:fit).
      if (inPlayFit.eligible && IN_PLAY_FIT_STEPS.has(step) && Date.now() < deadline) {
        try {
          const label = `${viewport.width}x${viewport.height}`;
          oracleStats.in_play_fit_probes++;
          const scan = await domFitScan(page);
          const observations = scan.items.slice(0, 8).map((item) => ({
            kind: 'dom',
            text: item.text || '',
            domItem: item,
          }));
          retryStats.oracleCalls++;
          const fitOut = await callStructured(apiKey, {
            system: FIT_SYSTEM,
            userContent: [
              {
                type: 'text',
                text: `Screenshot of the web game during play at ${label} (step ${step}). List anything cut off at the edges. Reply with only the JSON object.`,
              },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
            parse: (parsed) => {
              if (!parsed || typeof parsed !== 'object') return null;
              const arr = Array.isArray(parsed.cut_off) ? parsed.cut_off : Array.isArray(parsed.items) ? parsed.items : null;
              if (!arr) return parsed.none === true ? { cutOff: [] } : null;
              const cutOff = arr
                .map((x) =>
                  typeof x === 'string'
                    ? { what: x, where: '' }
                    : { what: String(x?.what || x?.description || ''), where: String(x?.where || '') },
                )
                .filter((x) => x.what)
                .slice(0, 6);
              return { cutOff };
            },
            onLog: (msg) => plog(`player=${char.id} step=${step} in_play_fit ${msg}`),
            deadline,
          });
          if (fitOut.ok) {
            recordCall('oracle', char.id, step, fitOut.res);
            result.modelTimes.push(fitOut.res.ms);
            result.tokens += fitOut.res.totalTokens || 0;
            if (fitOut.res.cost !== null) {
              result.costShown = true;
              result.cost += fitOut.res.cost;
            }
            for (const mi of fitOut.value.cutOff) {
              observations.push({ kind: 'model', text: mi.what, what: mi.what, where: mi.where });
            }
          }
          const stepHits = [];
          for (const obs of observations) {
            let entry = inPlayFit.seen.find((e) => fitItemSame(e, obs));
            if (!entry) {
              entry = { text: obs.text, domItem: obs.domItem || null, model: null, steps: [], noted: false };
              inPlayFit.seen.push(entry);
            }
            if (obs.domItem && !entry.domItem) entry.domItem = obs.domItem;
            if (obs.kind === 'model' && !entry.model) entry.model = { what: obs.what, where: obs.where };
            if (!entry.steps.includes(step)) entry.steps.push(step);
            stepHits.push(entry);
          }
          for (const entry of stepHits) {
            if (entry.noted || entry.steps.length < 2) continue;
            entry.noted = true;
            oracleStats.in_play_fit_notes++;
            const d = entry.domItem;
            const seenStr = entry.steps.join(' and ');
            const whatText = d
              ? `Edge fit during play (${label}): ${d.isControl ? 'control' : 'text'} "${String(d.text || d.tag).slice(0, 60)}" is ${
                  d.outsideViewport ? 'outside the viewport' : 'cut off'
                }${d.clipped ? ' (clipped by container)' : ''} (seen at steps ${seenStr})`
              : `Edge fit during play (${label}): model sees cut-off: ${String(entry.model?.what || entry.text).slice(0, 120)} (seen at steps ${seenStr})`;
            const whereText = d
              ? `screen ${label}, step ${step}, ${d.tag} at ${d.rect.x},${d.rect.y} size ${d.rect.w}x${d.rect.h}`
              : `screen ${label}, step ${step}${entry.model?.where ? `, ${entry.model.where}` : ''}`;
            pushOracleNote({
              id: `${char.id}-s${step}-fit`,
              player: char.id,
              character: char.label,
              step,
              kind: 'broken',
              what: whatText,
              where: whereText,
              at: stepAt,
              screenshot: rel(shotPath),
              clip: null,
              actions_before: [...history.slice(-5)],
              source: 'oracle:fit',
              replay_actions: cloneActions(actionLog),
              oracle: {
                type: 'fit',
                shape: label,
                viewport: { width: viewport.width, height: viewport.height },
                evidence: d ? 'dom' : 'model',
                in_play: true,
                step,
                seen_steps: [...entry.steps],
                dom_item: d || undefined,
                what: d ? String(d.text || d.tag) : String(entry.model?.what || entry.text),
                where: d ? '' : String(entry.model?.where || ''),
              },
            });
          }
          plog(
            `player=${char.id} step=${step} in_play_fit shape=${label} dom_items=${scan.items.length} model_cut_off=${
              fitOut.ok ? fitOut.value.cutOff.length : 'n/a'
            } seen=${inPlayFit.seen.length}`,
          );
        } catch {
          // the probe must never end a player
        }
      }

      // Same-twice probe: in a 2nd (or later) play of a level, compare this moment with the
      // most similar moment of the first play and ask the model if the game objects look the same.
      if (rideIndex === 1 && rides[1].shots.length < 1 && !rides[1].noted && rides[0].shots.length > 0 && Date.now() < deadline) {
        try {
          let best = null;
          for (const s of rides[0].shots) {
            const d = await pixelDiff(page, s.buf, shot);
            if (!best || d.meanDiff < best.meanDiff) best = { ...s, meanDiff: d.meanDiff };
          }
          if (best && best.meanDiff < 30) {
            retryStats.oracleCalls++;
            const judge = await callStructured(apiKey, {
              system:
                'You compare two screenshots of the same web game from a first play and a second play of the same level. ' +
                'Ignore expected progress (score, number of items, position along the track) and ignore weather or particle motion. ' +
                'Look only at how the same game objects look (colours, textures, parts present). ' +
                'A visible change in how the objects look (different colours, missing textures or parts) is a problem. ' +
                'If the two screenshots are not the same moment at all, answer same=true with what_changed="different moment". ' +
                'Reply with ONLY one JSON object, no prose, no markdown: {"same":true|false,"what_changed":"short description"}',
              userContent: [
                {
                  type: 'text',
                  text: `Screenshot 1 is an earlier play (step ${best.step}); screenshot 2 is the same kind of moment in a later play (step ${step}). Do the same game objects look the same?`,
                },
                { type: 'image_url', image_url: { url: `data:image/png;base64,${best.buf.toString('base64')}` } },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
              parse: (parsed) =>
                parsed && typeof parsed.same === 'boolean'
                  ? { same: parsed.same, whatChanged: String(parsed.what_changed || parsed.what || '').slice(0, 240) }
                  : null,
              onLog: (msg) => plog(`player=${char.id} step=${step} same_twice ${msg}`),
              deadline,
            });
            if (judge.ok) {
              recordCall('oracle', char.id, step, judge.res);
              result.modelTimes.push(judge.res.ms);
              result.tokens += judge.res.totalTokens || 0;
              if (judge.res.cost !== null) {
                result.costShown = true;
                result.cost += judge.res.cost;
              }
              oracleStats.same_twice_checks++;
              const jv = judge.value;
              plog(`player=${char.id} step=${step} same_twice same=${jv.same} what=${JSON.stringify(jv.whatChanged)}`);
              if (jv.same === false) {
                oracleStats.same_twice_notes++;
                rides[rideIndex].noted = true;
                pushOracleNote({
                  id: `${char.id}-s${step}-same`,
                  player: char.id,
                  character: char.label,
                  step,
                  kind: 'broken',
                  what: `Same moment looks different on a later play: ${jv.whatChanged || 'game objects changed'}`,
                  where: `replay: step ${best.step} vs step ${step}`,
                  at: stepAt,
                  screenshot: rel(shotPath),
                  clip: null,
                  actions_before: [...history.slice(-5)],
                  source: 'oracle:same',
                  replay_actions: cloneActions(actionLog),
                  oracle: {
                    type: 'same',
                    ride1_actions: best.actionsBefore.map((e) => ({ action: e.action, gapMs: e.gapMs })),
                    ride2_actions: cloneActions(actionLog),
                    what_changed: jv.whatChanged || '',
                    viewport: { width: viewport.width, height: viewport.height },
                  },
                });
              }
            }
          }
        } catch {
          // probe must never end a player
        }
      }
      rides[rideIndex].shots.push({ step, buf: shot, actionsBefore: cloneActions(actionLog) });

      result.steps = step;
      retryStats.stepCalls++;
      const userContent = [];
      userContent.push({ type: 'text', text: userText(history, prevExpect) });
      if (prevDataUrl && prevExpect) {
        userContent.push({ type: 'text', text: 'PREVIOUS screenshot (before your last action):' });
        userContent.push({ type: 'image_url', image_url: { url: prevDataUrl } });
        userContent.push({ type: 'text', text: 'CURRENT screenshot (after your last action):' });
      }
      userContent.push({ type: 'image_url', image_url: { url: dataUrl } });
      const out = await callStructured(apiKey, {
        system,
        userContent,
        parse: (parsed) => {
          const a = normalizeAction(parsed, viewport, char);
          if (!a) return null;
          const chk = String(parsed?.check ?? '').toLowerCase().replace(/[\s-]+/g, '_');
          const check = /^(met|not_met|surprise)$/.test(chk) ? chk : null;
          let de = null;
          if (parsed?.double_effect && typeof parsed.double_effect === 'object') {
            const what = String(parsed.double_effect.what || parsed.double_effect.description || '').trim().slice(0, 240);
            const where = String(parsed.double_effect.where || '').trim().slice(0, 160);
            if (what || where) de = { what: what || 'one input caused two effects', where };
          }
          return {
            action: a,
            prob: normalizeProblem(parsed?.problem),
            expect: String(parsed?.expect ?? '').trim().slice(0, 160),
            check,
            checkNote: String(parsed?.check_note ?? parsed?.check_reason ?? '').trim().slice(0, 200),
            doubleEffect: de,
          };
        },
        onLog: (msg) => {
          const line = `player=${char.id} step=${step} ${msg}`;
          plog(line);
          logLine(line);
        },
        deadline,
      });

      if (!out.ok) {
        if (out.parseFailed) {
          const msg = `player=${char.id} step=${step} parse_failed_after=3 fallback=wait`;
          plog(msg);
          logLine(msg);
          live?.pushStep(char.id, step);
          live?.pushThought(char.id, 'invalid model output x3 -> wait');
          result.lastThought = 'invalid model output x3 -> wait';
          await sleep(700);
          continue;
        }
        // Network failure after retries: wait and keep playing (never end a player on one bad answer).
        consecutiveNetworkFailures++;
        const errStr = String(out.error).slice(0, 160);
        const msg = `player=${char.id} step=${step} network_failed_after_retries=${consecutiveNetworkFailures} error=${JSON.stringify(
          errStr,
        )}`;
        plog(msg);
        logLine(msg);
        result.errors.push(`step ${step}: network error: ${errStr}`);
        errors.push(`${char.id} step ${step}: ${errStr}`);
        live?.pushStep(char.id, step);
        live?.pushThought(char.id, 'network error -> wait');
        result.lastThought = 'network error -> wait';
        if (consecutiveNetworkFailures >= 6) {
          result.stopReason = 'network down (6 failed steps): ' + errStr;
          break;
        }
        await sleep(1200);
        continue;
      }
      consecutiveNetworkFailures = 0;

      const modelRes = out.res;
      if (out.parseAttempts > 1) {
        const msg = `player=${char.id} step=${step} parse_recovered_after=${out.parseAttempts}`;
        plog(msg);
        logLine(msg);
      }
      recordCall('step', char.id, step, modelRes);
      result.modelTimes.push(modelRes.ms);
      result.tokens += modelRes.totalTokens || 0;
      if (modelRes.cost !== null) {
        result.costShown = true;
        result.cost += modelRes.cost;
      }
      if (!result.slowestCall || modelRes.ms > result.slowestCall.ms) {
        result.slowestCall = { ms: modelRes.ms, step, kind: 'step' };
      }

      let action = out.value.action;
      const prob = out.value.prob;
      live?.pushStep(char.id, step);

      // ---- Oracle 1: expect, then check (compared with the previous screenshot) ----
      const checkVal = out.value.check;
      const checkNote = out.value.checkNote || '';
      const expectVal = out.value.expect || '';
      if (prevExpect && prevExpect.expect && checkVal) {
        oracleStats.expectations++;
        if (checkVal === 'met') {
          oracleStats.met++;
          expectStreak = { key: '', count: 0, action: null, expect: '' };
        } else {
          if (checkVal === 'not_met') oracleStats.not_met++;
          else oracleStats.surprise++;
          const key = `${prevExpect.expect} ${checkNote}`.trim();
          const sameAsStreak =
            expectStreak.count > 0 &&
            (textJaccard(expectStreak.key, key) >= 0.4 ||
              (expectStreak.expect === prevExpect.expect && actionsSimilar(expectStreak.action, prevExpect.action)));
          if (sameAsStreak) expectStreak.count++;
          else expectStreak = { key, count: 1, action: prevExpect.action, expect: prevExpect.expect };
          if (expectStreak.count >= 2) {
            pushOracleNote({
              id: `${char.id}-s${step}-expect`,
              player: char.id,
              character: char.label,
              step,
              kind: 'broken',
              what: `Expectation ${checkVal === 'not_met' ? 'not met' : 'surprise'} twice in a row: ${
                prevExpect.expect
              }${checkNote ? ` (${checkNote})` : ''}`,
              where: actionSummary(prevExpect.action),
              at: stepAt,
              screenshot: rel(shotPath),
              clip: null,
              actions_before: [...history.slice(-5)],
              source: 'oracle:expect',
              replay_actions: prevExpect.replayBefore.map((e) => ({ action: e.action, gapMs: e.gapMs })),
              oracle: {
                type: 'expect',
                expectation: prevExpect.expect,
                check: checkVal,
                check_note: checkNote,
                action: prevExpect.action,
                viewport: { width: viewport.width, height: viewport.height },
              },
            });
            expectStreak.count = 0;
          }
        }
      }

      // ---- Oracle 2: dead input candidate on the game canvas (needs the model's check) ----
      if (pendingCanvasDead) {
        if (checkVal === 'not_met' || checkVal === 'surprise') {
          oracleStats.dead_inputs++;
          pendingCanvasDead.entry.notedDead = true;
          pushOracleNote({
            id: `${char.id}-s${pendingCanvasDead.step}-dead`,
            player: char.id,
            character: char.label,
            step: pendingCanvasDead.step,
            kind: 'broken',
            what: `Input had no effect: click at (${pendingCanvasDead.x},${pendingCanvasDead.y}) changed almost no pixels in 1.5 s`,
            where: `${pendingCanvasDead.x},${pendingCanvasDead.y} (${pendingCanvasDead.target.tag})`,
            at: stepAt,
            screenshot: rel(pendingCanvasDead.shotPath),
            clip: null,
            actions_before: [...history.slice(-5)],
            source: 'oracle:dead',
            replay_actions: [...pendingCanvasDead.replayBefore],
            oracle: {
              type: 'dead',
              action: pendingCanvasDead.action,
              x: pendingCanvasDead.x,
              y: pendingCanvasDead.y,
              target: pendingCanvasDead.target,
              viewport: { width: viewport.width, height: viewport.height },
            },
          });
        }
        pendingCanvasDead = null;
      }

      // ---- Oracle 3: double effect (one input caused two different effects) ----
      if (out.value.doubleEffect && prevExpect) {
        const de = out.value.doubleEffect;
        oracleStats.double_effects++;
        pushOracleNote({
          id: `${char.id}-s${step}-double`,
          player: char.id,
          character: char.label,
          step,
          kind: 'broken',
          what: `One input caused two different effects: ${de.what}`,
          where: de.where || actionSummary(prevExpect.action),
          at: stepAt,
          screenshot: rel(shotPath),
          clip: null,
          actions_before: [...history.slice(-5)],
          source: 'oracle:double',
          replay_actions: prevExpect.replayBefore.map((e) => ({ action: e.action, gapMs: e.gapMs })),
          oracle: {
            type: 'double',
            action: prevExpect.action,
            description: de.what,
            where: de.where,
            viewport: { width: viewport.width, height: viewport.height },
          },
        });
      }
      if (prob) {
        const key = `${prob.kind}|${prob.what.toLowerCase().replace(/\s+/g, ' ').trim()}`;
        if (!seenProblems.has(key)) {
          seenProblems.add(key);
          const note = {
            id: `${char.id}-s${step}`,
            player: char.id,
            character: char.label,
            step,
            kind: prob.kind,
            what: prob.what,
            where: prob.where,
            at: stepAt,
            screenshot: rel(shotPath),
            clip: null,
            actions_before: [...history.slice(-5)],
            source: 'model',
          };
          noteList.push(note);
          result.problems.push(note);
          live?.pushProblem(char.id, prob.what);
          result.lastThought = `PROBLEM: ${prob.what}`;
        } else {
          live?.pushThought(char.id, actionSummary(action));
          result.lastThought = actionSummary(action);
        }
      } else {
        live?.pushThought(char.id, actionSummary(action));
        result.lastThought = actionSummary(action);
      }

      const shaped = shapeAction(char, action, step);
      action = shaped.action;

      const tokensStr =
        modelRes.totalTokens !== undefined
          ? `${modelRes.promptTokens ?? '?'}in/${modelRes.completionTokens ?? '?'}out/${modelRes.totalTokens}total`
          : 'n/a';
      const costStr = modelRes.cost !== null ? ` cost=$${modelRes.cost.toFixed(6)}` : '';
      const probStr = prob ? ` problem=${JSON.stringify(prob)}` : '';
      const shapeStr = shaped.notes.length ? ` notes=${shaped.notes.join(',')}` : '';
      const line = `player=${char.id} step=${step} action=${JSON.stringify(action)} model_ms=${modelRes.ms} tokens=${tokensStr}${costStr} model=${modelRes.model}${probStr}${shapeStr}`;
      plog(line);
      logLine(line);

      // Impatient: gives up after 3 failed tries (repeating the same real action with no change).
      // Waits are not tries and do not count.
      if (char.id === 'impatient' && action.action !== 'wait') {
        const same = prevAction && actionsSimilar(prevAction, action);
        if (same) consecutiveFailed++;
        else consecutiveFailed = 0;
        if (consecutiveFailed >= 3) {
          result.gaveUp = true;
          result.stopReason = 'gave up after 3 failed tries';
          const where = action.action === 'click' ? `${action.x},${action.y}` : action.action;
          const note = {
            id: `${char.id}-s${step}-giveup`,
            player: char.id,
            character: char.label,
            step,
            kind: 'stuck',
            what: `Gave up after 3 failed tries (repeating ${action.action})`,
            where: String(where).slice(0, 200),
            at: stepAt,
            screenshot: rel(shotPath),
            clip: null,
            actions_before: [...history.slice(-5)],
            source: 'rule',
          };
          noteList.push(note);
          result.problems.push(note);
          plog(`player=${char.id} step=${step} gave_up_after=3 failed tries`);
          logLine(`player=${char.id} step=${step} gave_up_after=3 failed tries`);
          live?.pushProblem(char.id, 'gave up after 3 failed tries');
          result.lastThought = 'gave up after 3 failed tries';
          break;
        }
      }
      if (char.id !== 'impatient' || action.action !== 'wait') prevAction = action;
      history.push(
        `step ${step}: ${JSON.stringify(action)} | expect: ${expectVal || '(none)'} | check: ${checkVal || '(none)'}${
          checkNote ? ` (${checkNote})` : ''
        }`,
      );

      if (action.action === 'done') {
        const note = action.note || '';
        result.finalNote = note;
        result.lastThought = actionSummary(action);
        if (/gave up|give up|giving up|quit|stopped trying/i.test(note)) {
          result.gaveUp = true;
          result.finished = false;
          result.stopReason = 'gave up (model note)';
        } else {
          result.finished = true;
          result.stopReason = 'done';
        }
        break;
      }

      const replayBefore = cloneActions(actionLog);
      const nowT = Date.now();
      if (actionLog.length && lastActionEndAt && !actionLog[actionLog.length - 1].gapMs) {
        actionLog[actionLog.length - 1].gapMs = Math.min(6000, Math.max(200, nowT - lastActionEndAt));
      }
      actionLog.push({ action, gapMs: 0 });
      prevExpect = { expect: expectVal, action, replayBefore, step };
      prevStepShot = shot;

      let target = null;
      if (action.action === 'click') target = await targetAt(page, action.x, action.y);
      try {
        const odd = await executeAction(page, action, char, cdp, step);
        if (odd.length) {
          const oddLine = `player=${char.id} step=${step} odd=${odd.join(',')}`;
          plog(oddLine);
          logLine(oddLine);
        }
      } catch (e) {
        result.errors.push(`action failed: ${String(e).slice(0, 200)}`);
        plog(`player=${char.id} step=${step} action_error=${JSON.stringify(String(e).slice(0, 200))}`);
      }
      lastActionEndAt = Date.now();

      if (action.action === 'click') {
        // ---- Oracle 2: dead input probe (1.5 s after a click/tap) ----
        await page.waitForTimeout(Math.max(0, DEAD_WAIT_MS - char.waitMs));
        let shotAfter = null;
        try {
          shotAfter = await shotWithRetry(capturer, { format: 'png', timeoutMs: 15_000 }, { tries: 1 });
        } catch {
          // probe skipped
        }
        if (shotAfter && target) {
          const diff = await pixelDiff(page, shot, shotAfter);
          const dead = diff.changedFrac < PIXEL_CHANGE_MIN_FRAC;
          const ctrlKey = target.isControl
            ? `dom:${target.tag}:${(target.text || target.id || target.role || '').slice(0, 40)}`
            : target.isCanvas
            ? `canvas:${Math.round(action.x / 24)}:${Math.round(action.y / 24)}`
            : `point:${Math.round(action.x / 16)}:${Math.round(action.y / 16)}`;
          let entry = pressMap.get(ctrlKey);
          if (!entry) {
            entry = { presses: 0, deadBefore: false, notedDead: false, firstReplay: replayBefore, firstAction: action, target };
            pressMap.set(ctrlKey, entry);
          }
          entry.presses++;
          if (entry.presses >= 2) oracleStats.presses_needing_2plus++;
          if (entry.presses === 2) oracleStats.repeat_press_controls++;
          const looksButton = target.isControl || target.isCanvas;
          if (looksButton && dead) {
            entry.deadBefore = true;
            if (target.isControl) {
              oracleStats.dead_inputs++;
              entry.notedDead = true;
              pushOracleNote({
                id: `${char.id}-s${step}-dead`,
                player: char.id,
                character: char.label,
                step,
                kind: 'broken',
                what: `Input had no effect: click at (${action.x},${action.y}) changed almost no pixels in 1.5 s`,
                where: `${action.x},${action.y} (${target.tag}${target.text ? `: ${target.text}` : ''})`,
                at: stepAt,
                screenshot: rel(shotPath),
                clip: null,
                actions_before: [...history.slice(-5)],
                source: 'oracle:dead',
                replay_actions: replayBefore,
                oracle: {
                  type: 'dead',
                  action,
                  x: action.x,
                  y: action.y,
                  target,
                  viewport: { width: viewport.width, height: viewport.height },
                },
              });
            } else {
              pendingCanvasDead = { x: action.x, y: action.y, target, replayBefore, step, shotPath, action, entry };
            }
          } else if (entry.deadBefore && !dead && entry.presses >= 2 && !entry.notedDead) {
            entry.notedDead = true;
            oracleStats.dead_inputs++;
            pushOracleNote({
              id: `${char.id}-s${step}-repeat`,
              player: char.id,
              character: char.label,
              step,
              kind: 'broken',
              what: `Control needed 2+ presses: the same control (${action.x},${action.y}) did nothing on press 1 and worked on press ${entry.presses}`,
              where: `${action.x},${action.y} (${target.tag}${target.text ? `: ${target.text}` : ''})`,
              at: stepAt,
              screenshot: rel(shotPath),
              clip: null,
              actions_before: [...history.slice(-5)],
              source: 'oracle:repeat',
              replay_actions: entry.firstReplay.map((e) => ({ action: e.action, gapMs: e.gapMs })),
              oracle: {
                type: 'repeat',
                action: entry.firstAction,
                x: action.x,
                y: action.y,
                target,
                presses: entry.presses,
                viewport: { width: viewport.width, height: viewport.height },
              },
            });
          }
          plog(
            `player=${char.id} step=${step} dead_probe target=${JSON.stringify({ tag: target.tag, control: target.isControl, canvas: target.isCanvas, text: (target.text || '').slice(0, 40) })} changed_frac=${diff.changedFrac.toFixed(4)} dead=${dead}`,
          );
        }
        // ---- Oracle 5: a Retry/Next/Again control starts a new play of the level ----
        if (target && target.isControl && RESTART_RE.test(target.text || '')) {
          rideIndex++;
          rides.push({ shots: [] });
          const rl = `player=${char.id} step=${step} ride_start index=${rideIndex} control=${JSON.stringify((target.text || '').slice(0, 40))}`;
          plog(rl);
          logLine(rl);
        }
      } else {
        await page.waitForTimeout(char.waitMs);
      }
      if (Date.now() >= deadline) {
        result.stopReason = 'time limit (4 min)';
        break;
      }
    }

    if (!result.stopReason) {
      result.stopReason = result.steps >= args.maxSteps ? `step limit (${args.maxSteps})` : 'ended';
    }
  } catch (e) {
    result.errors.push(String(e).slice(0, 300));
    errors.push(`${char.id}: ${String(e).slice(0, 200)}`);
    result.stopReason = 'error: ' + String(e).slice(0, 200);
  } finally {
    result.videoEndAt = Date.now();
    if (liveTimer) {
      clearInterval(liveTimer);
      liveTimer = null;
    }
    result.finalScreenshot = lastShotPath ? rel(lastShotPath) : result.lastScreenshot;
    if (live) live.pushStatus(char.id, result.finished ? 'done' : result.gaveUp ? 'gave up' : 'stopped');
    try {
      if (context) await context.close();
    } catch {
      // ignore close errors
    }
    if (video) {
      try {
        const p = await video.path();
        if (p && existsSync(p)) {
          const dest = join(pdir, 'video.webm');
          try {
            renameSync(p, dest);
          } catch {
            // keep original path if rename fails
          }
          result.video = existsSync(dest) ? dest : p;
        }
      } catch {
        // no video
      }
    }
    try {
      if (existsSync(videoDir)) rmSync(videoDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
    result.durationS = Math.round((Date.now() - playerStart) / 1000);
  }

  return result;
}

// ---------- video clips ----------

let hasFfmpeg = false;
let hasFfprobe = false;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  hasFfmpeg = true;
} catch {
  hasFfmpeg = false;
}
try {
  execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
  hasFfprobe = true;
} catch {
  hasFfprobe = false;
}

function probeDuration(videoPath) {
  if (!hasFfprobe) return null;
  try {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath],
      { encoding: 'utf8', timeout: 20_000 },
    ).trim();
    const d = parseFloat(out);
    return Number.isFinite(d) ? d : null;
  } catch {
    return null;
  }
}

function cutClip(videoPath, startSec, durSec, outPath) {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-ss',
      String(Math.max(0, startSec).toFixed(2)),
      '-t',
      String(durSec.toFixed(2)),
      '-i',
      videoPath,
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outPath,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], timeout: 90_000 },
  );
}

function makeClips() {
  const notesWithClip = noteList.filter((n) => n.screenshot);
  if (!notesWithClip.length) return;
  const byPlayer = new Map();
  for (const n of notesWithClip) {
    if (!byPlayer.has(n.player)) byPlayer.set(n.player, []);
    byPlayer.get(n.player).push(n);
  }
  for (const [playerId, notes] of byPlayer) {
    const pr = playerResults.find((r) => r.id === playerId);
    const videoPath = pr?.video;
    if (!videoPath || !existsSync(videoPath)) {
      for (const n of notes) n.clip = null;
      continue;
    }
    const dur = probeDuration(videoPath);
    const videoEndAt = pr.videoEndAt || Date.now();
    const actualStart = dur ? videoEndAt - dur * 1000 : pr.videoStartAt || videoEndAt;
    const clipDir = join(runDir, 'players', playerId, 'clips');
    mkdirSync(clipDir, { recursive: true });
    for (const n of notes) {
      if (!hasFfmpeg) {
        n.clip = rel(videoPath);
        continue;
      }
      const startSec = Math.max(0, (n.at - actualStart) / 1000 - 3);
      const clipName = `step-${String(n.step).padStart(2, '0')}-${n.kind}.mp4`;
      const outPath = join(clipDir, clipName);
      try {
        cutClip(videoPath, startSec, 4, outPath);
        if (existsSync(outPath)) {
          n.clip = rel(outPath);
        } else {
          n.clip = null;
          errors.push(`${playerId} step ${n.step}: clip missing after ffmpeg`);
        }
      } catch (e) {
        n.clip = null;
        errors.push(`${playerId} step ${n.step}: clip failed: ${String(e).slice(0, 160)}`);
      }
    }
  }
}

// ---------- verify problems (fresh checker players) ----------

const VERIFY_SYSTEM_BASE = `You are a fresh verification checker for a web game. Another AI player reported a problem. Your job: follow their steps to try to reproduce it, then decide.
Rules:
- Reply with ONLY one JSON object per step, no prose, no markdown: {"action":"click","x":640,"y":576} or {"action":"drag","x1":300,"y1":500,"x2":900,"y2":500,"duration":500} or {"action":"key","key":"ArrowLeft"} or {"action":"wait","ms":800}.
- When you can decide, add "verdict" to the same JSON object: "confirmed" (you saw the problem happen as described), "not_reproduced" (you followed the steps and the game worked / the problem did not happen), or "tester_error" (the report was the tester's fault, not the game's).
- Also add "reason" (one short sentence) and "severity": "blocker" (cannot go on) | "major" (most players struggle) | "minor" (small annoyance).
- The page/canvas is focused for you before step 1.
- IMPORTANT: an action that changes nothing is not automatically a bug. In a grid or puzzle game, pressing an arrow key when pieces are already against that edge is a normal no-op ("nothing could move"), not "the game did not react". A report that a key did nothing because nothing could move, or because input never reached an unfocused page, is a "tester_error".
- Only "confirmed" when the game itself ignored a valid input, blocked progress, broke, or was genuinely confusing.
- Decide as soon as you have enough evidence; do not use more than 15 steps. If you cannot reproduce it after following the steps, answer "not_reproduced".
Reply with only the JSON object.`;

function buildVerifyPrompt(group) {
  const steps = (group.steps_to_repeat || []).slice(0, 6).map((s, i) => `${i + 1}. ${s}`);
  const notes = (group.notes || [])
    .slice(0, 6)
    .map((n) => `- ${n.player} step ${n.step}: ${n.what} @ ${n.where}`);
  return (
    VERIFY_SYSTEM_BASE +
    `\n\nReported problem to verify:\nTitle: ${group.title}\nKind: ${group.kind || 'problem'}\nClaimed severity: ${group.severity || 'unknown'}\nWhat they said:\n${notes.join('\n')}\nSteps to repeat:\n${steps.join('\n')}\n\nStart at step 1: look at the screenshot and choose the first action.`
  );
}

function checkerUserText(history) {
  return (
    (history.length ? `Previous checker actions:\n${history.slice(-5).join('\n')}\n\n` : '') +
    'What is the next action? Reply with only the JSON object (add verdict/reason/severity once you can decide).'
  );
}

function normalizeVerdict(raw) {
  const v = String(raw || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (!v) return null;
  if (/tester/.test(v)) return 'tester_error';
  if (/not.?repro|no.?repro|unconfirmed|did.?not|cannot.?repro|not.?confirm/.test(v)) return 'not_reproduced';
  if (/confirm|reproduced|repro/.test(v)) return 'confirmed';
  return null;
}

async function verifyOneProblem(browser, apiKey, group, idx) {
  const checkerId = `checker-${idx + 1}`;
  const pdir = join(runDir, 'players', checkerId);
  mkdirSync(pdir, { recursive: true });
  const videoDir = join(pdir, 'raw-video');
  mkdirSync(videoDir, { recursive: true });
  const plog = makePlayerLog(pdir);
  const browserLogPath = join(pdir, 'browser.log');
  const blog = (line) => appendFileSync(browserLogPath, line + '\n');

  const phoneIssue = (group.notes || []).length > 0 && group.notes.every((n) => String(n.player).startsWith('phone'));
  const viewport = phoneIssue ? PHONE_VIEWPORT : DESKTOP_VIEWPORT;
  const checkerChar = {
    id: checkerId,
    label: 'Checker',
    phone: phoneIssue,
    keyboardOnly: false,
    breaker: false,
    waitMs: 450,
  };

  const start = Date.now();
  const deadline = start + VERIFY_TIME_MS;
  let context = null;
  let page = null;
  let cdp = null;
  let capturer = null;
  let video = null;
  let liveTimer = null;
  let lastShotPath = null;
  let verdict = null;
  let reason = '';
  let severity = null;
  let verdictStep = 0;
  let verdictAt = 0;
  let steps = 0;
  let videoStartAt = Date.now();
  let videoEndAt = Date.now();
  let videoPath = null;

  try {
    context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
      hasTouch: !!phoneIssue,
      isMobile: !!phoneIssue,
      recordVideo: { dir: videoDir, size: viewport },
      permissions: [],
    });
    page = await context.newPage();
    video = page.video();
    page.on('console', (m) => blog(`[console.${m.type()}] ${m.text().slice(0, 400)}`));
    page.on('pageerror', (e) => blog(`[pageerror] ${String(e).slice(0, 400)}`));
    cdp = await context.newCDPSession(page);
    capturer = makeCapturer(page, cdp);
    videoStartAt = Date.now();
    await page.goto(args.url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForTimeout(2500);
    await focusCanvas(page, (info) => plog(`checker=${checkerId} focus=${JSON.stringify(info)}`));

    if (live) {
      live.pushStatus(checkerId, 'playing');
      const grab = async () => {
        if (capturer.busy() || !page || page.isClosed()) return;
        try {
          live.pushFrame(checkerId, await capturer.shot({ format: 'jpeg', quality: 50, timeoutMs: 8000 }));
        } catch {
          // ignore
        }
      };
      grab();
      liveTimer = setInterval(grab, 500);
    }

    const system = buildVerifyPrompt(group);
    const history = [];
    plog(`checker=${checkerId} group=${idx + 1} title=${JSON.stringify(group.title)} viewport=${viewport.width}x${viewport.height}`);

    for (let step = 1; step <= MAX_VERIFY_STEPS; step++) {
      if (Date.now() >= deadline) break;
      const stepAt = Date.now();
      const shotName = `step-${String(step).padStart(2, '0')}.png`;
      const shotPath = join(pdir, shotName);
      let shot;
      try {
        shot = await shotWithRetry(capturer, { format: 'png', timeoutMs: 20_000 }, {
          tries: 2,
          onFail: (e, n) => plog(`checker=${checkerId} step=${step} screenshot_retry attempt=${n} error=${JSON.stringify(String(e).slice(0, 120))}`),
        });
      } catch (e) {
        plog(`checker=${checkerId} step=${step} screenshot_failed error=${JSON.stringify(String(e).slice(0, 140))}`);
        await sleep(1000);
        continue;
      }
      writeFileSync(shotPath, shot);
      lastShotPath = shotPath;
      const dataUrl = `data:image/png;base64,${shot.toString('base64')}`;
      steps = step;
      retryStats.verifyCalls++;

      const out = await callStructured(apiKey, {
        system,
        userContent: [
          { type: 'text', text: checkerUserText(history) },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
        parse: (parsed) => {
          if (!parsed || typeof parsed !== 'object') return null;
          const action = normalizeAction(parsed, viewport, checkerChar);
          const v = normalizeVerdict(parsed.verdict ?? parsed.result ?? parsed.status);
          if (!action && !v) return null;
          const sevRaw = String(parsed.severity || '').toLowerCase();
          const sev = ['blocker', 'major', 'minor'].includes(sevRaw) ? sevRaw : null;
          return {
            action: action || { action: 'wait', ms: 500 },
            verdict: v,
            severity: sev,
            reason: String(parsed.reason || parsed.note || '').slice(0, 300),
          };
        },
        onLog: (msg) => plog(`checker=${checkerId} step=${step} ${msg}`),
        deadline,
      });

      if (!out.ok) {
        const msg = `checker=${checkerId} step=${step} model_failed=${out.parseFailed ? 'parse' : 'network'} fallback=wait`;
        plog(msg);
        await sleep(out.parseFailed ? 500 : 1000);
        continue;
      }
      recordCall('verify', checkerId, step, out.res);
      live?.pushStep(checkerId, step);
      const value = out.value;
      if (value.verdict) {
        verdict = value.verdict;
        reason = value.reason || '';
        severity = value.severity;
        verdictStep = step;
        verdictAt = stepAt;
        live?.pushThought(checkerId, `verdict: ${verdict} — ${reason}`);
        plog(
          `checker=${checkerId} step=${step} verdict=${verdict} severity=${severity || 'n/a'} reason=${JSON.stringify(reason)}`,
        );
        break;
      }
      const shaped = shapeAction(checkerChar, value.action, step);
      const action = shaped.action;
      live?.pushThought(checkerId, actionSummary(action));
      history.push(`step ${step}: ${JSON.stringify(action)}`);
      try {
        await executeAction(page, action, checkerChar, cdp, step);
      } catch (e) {
        plog(`checker=${checkerId} step=${step} action_error=${JSON.stringify(String(e).slice(0, 140))}`);
      }
      await page.waitForTimeout(checkerChar.waitMs);
    }
  } catch (e) {
    plog(`checker=${checkerId} error=${JSON.stringify(String(e).slice(0, 200))}`);
    if (!reason) reason = 'checker error: ' + String(e).slice(0, 140);
  } finally {
    videoEndAt = Date.now();
    if (liveTimer) {
      clearInterval(liveTimer);
      liveTimer = null;
    }
    if (live) live.pushStatus(checkerId, 'stopped');
    try {
      if (context) await context.close();
    } catch {
      // ignore
    }
    if (video) {
      try {
        const p = await video.path();
        if (p && existsSync(p)) {
          const dest = join(pdir, 'video.webm');
          try {
            renameSync(p, dest);
          } catch {
            // keep original
          }
          videoPath = existsSync(dest) ? dest : p;
        }
      } catch {
        // no video
      }
    }
    try {
      if (existsSync(videoDir)) rmSync(videoDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  if (!verdict) {
    verdict = 'not_reproduced';
    if (!reason) reason = 'checker ended without a verdict (step/time limit)';
  }

  // Cut the checker's own clip around the step where it decided.
  let clip = null;
  if (videoPath && existsSync(videoPath)) {
    if (!hasFfmpeg) {
      clip = rel(videoPath);
    } else {
      const dur = probeDuration(videoPath);
      const actualStart = dur ? videoEndAt - dur * 1000 : videoStartAt;
      const clipDir = join(pdir, 'clips');
      mkdirSync(clipDir, { recursive: true });
      const outPath = join(clipDir, `verify-${String(idx + 1).padStart(2, '0')}.mp4`);
      const at = verdictAt || videoEndAt;
      const startSec = Math.max(0, (at - actualStart) / 1000 - 3);
      try {
        cutClip(videoPath, startSec, 4, outPath);
        if (existsSync(outPath)) clip = rel(outPath);
      } catch (e) {
        errors.push(`${checkerId}: clip failed: ${String(e).slice(0, 140)}`);
      }
    }
  }

  return {
    verdict,
    reason,
    severity,
    steps,
    duration_s: Math.round((Date.now() - start) / 1000),
    checker: checkerId,
    clip,
    screenshot: lastShotPath ? rel(lastShotPath) : null,
  };
}

async function verifyProblems(browser, apiKey, groups) {
  const results = new Array(groups.length);
  if (!groups.length) return results;
  let next = 0;
  const isOracleGroup = (g) => (g.notes || []).length > 0 && g.notes.every((n) => String(n.source || '').startsWith('oracle:'));
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= groups.length) return;
      const g = groups[i];
      try {
        results[i] = isOracleGroup(g)
          ? await verifyOracleGroup(browser, apiKey, g, i)
          : await verifyOneProblem(browser, apiKey, g, i);
      } catch (e) {
        results[i] = {
          verdict: 'not_reproduced',
          reason: 'checker error: ' + String(e).slice(0, 160),
          severity: null,
          steps: 0,
          duration_s: 0,
          checker: `checker-${i + 1}`,
          clip: null,
          screenshot: null,
        };
      }
      const v = results[i];
      const line = `verify group=${i + 1} title=${JSON.stringify(g.title)} verdict=${v.verdict} severity=${
        v.severity || 'n/a'
      } steps=${v.steps} clip=${v.clip || 'none'} reason=${JSON.stringify(v.reason)}`;
      logLine(line);
    }
  }
  await Promise.all(Array.from({ length: Math.min(VERIFY_CONCURRENCY, groups.length) }, () => worker()));
  return results;
}

// ---------- oracle 4: edge and fit probe (once per game) ----------

const FIT_SYSTEM =
  'You are a layout checker for a web game screenshot. Is any on-screen text, cue or button cut off at the edges of the screen, ' +
  'or sitting under the screen edge? Only list text, cues or buttons that are actually clipped by the screen edge; ' +
  'do not list things that are simply absent, and do not list game scenery (trees, rocks, sleds) unless a text, cue or button is cut off. ' +
  'Reply with ONLY one JSON object, no prose, no markdown: {"cut_off":[{"what":"short description","where":"screen area"}]} (empty list if none).';

async function runFitProbe(browser, apiKey) {
  const fitDir = join(runDir, 'fit');
  mkdirSync(fitDir, { recursive: true });
  const shapes = [];
  const fitNotes = [];
  for (const shape of FIT_SHAPES) {
    const label = `${shape.width}x${shape.height}`;
    const rec = { shape: label, dom_items: 0, model_cut_off: 0, notes: 0 };
    let context = null;
    try {
      const phone = shape.width <= 430;
      context = await browser.newContext({
        viewport: shape,
        deviceScaleFactor: 1,
        hasTouch: phone,
        isMobile: phone,
        permissions: [],
      });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      const capturer = makeCapturer(page, cdp);
      await page.goto(args.url, { waitUntil: 'load', timeout: 45_000 });
      await page.waitForTimeout(2500);
      const shot = await shotWithRetry(capturer, { format: 'png', timeoutMs: 20_000 }, { tries: 2 });
      const shotPath = join(fitDir, `${label}.png`);
      writeFileSync(shotPath, shot);
      const at = Date.now();
      const scan = await domFitScan(page);
      rec.dom_items = scan.items.length;
      const domNotes = [];
      for (const item of scan.items.slice(0, 8)) {
        const note = {
          id: `fit-${label}-dom-${domNotes.length + 1}`,
          player: 'fit-probe',
          character: 'Edge probe',
          step: 0,
          kind: 'broken',
          what: `Edge probe (${label}): ${item.isControl ? 'control' : 'text'} "${item.text.slice(0, 60)}" is ${
            item.outsideViewport ? 'outside the viewport' : 'cut off'
          }${item.clipped ? ' (clipped by container)' : ''}`,
          where: `screen ${label}, ${item.tag} at ${item.rect.x},${item.rect.y} size ${item.rect.w}x${item.rect.h}`,
          at,
          screenshot: rel(shotPath),
          clip: null,
          actions_before: [],
          source: 'oracle:fit',
          replay_actions: [],
          oracle: {
            type: 'fit',
            shape: label,
            viewport: { width: shape.width, height: shape.height },
            evidence: 'dom',
            dom_item: item,
            what: item.text,
          },
        };
        domNotes.push(note);
        fitNotes.push(note);
        noteList.push(note);
      }
      retryStats.oracleCalls++;
      const out = await callStructured(apiKey, {
        system: FIT_SYSTEM,
        userContent: [
          { type: 'text', text: `Screenshot of the web game at ${label}. List anything cut off at the edges. Reply with only the JSON object.` },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${shot.toString('base64')}` } },
        ],
        parse: (parsed) => {
          if (!parsed || typeof parsed !== 'object') return null;
          const arr = Array.isArray(parsed.cut_off) ? parsed.cut_off : Array.isArray(parsed.items) ? parsed.items : null;
          if (!arr) return parsed.none === true ? { cutOff: [] } : null;
          const cutOff = arr
            .map((x) => (typeof x === 'string' ? { what: x, where: '' } : { what: String(x?.what || x?.description || ''), where: String(x?.where || '') }))
            .filter((x) => x.what)
            .slice(0, 6);
          return { cutOff };
        },
        onLog: (msg) => logLine(`fit ${label} ${msg}`),
      });
      if (out.ok) {
        recordCall('oracle', 'fit-probe', 0, out.res);
        rec.model_cut_off = out.value.cutOff.length;
        for (const item of out.value.cutOff) {
          const dup = domNotes.some(
            (n) =>
              textJaccard(n.what, item.what) > 0.3 ||
              (n.oracle?.dom_item?.text && item.what.toLowerCase().includes(n.oracle.dom_item.text.toLowerCase())),
          );
          if (dup) continue;
          const note = {
            id: `fit-${label}-model-${fitNotes.length + 1}`,
            player: 'fit-probe',
            character: 'Edge probe',
            step: 0,
            kind: 'broken',
            what: `Edge probe (${label}): model sees cut-off: ${item.what.slice(0, 120)}`,
            where: `screen ${label}${item.where ? `, ${item.where}` : ''}`,
            at,
            screenshot: rel(shotPath),
            clip: null,
            actions_before: [],
            source: 'oracle:fit',
            replay_actions: [],
            oracle: {
              type: 'fit',
              shape: label,
              viewport: { width: shape.width, height: shape.height },
              evidence: 'model',
              what: item.what,
              where: item.where,
            },
          };
          fitNotes.push(note);
          noteList.push(note);
        }
      } else {
        rec.error = out.parseFailed ? 'model parse failed' : String(out.error).slice(0, 120);
      }
      rec.notes = domNotes.length + (fitNotes.filter((n) => n.id.startsWith(`fit-${label}-model-`)).length);
    } catch (e) {
      rec.error = String(e).slice(0, 160);
    } finally {
      try {
        if (context) await context.close();
      } catch {
        // ignore
      }
    }
    shapes.push(rec);
    logLine(`fit shape=${label} dom_items=${rec.dom_items} model_cut_off=${rec.model_cut_off} notes=${rec.notes}${rec.error ? ` error=${JSON.stringify(rec.error)}` : ''}`);
  }
  return { shapes, notes: fitNotes };
}

// ---------- oracle checker probes (re-run the probe) ----------

async function verifyOracleNote(browser, apiKey, note, checkerId) {
  const o = note.oracle || {};
  const shape = o.viewport || { width: 1280, height: 800 };
  const phone = shape.width <= 430;
  const char = { id: checkerId, label: 'Checker', phone, waitMs: 400, breaker: false, keyboardOnly: false };
  let context = null;
  let page = null;
  let cdp = null;
  let capturer = null;
  const probeDir = join(runDir, 'players', checkerId);
  mkdirSync(probeDir, { recursive: true });
  const out = { verdict: 'not_reproduced', reason: '', steps: 0, duration_s: 0, checker: checkerId, clip: null, screenshot: null };
  const start = Date.now();
  let shotPathOut = null;
  const consoleHits = [];
  const normSig = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/\d+/g, '#').slice(0, 200);
  try {
    context = await browser.newContext({
      viewport: shape,
      deviceScaleFactor: 1,
      hasTouch: phone,
      isMobile: phone,
      permissions: [],
    });
    page = await context.newPage();
    if (o.type === 'console') {
      page.on('console', (m) => {
        if (m.type() === 'error') consoleHits.push({ kind: 'console.error', message: m.text().slice(0, 300), where: '' });
      });
      page.on('pageerror', (e) => consoleHits.push({ kind: 'pageerror', message: String(e).slice(0, 300), where: '' }));
      page.on('requestfailed', (r) => {
        const u = r.url();
        if (/favicon\.ico/.test(u)) return;
        consoleHits.push({ kind: 'requestfailed', message: `${r.method()} ${u} — ${r.failure()?.errorText || 'failed'}`, where: u });
      });
      page.on('response', (r) => {
        if (r.status() < 400) return;
        const u = r.url();
        if (/favicon\.ico/.test(u)) return;
        consoleHits.push({ kind: `http${r.status()}`, message: `HTTP ${r.status()} for ${u}`, where: u });
      });
    }
    cdp = await context.newCDPSession(page);
    capturer = makeCapturer(page, cdp);
    await page.goto(args.url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForTimeout(2500);
    const snap = async (name) => {
      const b = await shotWithRetry(capturer, { format: 'png', timeoutMs: 20_000 }, { tries: 2 });
      const p = join(probeDir, name);
      writeFileSync(p, b);
      if (!shotPathOut) shotPathOut = p;
      return b;
    };
    const replay = async (actions) => {
      await replayActions(page, actions, char, cdp);
      out.steps += (actions || []).length;
    };
    const modelJudge = async (system, userContent) => {
      retryStats.oracleCalls++;
      const r = await callStructured(apiKey, {
        system,
        userContent,
        parse: (p) => (p && typeof p === 'object' ? p : null),
        onLog: () => {},
      });
      if (r.ok) recordCall('oracle', checkerId, out.steps, r.res);
      return r.ok ? r.value : null;
    };

    if (o.type === 'dead' || o.type === 'repeat') {
      await replay(note.replay_actions);
      const before = await snap('probe-before.png');
      await executeAction(page, o.action, char, cdp, 1);
      out.steps++;
      await page.waitForTimeout(DEAD_WAIT_MS);
      const after = await snap('probe-after.png');
      const d1 = await pixelDiff(page, before, after);
      if (o.type === 'dead') {
        if (d1.changedFrac < PIXEL_CHANGE_MIN_FRAC) {
          out.verdict = 'confirmed';
          out.reason = `re-ran probe: click at (${o.x},${o.y}) changed ${(d1.changedFrac * 100).toFixed(2)}% of the screen in 1.5 s`;
        } else {
          out.reason = `re-ran probe: click at (${o.x},${o.y}) changed ${(d1.changedFrac * 100).toFixed(2)}% of the screen`;
        }
      } else if (d1.changedFrac >= PIXEL_CHANGE_MIN_FRAC) {
        out.reason = 're-ran probe: the first press already changed the screen';
      } else {
        await executeAction(page, o.action, char, cdp, 2);
        out.steps++;
        await page.waitForTimeout(DEAD_WAIT_MS);
        const after2 = await snap('probe-after2.png');
        const d2 = await pixelDiff(page, after, after2);
        if (d2.changedFrac >= PIXEL_CHANGE_MIN_FRAC) {
          out.verdict = 'confirmed';
          out.reason = 're-ran probe: press 1 changed nothing, press 2 changed the screen';
        } else {
          out.reason = 're-ran probe: neither press changed the screen';
        }
      }
    } else if (o.type === 'expect') {
      await replay(note.replay_actions);
      const before = await snap('probe-before.png');
      if (o.action) {
        await executeAction(page, o.action, char, cdp, 1);
        out.steps++;
      }
      await page.waitForTimeout(DEAD_WAIT_MS);
      const after = await snap('probe-after.png');
      const j = await modelJudge(
        'You check whether a player\'s expectation for one action came true. Look at the screenshot BEFORE the action and AFTER it. ' +
          'If the action was a click or tap that missed the control the expectation names (the control is visible elsewhere on the screen), ' +
          'answer "tester_error". Reply with ONLY one JSON object, no prose, no markdown: {"result":"met|not_met|surprise|tester_error","reason":"one short sentence"}',
        [
          { type: 'text', text: `The action was ${JSON.stringify(o.action)}. The player expected: ${JSON.stringify(o.expectation)}. Screenshot 1 is before the action, screenshot 2 is after. Did the expectation happen?` },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${before.toString('base64')}` } },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${after.toString('base64')}` } },
        ],
      );
      const res = String(j?.result || '').toLowerCase().replace(/[\s-]+/g, '_');
      if (res === 'not_met' || res === 'surprise') {
        out.verdict = 'confirmed';
        out.reason = `re-ran the action: expectation "${o.expectation}" -> ${res} (${j?.reason || ''})`;
      } else if (res === 'tester_error') {
        out.verdict = 'tester_error';
        out.reason = `re-ran the action: the action missed its target (${j?.reason || 'tester miss'})`;
      } else {
        out.reason = `re-ran the action: expectation was ${res || 'met'} (${j?.reason || 'no reason'})`;
      }
    } else if (o.type === 'double') {
      await replay(note.replay_actions);
      const before = await snap('probe-before.png');
      if (o.action) {
        await executeAction(page, o.action, char, cdp, 1);
        out.steps++;
      }
      await page.waitForTimeout(DEAD_WAIT_MS);
      const after = await snap('probe-after.png');
      const j = await modelJudge(
        'You judge one input on a web game. Screenshot 1 is before the input and screenshot 2 is after it. Did this single input cause TWO different effects ' +
          '(for example a menu or button was activated AND the game world also moved or changed at the same time)? ' +
          'A single game action with a chain of gameplay results (one drag steers, the sled hits rocks, boxes fall) is ONE effect, not two. ' +
          'Reply with ONLY one JSON object, no prose, no markdown: {"double":true|false,"what":"one short sentence"}',
        [
          { type: 'text', text: `The single input was ${JSON.stringify(o.action)}. Reported: ${JSON.stringify(o.description)}.` },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${before.toString('base64')}` } },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${after.toString('base64')}` } },
        ],
      );
      if (j && j.double === true) {
        out.verdict = 'confirmed';
        out.reason = `re-ran the input: two effects — ${j.what || o.description}`;
      } else {
        out.reason = `re-ran the input: not judged as two effects (${j?.what || 'single effect'})`;
      }
    } else if (o.type === 'same') {
      await replay(o.ride1_actions);
      const s1 = await snap('probe-ride1.png');
      await page.goto(args.url, { waitUntil: 'load', timeout: 45_000 });
      await page.waitForTimeout(2500);
      await replay(o.ride2_actions);
      const s2 = await snap('probe-ride2.png');
      const j = await modelJudge(
        'You compare two screenshots of the same web game from a first play and a second play of the same level. ' +
          'Ignore expected progress (score, number of items, position along the track) and ignore weather or particle motion. ' +
          'Look only at how the same game objects look (colours, textures, parts present). ' +
          'A visible change in how the objects look (different colours, missing textures or parts) is a problem. ' +
          'If the two screenshots are not the same moment at all, answer same=true with what_changed="different moment". ' +
          'Reply with ONLY one JSON object, no prose, no markdown: {"same":true|false,"what_changed":"one short sentence"}',
        [
          { type: 'text', text: `Screenshot 1 is the first play, screenshot 2 is the second play. Reported change: ${JSON.stringify(o.what_changed || '')}.` },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${s1.toString('base64')}` } },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${s2.toString('base64')}` } },
        ],
      );
      if (j && j.same === false) {
        out.verdict = 'confirmed';
        out.reason = `re-ran both plays: same objects differ — ${j.what_changed || o.what_changed}`;
      } else {
        out.reason = `re-ran both plays: objects look the same (${j?.what_changed || 'same'})`;
      }
    } else if (o.type === 'fit') {
      // In-play fit notes replay the player's actions first, then re-run the scan + model check.
      if (note.replay_actions && note.replay_actions.length) await replay(note.replay_actions);
      const scan = await domFitScan(page);
      const shot = await snap('probe-fit.png');
      const domItem = o.dom_item;
      const when = o.in_play ? ` during play (after replaying ${(note.replay_actions || []).length} action(s))` : '';
      let domMatch = null;
      if (domItem) {
        domMatch = scan.items.find(
          (it) =>
            (it.tag === domItem.tag && it.text === domItem.text) ||
            (Math.abs(it.rect.x - domItem.rect.x) <= 6 && Math.abs(it.rect.y - domItem.rect.y) <= 6),
        );
      }
      if (domMatch) {
        out.verdict = 'confirmed';
        out.reason = `re-ran edge probe${when} at ${o.shape}: ${domMatch.tag} "${domMatch.text.slice(0, 40)}" is still cut off at ${domMatch.rect.x},${domMatch.rect.y}`;
      } else if (!domItem && scan.items.length) {
        out.verdict = 'confirmed';
        out.reason = `re-ran edge probe${when} at ${o.shape}: ${scan.items.length} cut-off element(s) found (${scan.items[0].tag} "${scan.items[0].text.slice(0, 30)}")`;
      } else {
        const j = await modelJudge(FIT_SYSTEM, [
          { type: 'text', text: `Screenshot of the web game${when} at ${o.shape}. Reported: ${JSON.stringify(note.what)}` },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${shot.toString('base64')}` } },
        ]);
        const arr = Array.isArray(j?.cut_off) ? j.cut_off : [];
        if (arr.length) {
          out.verdict = 'confirmed';
          out.reason = `re-ran edge probe${when} at ${o.shape}: model sees ${arr.length} cut-off item(s): ${String(arr[0]?.what || arr[0] || '').slice(0, 80)}`;
        } else {
          out.reason = `re-ran edge probe${when} at ${o.shape}: nothing cut off found again`;
        }
      }
    } else if (o.type === 'console') {
      if (note.replay_actions && note.replay_actions.length) await replay(note.replay_actions);
      await page.waitForTimeout(1500);
      const wantSig = normSig(`${o.errorKind}|${o.message}`);
      const wantWhere = String(o.where || '');
      const hit = consoleHits.find(
        (h) =>
          normSig(`${h.kind}|${h.message}`) === wantSig ||
          (h.kind === o.errorKind && wantWhere && String(h.where || '').includes(wantWhere)),
      );
      if (hit) {
        out.verdict = 'confirmed';
        out.reason = `re-ran the page and the same ${o.errorKind} happened again: ${String(hit.message).slice(0, 120)}`;
      } else {
        out.reason = `re-ran the page: the ${o.errorKind} did not happen again (${consoleHits.length} other error(s))`;
      }
    } else {
      out.reason = 'unknown oracle note type';
    }
  } catch (e) {
    out.reason = 'probe error: ' + String(e).slice(0, 160);
  } finally {
    try {
      if (context) await context.close();
    } catch {
      // ignore
    }
  }
  out.duration_s = Math.round((Date.now() - start) / 1000);
  out.screenshot = shotPathOut ? rel(shotPathOut) : null;
  return out;
}

async function verifyOracleGroup(browser, apiKey, group, idx) {
  const checkerId = `checker-${idx + 1}`;
  const fullNotes = (group.notes || [])
    .map((n) => noteList.find((x) => x.id === n.id))
    .filter(Boolean)
    .slice(0, 1);
  const probes = [];
  for (const n of fullNotes) {
    const r = await verifyOracleNote(browser, apiKey, n, checkerId);
    probes.push({ note: n.id, source: n.source, ...r });
    if (r.verdict === 'confirmed') break;
  }
  const conf = probes.find((p) => p.verdict === 'confirmed');
  const allTester = probes.length > 0 && probes.every((p) => p.verdict === 'tester_error');
  return {
    verdict: conf ? 'confirmed' : allTester ? 'tester_error' : 'not_reproduced',
    reason:
      conf?.reason ||
      probes.map((p) => p.reason).filter(Boolean).slice(0, 2).join(' | ') ||
      'probe did not reproduce',
    severity: conf ? group.severity || 'major' : null,
    steps: probes.reduce((a, p) => a + (p.steps || 0), 0),
    duration_s: probes.reduce((a, p) => a + (p.duration_s || 0), 0),
    checker: checkerId,
    clip: null,
    screenshot: conf?.screenshot || probes[0]?.screenshot || null,
    oracle_probe: true,
    probes,
  };
}

// ---------- join problems (text only) ----------

const JOIN_SYSTEM = `You join playtest problem notes from several AI players of the same web game.
Notes are JSON objects with id, player, step, kind (stuck|broken|confusing|slow), what, where, actions_before, source.
Some notes come from automatic oracles (source starts with oracle:): expect-check, dead input, double effect, edge/fit, same-twice, console error. Treat them as valid problem notes and group notes that describe the SAME problem (same cause, screen or behavior), even when worded differently.
Reply with ONLY one JSON object, no prose, no markdown:
{"groups":[{"title":"short problem title","kind":"stuck|broken|confusing|slow","severity":"blocker|major|minor","fix":"one-line fix idea","note_ids":["id1","id2"],"steps_to_repeat":["short concrete step to reproduce"]}]}
Rules: every note id appears in exactly one group. kind is the most common kind in the group.
severity: blocker = a player cannot go on, major = most players struggle, minor = small annoyance.
fix: one short concrete idea to fix it. Keep titles short and specific.`;

async function joinProblems(apiKey) {
  const out = {
    url: args.url,
    goal: args.goal,
    generated_at: new Date().toISOString(),
    players: playerResults.map((p) => ({
      id: p.id,
      character: p.character,
      viewport: `${p.viewport.width}x${p.viewport.height}`,
      finished: p.finished,
      gave_up: p.gaveUp,
      steps: p.steps,
      stop_reason: p.stopReason,
      duration_s: p.durationS,
      final_screenshot: p.finalScreenshot || p.lastScreenshot || null,
      last_thought: p.lastThought || '',
      problems_count: p.problems.length,
      cost: p.costShown ? p.cost : null,
    })),
    problems: [],
  };
  if (!noteList.length) {
    writeFileSync(problemsPath, JSON.stringify(out, null, 2) + '\n');
    return out;
  }

  const payloadNotes = noteList.map((n) => ({
    id: n.id,
    player: n.player,
    step: n.step,
    kind: n.kind,
    what: n.what,
    where: n.where,
    actions_before: n.actions_before,
    source: n.source,
  }));

  let joined = null;
  let joinError = null;
  retryStats.joinCalls++;
  try {
    const out = await callStructured(apiKey, {
      system: JOIN_SYSTEM,
      userContent: [{ type: 'text', text: `Problem notes:\n${JSON.stringify(payloadNotes, null, 1)}` }],
      parse: (parsed) => (parsed && Array.isArray(parsed.groups) ? parsed.groups : null),
      onLog: (msg) => appendFileSync(joinLogPath, `join ${msg}\n`),
    });
    if (out.ok) {
      joined = out.value;
      const res = out.res;
      recordCall('join', 'join', 0, res);
      appendFileSync(
        joinLogPath,
        `join model_ms=${res.ms} tokens=${res.promptTokens ?? '?'}in/${res.completionTokens ?? '?'}out/${
          res.totalTokens ?? '?'
        }total cost=${res.cost !== null ? res.cost.toFixed(6) : 'n/a'} model=${res.model} parse_attempts=${out.parseAttempts}\n`,
      );
    } else {
      joinError = out.parseFailed
        ? 'join output not valid JSON after 3 attempts'
        : String(out.error).slice(0, 200);
      errors.push('join: ' + joinError);
      appendFileSync(joinLogPath, `join_error=${JSON.stringify(joinError)}\n`);
    }
  } catch (e) {
    joinError = String(e).slice(0, 200);
    errors.push('join: ' + joinError);
    appendFileSync(joinLogPath, `join_error=${JSON.stringify(joinError)}\n`);
  }

  const byId = new Map(noteList.map((n) => [n.id, n]));
  const used = new Set();
  const groups = [];

  const concreteStep = (n) => {
    const before = n.actions_before.length ? n.actions_before.join(' -> ') : '(first action)';
    const s = `${n.player} step ${n.step}: ${before} -> ${n.what} (${n.where})`;
    return s.length > 300 ? s.slice(0, 299) + '…' : s;
  };
  const normSev = (raw, kind) => {
    const s = String(raw || '').toLowerCase();
    if (['blocker', 'major', 'minor'].includes(s)) return s;
    return kind === 'broken' || kind === 'stuck' ? 'major' : 'minor';
  };

  for (const g of joined || []) {
    if (!g || typeof g !== 'object') continue;
    const ids = (Array.isArray(g.note_ids) ? g.note_ids : [])
      .map(String)
      .filter((id) => byId.has(id) && !used.has(id));
    if (!ids.length) continue;
    ids.forEach((id) => used.add(id));
    const gnotes = ids.map((id) => byId.get(id));
    const players = [...new Set(gnotes.map((n) => n.player))];
    const kindCounts = new Map();
    for (const n of gnotes) kindCounts.set(n.kind, (kindCounts.get(n.kind) || 0) + 1);
    const topKind = [...kindCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const modelKind = ['stuck', 'broken', 'confusing', 'slow'].includes(g.kind) ? g.kind : topKind;
    const modelSteps = Array.isArray(g.steps_to_repeat)
      ? g.steps_to_repeat.map((s) => String(s).slice(0, 240)).slice(0, 8)
      : [];
    const concrete = gnotes.map(concreteStep);
    const steps = [...modelSteps];
    for (const c of concrete) if (!steps.includes(c)) steps.push(c);
    groups.push({
      title: String(g.title || gnotes[0].what).slice(0, 160),
      kind: kindCounts.get(modelKind) ? modelKind : topKind,
      severity: normSev(g.severity, kindCounts.get(modelKind) ? modelKind : topKind),
      fix: String(g.fix || g.fix_idea || '').slice(0, 220),
      players_hit: players.length,
      players,
      steps_to_repeat: steps.slice(0, 12),
      clips: [...new Set(gnotes.map((n) => n.clip).filter(Boolean))],
      screenshots: [...new Set(gnotes.map((n) => n.screenshot).filter(Boolean))],
      notes: gnotes.map((n) => ({
        id: n.id,
        player: n.player,
        step: n.step,
        kind: n.kind,
        what: n.what,
        where: n.where,
        source: n.source,
      })),
    });
  }

  // Any note the model missed becomes its own group.
  for (const n of noteList) {
    if (used.has(n.id)) continue;
    used.add(n.id);
    groups.push({
      title: n.what.slice(0, 160),
      kind: n.kind,
      severity: normSev(null, n.kind),
      fix: '',
      players_hit: 1,
      players: [n.player],
      steps_to_repeat: [concreteStep(n)],
      clips: n.clip ? [n.clip] : [],
      screenshots: n.screenshot ? [n.screenshot] : [],
      notes: [
        {
          id: n.id,
          player: n.player,
          step: n.step,
          kind: n.kind,
          what: n.what,
          where: n.where,
          source: n.source,
        },
      ],
    });
  }

  groups.sort((a, b) => b.players_hit - a.players_hit || a.title.localeCompare(b.title));
  out.problems = groups;
  writeFileSync(problemsPath, JSON.stringify(out, null, 2) + '\n');
  return out;
}

// ---------- main ----------

function sampleMemory() {
  try {
    const out = execFileSync('ps', ['-axo', 'rss=,command='], { encoding: 'utf8', timeout: 5000 });
    let chromiumKb = 0;
    for (const line of out.split('\n')) {
      if (line.includes('.playwright-browsers')) {
        const kb = parseInt(line.trim().split(/\s+/)[0], 10);
        if (Number.isFinite(kb)) chromiumKb += kb;
      }
    }
    const nodeMb = Math.round(process.memoryUsage().rss / 1048576);
    const chromiumMb = Math.round(chromiumKb / 1024);
    return { nodeMb, chromiumMb, totalMb: nodeMb + chromiumMb };
  } catch {
    const nodeMb = Math.round(process.memoryUsage().rss / 1048576);
    return { nodeMb, chromiumMb: 0, totalMb: nodeMb };
  }
}

function retrySummary() {
  const jsonCalls = retryStats.stepCalls + retryStats.verifyCalls + retryStats.joinCalls + retryStats.oracleCalls;
  const totalRetries = retryStats.parseRetries + retryStats.networkRetries;
  const pct = (n) => (jsonCalls ? Math.round((n / jsonCalls) * 1000) / 10 : 0);
  return {
    ...retryStats,
    json_calls: jsonCalls,
    total_retries: totalRetries,
    retry_rate_pct: pct(totalRetries),
    parse_retry_rate_pct: pct(retryStats.parseRetries),
    network_retry_rate_pct: pct(retryStats.networkRetries),
  };
}

let browser = null;
let exitCode = 0;
let joinedOutput = null;
let peakMemMb = 0;
let memTimer = null;
let fitProbe = null;

try {
  const apiKey = readApiKey();
  logLine(
    `swarm start url=${args.url} players=${roster.length} goal=${JSON.stringify(args.goal)} roster=${roster
      .map((r) => r.id)
      .join(',')}`,
  );

  if (args.live) {
    live = await startLiveServer({ url: args.url, roster });
    logLine(`live=${live.url}`);
    console.log(`\nLIVE WALL: ${live.url}\n`);
  }

  const launchArgs = [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan,WebGPU',
    '--mute-audio',
    '--autoplay-policy=document-user-activation-required',
  ];
  browser = await chromium.launch({
    headless: true,
    channel: 'chromium',
    args: launchArgs,
  });

  let memLastLog = 0;
  memTimer = setInterval(() => {
    const m = sampleMemory();
    if (m.totalMb > peakMemMb) peakMemMb = m.totalMb;
    const now = Date.now();
    if (now - memLastLog > 15000) {
      memLastLog = now;
      logLine(`mem node_mb=${m.nodeMb} chromium_mb=${m.chromiumMb} total_mb=${m.totalMb} peak_mb=${peakMemMb}`);
    }
  }, 5000);

  // Oracle 4: edge and fit probe, once per game, before the players start.
  try {
    fitProbe = await runFitProbe(browser, apiKey);
    logLine(`fit_probe shapes=${fitProbe.shapes.length} notes=${fitProbe.notes.length}`);
  } catch (e) {
    errors.push('fit probe: ' + String(e).slice(0, 200));
    logLine(`fit_probe_error=${JSON.stringify(String(e).slice(0, 200))}`);
  }

  // More than 10 players run as rounds of 10 (sequentially), so the live wall and the
  // renderers never fight over one GPU and no player times out on a screenshot at step 1.
  const PLAYER_ROUND_SIZE = 10;
  const rounds = [];
  for (let i = 0; i < roster.length; i += PLAYER_ROUND_SIZE) rounds.push(roster.slice(i, i + PLAYER_ROUND_SIZE));
  if (rounds.length > 1) {
    logLine(`rounds=${rounds.length} size=${PLAYER_ROUND_SIZE}`);
    for (let r = 1; r < rounds.length; r++) {
      for (const char of rounds[r]) {
        live?.pushStatus(char.id, 'queued');
        live?.pushThought(char.id, `round ${r + 1} — waiting for a screen`);
      }
    }
  }
  for (let r = 0; r < rounds.length; r++) {
    const round = rounds[r];
    if (rounds.length > 1) {
      logLine(`round ${r + 1}/${rounds.length} start players=${round.map((c) => c.id).join(',')}`);
    }
    const settled = await Promise.allSettled(round.map((char) => runPlayer(browser, apiKey, char)));
    for (let i = 0; i < settled.length; i++) {
      const s = settled[i];
      if (s.status === 'fulfilled') {
        playerResults.push(s.value);
      } else {
        errors.push(`${round[i].id}: ${String(s.reason).slice(0, 200)}`);
        playerResults.push({
          id: round[i].id,
          character: round[i].label,
          viewport: viewportOf(round[i]),
          finished: false,
          gaveUp: false,
          steps: 0,
          stopReason: 'error: ' + String(s.reason).slice(0, 160),
          finalNote: '',
          problems: [],
          errors: [String(s.reason).slice(0, 200)],
          modelTimes: [],
          cost: 0,
          costShown: false,
          tokens: 0,
          slowestCall: null,
          durationS: 0,
          video: null,
        });
      }
    }
    if (rounds.length > 1) logLine(`round ${r + 1}/${rounds.length} done`);
  }
  // keep roster order for reports
  playerResults.sort((a, b) => roster.findIndex((r) => r.id === a.id) - roster.findIndex((r) => r.id === b.id));

  makeClips();
  joinedOutput = await joinProblems(apiKey);

  const problems = joinedOutput?.problems || [];
  if (problems.length) {
    logLine(`verify start groups=${problems.length}`);
    const verifyT0 = Date.now();
    const verifications = await verifyProblems(browser, apiKey, problems);
    for (let i = 0; i < problems.length; i++) {
      const v = verifications[i];
      problems[i].verification = v;
      problems[i].confirmed = v.verdict === 'confirmed';
      if (v.verdict === 'confirmed' && v.severity) problems[i].severity = v.severity;
    }
    logLine(
      `verify done groups=${problems.length} confirmed=${
        problems.filter((p) => p.confirmed).length
      } ms=${Date.now() - verifyT0}`,
    );
  }
} catch (e) {
  errors.push(String(e).slice(0, 300));
  exitCode = 1;
  console.error('Swarm error:', String(e).slice(0, 500));
} finally {
  if (memTimer) {
    clearInterval(memTimer);
    memTimer = null;
  }
  if (browser) {
    try {
      await browser.close();
    } catch {
      // ignore close errors
    }
  }

  const total = totals();
  const durationS = Math.round((Date.now() - startedAt) / 1000);
  const retry = retrySummary();

  // Final problems.json (after verification), sorted by severity then players hit.
  let counts = { found: 0, confirmed: 0, not_reproduced: 0, tester_error: 0 };
  if (joinedOutput) {
    const problems = joinedOutput.problems || [];
    counts = {
      found: problems.length,
      confirmed: problems.filter((p) => p.verification?.verdict === 'confirmed').length,
      not_reproduced: problems.filter((p) => p.verification?.verdict === 'not_reproduced').length,
      tester_error: problems.filter((p) => p.verification?.verdict === 'tester_error').length,
    };
    const rank = { blocker: 0, major: 1, minor: 2 };
    problems.sort(
      (a, b) =>
        (rank[a.severity] ?? 1) - (rank[b.severity] ?? 1) ||
        (b.players_hit || 0) - (a.players_hit || 0) ||
        String(a.title).localeCompare(String(b.title)),
    );
    joinedOutput.counts = counts;
    joinedOutput.retries = retry;
    joinedOutput.retries_rate_pct = retry.retry_rate_pct;
    joinedOutput.duration_s = durationS;
    joinedOutput.started_at = new Date(startedAt).toISOString();
    joinedOutput.cost = total.totalCost;
    joinedOutput.cost_shown = total.costShown;
    joinedOutput.tokens = total.totalTokens;
    joinedOutput.call_count = total.callCount;
    joinedOutput.avg_call_ms = total.avg;
    joinedOutput.slowest_call = total.slowest;
    joinedOutput.peak_mem_mb = peakMemMb;
    const oraclePlayers = {};
    for (const p of playerResults) {
      if (p.oracleStats) oraclePlayers[p.id] = p.oracleStats;
    }
    const oracleTotals = {};
    for (const st of Object.values(oraclePlayers)) {
      for (const [k, v] of Object.entries(st)) oracleTotals[k] = (oracleTotals[k] || 0) + (typeof v === 'number' ? v : 0);
    }
    joinedOutput.oracle = {
      fit: fitProbe?.shapes || [],
      fit_notes: fitProbe?.notes?.length || 0,
      players: oraclePlayers,
      totals: oracleTotals,
    };
    writeFileSync(problemsPath, JSON.stringify(joinedOutput, null, 2) + '\n');
  }

  // Prune raw videos after all clips are cut (keeps _/runs small).
  try {
    const playersRoot = join(runDir, 'players');
    if (existsSync(playersRoot)) {
      for (const d of readdirSync(playersRoot)) {
        const v = join(playersRoot, d, 'video.webm');
        if (existsSync(v)) rmSync(v, { force: true });
      }
    }
  } catch {
    // ignore prune errors
  }

  let reportPath = null;
  if (joinedOutput) {
    try {
      reportPath = buildReport(runDir);
      logLine(`report=${rel(reportPath)}`);
    } catch (e) {
      errors.push('report: ' + String(e).slice(0, 200));
    }
  }

  // result.md
  const md = [];
  md.push(`# Swarm result — ${runDir.split('/').pop()}`);
  md.push('');
  md.push(`- URL: ${args.url}`);
  md.push(`- Goal: ${args.goal}`);
  md.push(`- Players: ${roster.map((r) => r.id).join(', ')}`);
  md.push(`- Duration: ${durationS}s`);
  md.push(`- Finished: ${playerResults.filter((p) => p.finished).length}/${playerResults.length}`);
  md.push(`- Steps total: ${playerResults.reduce((a, p) => a + p.steps, 0)}`);
  md.push(`- Model calls: ${total.callCount}`);
  md.push(`- Cost shown by API: ${total.costShown ? `$${total.totalCost.toFixed(6)} total` : 'none shown'}`);
  md.push(`- Tokens total: ${total.totalTokens}`);
  md.push(
    `- Slowest model call: ${
      total.slowest
        ? `${total.slowest.ms} ms (${total.slowest.kind}${total.slowest.player !== 'join' ? `, ${total.slowest.player} step ${total.slowest.step}` : ''})`
        : 'n/a'
    }`,
  );
  md.push(`- Average model call: ${total.avg} ms`);
  md.push(
    `- Verified: ${counts.found} found, ${counts.confirmed} confirmed, ${counts.not_reproduced} not reproduced, ${counts.tester_error} tester error`,
  );
  md.push(
    `- Retries: ${retry.total_retries}/${retry.json_calls} calls (${retry.retry_rate_pct}%) — parse ${retry.parseRetries} (${retry.parse_retry_rate_pct}%, ${retry.parseFailures} unrecovered), network ${retry.networkRetries} (${retry.network_retry_rate_pct}%, ${retry.networkFailures} unrecovered)`,
  );
  md.push(`- Peak memory: ${peakMemMb} MB (node + Chromium)`);
  md.push(`- Report: ${reportPath ? 'report.html' : 'n/a'}`);
  md.push(`- Errors: ${errors.length ? errors.join(' | ') : 'none'}`);
  md.push('');
  md.push('## Oracles');
  md.push('');
  const ot = {};
  for (const p of playerResults) {
    for (const [k, v] of Object.entries(p.oracleStats || {})) ot[k] = (ot[k] || 0) + v;
  }
  md.push(
    `- Totals: expectations ${ot.expectations || 0} (met ${ot.met || 0}, not met ${ot.not_met || 0}, surprise ${
      ot.surprise || 0
    }), dead inputs ${ot.dead_inputs || 0}, controls needing 2+ presses ${ot.repeat_press_controls || 0}, double effects ${
      ot.double_effects || 0
    }, same-twice checks ${ot.same_twice_checks || 0} (notes ${ot.same_twice_notes || 0}), in-play fit probes ${
      ot.in_play_fit_probes || 0
    } (notes ${ot.in_play_fit_notes || 0}), console errors ${ot.console_errors || 0}`,
  );
  if (fitProbe) {
    md.push(`- Edge/fit probe: ${fitProbe.notes.length} note(s) across ${fitProbe.shapes.length} screen shapes`);
    for (const s of fitProbe.shapes) {
      md.push(
        `  - ${s.shape}: DOM cut-off ${s.dom_items}, model cut-off ${s.model_cut_off}, notes ${s.notes}${
          s.error ? `, error ${s.error}` : ''
        }`,
      );
    }
  }
  md.push('');
  md.push('## Players');
  md.push('');
  md.push('| Player | Character | Viewport | Finished? | Steps | Stop reason | Problems | Cost | Slowest call |');
  md.push('|---|---|---|---|---|---|---|---|---|');
  for (const p of playerResults) {
    md.push(
      `| ${p.id} | ${p.character} | ${p.viewport.width}x${p.viewport.height} | ${
        p.finished ? 'yes' : p.gaveUp ? 'no (gave up)' : 'no'
      } | ${p.steps} | ${p.stopReason} | ${p.problems.length} | ${
        p.costShown ? '$' + p.cost.toFixed(6) : 'n/a'
      } | ${p.slowestCall ? p.slowestCall.ms + ' ms (step ' + p.slowestCall.step + ')' : 'n/a'} |`,
    );
  }
  md.push('');
  for (const p of playerResults) {
    md.push(`### ${p.id} — ${p.character}`);
    md.push('');
    md.push(`- Finished: **${p.finished ? 'yes' : 'no'}**`);
    md.push(`- Steps: ${p.steps} (${p.durationS}s)`);
    md.push(`- Stop reason: ${p.stopReason}`);
    md.push(`- Final note: ${p.finalNote || '(none)'}`);
    md.push(
      `- Model time: avg ${
        p.modelTimes.length
          ? Math.round(p.modelTimes.reduce((a, b) => a + b, 0) / p.modelTimes.length)
          : 0
      } ms, slowest ${p.slowestCall ? p.slowestCall.ms : 0} ms, tokens ${p.tokens}, cost ${
        p.costShown ? '$' + p.cost.toFixed(6) : 'n/a'
      }`,
    );
    if (p.problems.length) {
      md.push(`- Problems (${p.problems.length}):`);
      for (const n of p.problems) {
        md.push(
          `  - step ${n.step} [${n.kind}] ${n.what} @ ${n.where} — screenshot: ${
            n.screenshot || 'n/a'
          }${n.clip ? `, clip: ${n.clip}` : ', clip: none'}${n.source === 'rule' ? ' (rule)' : ''}`,
        );
      }
    } else {
      md.push('- Problems: none');
    }
    if (p.errors.length) md.push(`- Errors: ${p.errors.join(' | ')}`);
    if (p.oracleStats) {
      const s = p.oracleStats;
      md.push(
        `- Oracles: expectations ${s.expectations} (met ${s.met}, not met ${s.not_met}, surprise ${s.surprise}), dead inputs ${s.dead_inputs}, controls needing 2+ presses ${s.repeat_press_controls} (extra presses ${s.presses_needing_2plus}), double effects ${s.double_effects}, same-twice checks ${s.same_twice_checks} (notes ${s.same_twice_notes}), in-play fit probes ${s.in_play_fit_probes || 0} (notes ${s.in_play_fit_notes || 0}), console errors ${s.console_errors}`,
      );
    }
    md.push('');
  }

  md.push('## Joined problems');
  md.push('');
  const problems = joinedOutput?.problems || [];
  if (!problems.length) {
    md.push('No problems reported by any player.');
  } else {
    problems.forEach((g, i) => {
      md.push(`### ${i + 1}. ${g.title}`);
      md.push('');
      md.push(`- Severity: ${g.severity || 'major'}`);
      md.push(`- Kind: ${g.kind}`);
      md.push(`- Players hit: ${g.players_hit} (${g.players.join(', ')})`);
      const v = g.verification;
      md.push(
        `- Verification: **${v ? v.verdict : 'not verified'}**${
          v ? ` — ${v.reason} (${v.checker || 'checker'}, ${v.steps} steps${v.clip ? `, clip: ${v.clip}` : ', clip: none'})` : ''
        }`,
      );
      if (g.fix) md.push(`- Fix idea: ${g.fix}`);
      md.push(`- Steps to repeat:`);
      for (const s of g.steps_to_repeat) md.push(`  - ${s}`);
      md.push(`- Clips: ${g.clips.length ? g.clips.join(', ') : 'none'}`);
      md.push(`- Screenshots: ${g.screenshots.length ? g.screenshots.join(', ') : 'none'}`);
      md.push('');
    });
  }

  md.push('## Cost');
  md.push('');
  md.push(`- Total cost shown by API: ${total.costShown ? '$' + total.totalCost.toFixed(6) : 'none shown'}`);
  md.push(`- Total tokens: ${total.totalTokens}`);
  md.push(`- Model calls: ${total.callCount} (parallel across players)`);
  md.push(`- Average model call: ${total.avg} ms`);
  md.push(
    `- Slowest model call: ${
      total.slowest
        ? `${total.slowest.ms} ms (${total.slowest.kind}${total.slowest.player !== 'join' ? `, ${total.slowest.player} step ${total.slowest.step}` : ''})`
        : 'n/a'
    }`,
  );
  md.push('');
  md.push(
    'Files: `players/<id>/log.txt`, `players/<id>/step-*.png`, `players/<id>/clips/*.mp4`, `players/<id>/browser.log`, `problems.json`, `report.html`, `log.txt`. Raw videos are pruned after clips are cut.',
  );
  md.push('');

  writeFileSync(resultPath, md.join('\n'));

  console.log('');
  console.log(`Swarm saved: ${runDir}`);
  console.log(
    `Players: ${playerResults.length} | finished: ${playerResults.filter((p) => p.finished).length} | problems: ${
      joinedOutput?.problems?.length ?? 0
    } | confirmed: ${counts.confirmed} | calls: ${total.callCount} | cost: ${
      total.costShown ? '$' + total.totalCost.toFixed(6) : 'n/a'
    } | slowest: ${total.slowest ? total.slowest.ms + 'ms' : 'n/a'} | retry rate: ${retry.retry_rate_pct}% | peak mem: ${peakMemMb} MB`,
  );
  if (reportPath) console.log(`Report: ${reportPath}`);
  if (live) {
    try {
      await live.close();
    } catch {
      // ignore
    }
    live = null;
  }
}

process.exit(exitCode);
