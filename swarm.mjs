#!/usr/bin/env node
// Playtest Swarm — many AI players with different characters play a web game at once.
// Usage: pnpm swarm <url> [--players N] [--goal "..."]

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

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
      'Coordinates are in 390x844 screenshot pixels.',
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
      'Never click or drag.',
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
  const out = { url: null, goal: DEFAULT_GOAL, players: 5 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--goal' && argv[i + 1]) out.goal = argv[++i];
    else if (argv[i] === '--players' && argv[i + 1]) {
      const n = parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n >= 1) out.players = Math.min(n, 10);
    } else if (!out.url) out.url = argv[i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.url) {
  console.error('Usage: pnpm swarm <url> [--players N] [--goal "..."]');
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
function buildRoster(n) {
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
  return roster;
}

const roster = buildRoster(args.players);

const startedAt = Date.now();
const runDir = resolve('_', 'runs', stamp());
mkdirSync(runDir, { recursive: true });
const logPath = join(runDir, 'log.txt');
const joinLogPath = join(runDir, 'join.log');
const resultPath = join(runDir, 'result.md');
const problemsPath = join(runDir, 'problems.json');

const rel = (p) => relative(runDir, p);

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

async function callModel(apiKey, { system, userContent, maxTokens = MAX_TOKENS }) {
  const body = {
    model: MODEL,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userContent },
    ],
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
    signal: AbortSignal.timeout(120_000),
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

async function callModelRetry(apiKey, payload, onError) {
  const delays = [0, 1500, 4000];
  let lastErr;
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt]) await sleep(delays[attempt]);
    try {
      return await callModel(apiKey, payload);
    } catch (e) {
      lastErr = e;
      try {
        onError?.(e, attempt);
      } catch {
        // ignore logging errors
      }
    }
  }
  throw lastErr;
}

// ---------- shared run stats (model calls happen in parallel) ----------

const calls = []; // {kind, player, step, ms, cost, tokens, model, at}
const errors = [];
const noteList = []; // all problem notes across players
const playerResults = [];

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

Look at the screenshot and choose ONE next action. Reply with ONLY one JSON object, no prose, no markdown:
- {"action":"click","x":640,"y":576}
- {"action":"drag","x1":300,"y1":500,"x2":900,"y2":500,"duration":500}
- {"action":"key","key":"Space"}
- {"action":"wait","ms":1000}
- {"action":"done","note":"why the goal is complete"}
Coordinates are in screenshot pixels from the top-left.
If this step shows a problem, add "problem": {"kind":"stuck|broken|confusing|slow","what":"short description","where":"screen area or element"}. Always add a problem when your last action changed nothing, you had to repeat yourself, something broke or froze, or you could not tell what to do. Omit "problem" only when the step went fine.
Use done only when the goal is actually complete. Reply with the JSON object immediately and keep reasoning brief.`;
}

function userText(history) {
  return (
    (history.length ? `Previous actions:\n${history.slice(-5).join('\n')}\n\n` : '') +
    'What is the one next action? Reply with only the JSON object.'
  );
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
    if (action.action === 'click') {
      notes.push('odd=double-click');
    } else if (action.action === 'drag') {
      if (step % 2 === 0) {
        action = {
          ...action,
          x2: action.x2 >= DESKTOP_VIEWPORT.width / 2 ? DESKTOP_VIEWPORT.width + 250 : -250,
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
      await page.setViewportSize(DESKTOP_VIEWPORT);
      await page.waitForTimeout(200);
      odd.push('pause-resume', 'resize');
    } catch (e) {
      odd.push('odd-failed:' + String(e).slice(0, 80));
    }
  }
  return odd;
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

  const viewport = char.phone ? PHONE_VIEWPORT : DESKTOP_VIEWPORT;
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
  };

  let context = null;
  let video = null;
  let page = null;
  let cdp = null;
  const playerStart = Date.now();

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
    page.on('console', (m) => blog(`[console.${m.type()}] ${m.text().slice(0, 500)}`));
    page.on('pageerror', (e) => blog(`[pageerror] ${String(e).slice(0, 500)}`));
    if (char.phone) cdp = await context.newCDPSession(page);

    result.videoStartAt = Date.now();
    await page.goto(args.url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForTimeout(2500);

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
    const history = [];
    const seenProblems = new Set();
    let prevAction = null;
    let consecutiveFailed = 0;
    const deadline = playerStart + PLAYER_TIME_MS;

    for (let step = 1; step <= MAX_STEPS; step++) {
      if (Date.now() >= deadline) {
        result.stopReason = 'time limit (4 min)';
        break;
      }
      const stepAt = Date.now();
      const shotName = `step-${String(step).padStart(2, '0')}.png`;
      const shotPath = join(pdir, shotName);
      const shot = await page.screenshot({ path: shotPath, type: 'png' });
      const dataUrl = `data:image/png;base64,${shot.toString('base64')}`;

      let modelRes;
      try {
        modelRes = await callModelRetry(
          apiKey,
          {
            system,
            userContent: [
              { type: 'text', text: userText(history) },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
            maxTokens: MAX_TOKENS,
          },
          (e, attempt) => {
            const msg = `player=${char.id} step=${step} model_retry attempt=${attempt + 1} error=${JSON.stringify(
              String(e).slice(0, 200),
            )}`;
            plog(msg);
            errors.push(`${char.id} step ${step}: ${String(e).slice(0, 160)}`);
          },
        );
      } catch (e) {
        result.errors.push(String(e).slice(0, 200));
        errors.push(`${char.id} step ${step}: ${String(e).slice(0, 160)}`);
        result.stopReason = 'model error: ' + String(e).slice(0, 160);
        break;
      }

      result.steps = step;
      const callEntry = recordCall('step', char.id, step, modelRes);
      result.modelTimes.push(modelRes.ms);
      result.tokens += modelRes.totalTokens || 0;
      if (modelRes.cost !== null) {
        result.costShown = true;
        result.cost += modelRes.cost;
      }
      if (!result.slowestCall || modelRes.ms > result.slowestCall.ms) {
        result.slowestCall = { ms: modelRes.ms, step, kind: 'step' };
      }

      const parsed = extractJson(modelRes.content);
      let action = normalizeAction(parsed, viewport, char);
      let parseNote = '';
      if (!action) {
        const rawSnippet = String(modelRes.content || '').replace(/\s+/g, ' ').slice(0, 120);
        parseNote = ` (invalid model output, treated as wait${rawSnippet ? `; raw=${JSON.stringify(rawSnippet)}` : '; empty content'})`;
        action = { action: 'wait', ms: char.id === 'impatient' ? 200 : 500 };
      }

      const prob = normalizeProblem(parsed?.problem);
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
        }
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
      const line = `player=${char.id} step=${step} action=${JSON.stringify(action)} model_ms=${modelRes.ms} tokens=${tokensStr}${costStr} model=${modelRes.model}${probStr}${shapeStr}${parseNote}`;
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
          break;
        }
      }
      if (char.id !== 'impatient' || action.action !== 'wait') prevAction = action;
      history.push(`step ${step}: ${JSON.stringify(action)}`);

      if (action.action === 'done') {
        const note = action.note || '';
        result.finalNote = note;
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
      await page.waitForTimeout(char.waitMs);
      if (Date.now() >= deadline) {
        result.stopReason = 'time limit (4 min)';
        break;
      }
    }

    if (!result.stopReason) {
      result.stopReason = result.steps >= MAX_STEPS ? `step limit (${MAX_STEPS})` : 'ended';
    }
  } catch (e) {
    result.errors.push(String(e).slice(0, 300));
    errors.push(`${char.id}: ${String(e).slice(0, 200)}`);
    result.stopReason = 'error: ' + String(e).slice(0, 200);
  } finally {
    result.videoEndAt = Date.now();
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

// ---------- join problems (text only) ----------

const JOIN_SYSTEM = `You join playtest problem notes from several AI players of the same web game.
Notes are JSON objects with id, player, step, kind (stuck|broken|confusing|slow), what, where, actions_before.
Group notes that describe the SAME problem (same cause, screen or behavior), even when worded differently.
Reply with ONLY one JSON object, no prose, no markdown:
{"groups":[{"title":"short problem title","kind":"stuck|broken|confusing|slow","note_ids":["id1","id2"],"steps_to_repeat":["short concrete step to reproduce"]}]}
Rules: every note id appears in exactly one group. kind is the most common kind in the group. Keep titles short and specific.`;

async function joinProblems(apiKey) {
  const out = {
    url: args.url,
    goal: args.goal,
    generated_at: new Date().toISOString(),
    players: playerResults.map((p) => ({
      id: p.id,
      character: p.character,
      finished: p.finished,
      steps: p.steps,
      stop_reason: p.stopReason,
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
  }));

  let joined = null;
  let joinError = null;
  try {
    const res = await callModelRetry(
      apiKey,
      {
        system: JOIN_SYSTEM,
        userContent: [{ type: 'text', text: `Problem notes:\n${JSON.stringify(payloadNotes, null, 1)}` }],
        maxTokens: MAX_TOKENS,
      },
      (e, attempt) => {
        appendFileSync(
          joinLogPath,
          `join_retry attempt=${attempt + 1} error=${JSON.stringify(String(e).slice(0, 200))}\n`,
        );
      },
    );
    recordCall('join', 'join', 0, res);
    appendFileSync(
      joinLogPath,
      `join model_ms=${res.ms} tokens=${res.promptTokens ?? '?'}in/${res.completionTokens ?? '?'}out/${res.totalTokens ?? '?'}total cost=${
        res.cost !== null ? res.cost.toFixed(6) : 'n/a'
      } model=${res.model}\n`,
    );
    const parsed = extractJson(res.content);
    if (parsed && Array.isArray(parsed.groups)) joined = parsed.groups;
    else joinError = 'join output not valid JSON';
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
    return `${n.player} step ${n.step}: ${before} -> ${n.what} (${n.where})`;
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

let browser = null;
let exitCode = 0;
let joinedOutput = null;

try {
  const apiKey = readApiKey();
  logLine(
    `swarm start url=${args.url} players=${roster.length} goal=${JSON.stringify(args.goal)} roster=${roster
      .map((r) => r.id)
      .join(',')}`,
  );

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

  const settled = await Promise.allSettled(roster.map((char) => runPlayer(browser, apiKey, char)));
  for (let i = 0; i < settled.length; i++) {
    const s = settled[i];
    if (s.status === 'fulfilled') {
      playerResults.push(s.value);
    } else {
      errors.push(`${roster[i].id}: ${String(s.reason).slice(0, 200)}`);
      playerResults.push({
        id: roster[i].id,
        character: roster[i].label,
        viewport: roster[i].phone ? PHONE_VIEWPORT : DESKTOP_VIEWPORT,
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
  // keep roster order for reports
  playerResults.sort((a, b) => roster.findIndex((r) => r.id === a.id) - roster.findIndex((r) => r.id === b.id));

  makeClips();
  joinedOutput = await joinProblems(apiKey);
} catch (e) {
  errors.push(String(e).slice(0, 300));
  exitCode = 1;
  console.error('Swarm error:', String(e).slice(0, 500));
} finally {
  if (browser) {
    try {
      await browser.close();
    } catch {
      // ignore close errors
    }
  }

  const total = totals();
  const durationS = Math.round((Date.now() - startedAt) / 1000);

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
  md.push(`- Errors: ${errors.length ? errors.join(' | ') : 'none'}`);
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
      md.push(`- Kind: ${g.kind}`);
      md.push(`- Players hit: ${g.players_hit} (${g.players.join(', ')})`);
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
  md.push('Files: `players/<id>/log.txt`, `players/<id>/step-*.png`, `players/<id>/clips/*.mp4`, `players/<id>/browser.log`, `problems.json`, `log.txt`.');
  md.push('');

  writeFileSync(resultPath, md.join('\n'));

  console.log('');
  console.log(`Swarm saved: ${runDir}`);
  console.log(
    `Players: ${playerResults.length} | finished: ${playerResults.filter((p) => p.finished).length} | problems: ${
      joinedOutput?.problems?.length ?? 0
    } | calls: ${total.callCount} | cost: ${
      total.costShown ? '$' + total.totalCost.toFixed(6) : 'n/a'
    } | slowest: ${total.slowest ? total.slowest.ms + 'ms' : 'n/a'}`,
  );
}

process.exit(exitCode);
