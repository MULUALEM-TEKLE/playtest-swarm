#!/usr/bin/env node
// Playtest Swarm — one AI player plays one web game level to the end.
// Usage: pnpm play <url> [--goal "..."]

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Keep Playwright browsers inside this folder (never install outside it).
const localBrowsers = resolve('.playwright-browsers');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(localBrowsers)) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = localBrowsers;
}
const { chromium } = await import('playwright');

const API_BASE = process.env.FIREWORKS_BASE_URL || 'https://api.fireworks.ai/inference/v1';
const MODEL = process.env.FIREWORKS_MODEL || 'auto';
const MAX_STEPS = 40;
const TIME_LIMIT_MS = 5 * 60 * 1000;
const VIEWPORT = { width: 1280, height: 800 };

const DEFAULT_GOAL =
  'Play Table 1 of Tablecloth Trick: click Play to start table 1, then grab the tablecloth ' +
  'and pull it away fast so the dishes stay on the table. When the level is won (a win/' +
  'complete screen or a Next button appears), answer done.';

function parseArgs(argv) {
  const out = { url: null, goal: DEFAULT_GOAL };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--goal' && argv[i + 1]) out.goal = argv[++i];
    else if (!out.url) out.url = argv[i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.url) {
  console.error('Usage: pnpm play <url> [--goal "..."]');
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

const startedAt = Date.now();
const runDir = resolve('_', 'runs', stamp());
mkdirSync(runDir, { recursive: true });
const logPath = join(runDir, 'log.txt');
const resultPath = join(runDir, 'result.md');
const browserLogPath = join(runDir, 'browser.log');

function logLine(line) {
  appendFileSync(logPath, line + '\n');
  console.log(line);
}

function browserLog(line) {
  appendFileSync(browserLogPath, line + '\n');
}

const SYSTEM_PROMPT = `You are an AI player playing a web game from a screenshot (${VIEWPORT.width}x${VIEWPORT.height} pixels).
Goal: ${args.goal}

Look at the screenshot and choose ONE next action. Reply with ONLY one JSON object, no prose, no markdown:
- {"action":"click","x":640,"y":576}
- {"action":"drag","x1":300,"y1":500,"x2":900,"y2":500,"duration":500}
- {"action":"key","key":"Space"}
- {"action":"wait","ms":1000}
- {"action":"done","note":"why the goal is complete"}
Coordinates are in screenshot pixels from the top-left. For a tablecloth pull: grab the cloth hem on one side and drag it quickly sideways off the table. Use done only when the goal is actually complete.`;

function extractJson(text) {
  if (!text) return null;
  let t = text.trim();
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

function normalizeAction(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const raw = String(obj.action ?? obj.type ?? obj.name ?? '').toLowerCase().trim();
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  if (raw === 'click' || raw === 'tap') {
    const x = num(obj.x ?? obj.x1);
    const y = num(obj.y ?? obj.y1);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { action: 'click', x: clamp(x, 0, VIEWPORT.width), y: clamp(y, 0, VIEWPORT.height) };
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
      x1: clamp(x1, 0, VIEWPORT.width),
      y1: clamp(y1, 0, VIEWPORT.height),
      x2: clamp(x2, 0, VIEWPORT.width),
      y2: clamp(y2, 0, VIEWPORT.height),
      duration: Math.round(duration),
    };
  }
  if (raw === 'key' || raw === 'press' || raw === 'keypress') {
    const key = String(obj.key ?? obj.value ?? '').trim();
    if (!key) return null;
    return { action: 'key', key };
  }
  if (raw === 'wait' || raw === 'sleep') {
    const ms = clamp(num(obj.ms ?? obj.duration ?? 1000) || 1000, 0, 5000);
    return { action: 'wait', ms: Math.round(ms) };
  }
  if (raw === 'done' || raw === 'finish' || raw === 'complete') {
    return { action: 'done', note: typeof obj.note === 'string' ? obj.note.slice(0, 300) : '' };
  }
  return null;
}

async function callModel(apiKey, dataUrl, history) {
  const userContent = [
    {
      type: 'text',
      text:
        (history.length
          ? `Previous actions:\n${history.slice(-5).join('\n')}\n\n`
          : '') + 'What is the one next action? Reply with only the JSON object.',
    },
    { type: 'image_url', image_url: { url: dataUrl } },
  ];
  const body = {
    model: MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ],
    max_tokens: 512,
  };
  const t0 = performance.now();
  const res = await fetch(`${API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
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

async function executeAction(page, action) {
  if (action.action === 'click') {
    await page.mouse.move(action.x, action.y);
    await page.mouse.click(action.x, action.y);
  } else if (action.action === 'drag') {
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
  } else if (action.action === 'key') {
    const k = action.key;
    const norm = k.length === 1 ? k : k[0].toUpperCase() + k.slice(1);
    await page.keyboard.press(norm);
  } else if (action.action === 'wait') {
    await page.waitForTimeout(action.ms);
  }
}

const stats = {
  steps: 0,
  done: false,
  doneNote: '',
  modelTimes: [],
  totalCost: 0,
  costShown: false,
  models: new Set(),
  totalTokens: 0,
  errors: [],
  webgpu: null,
  url: args.url,
  stopReason: '',
};

let browser = null;
let exitCode = 0;
try {
  const apiKey = readApiKey();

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
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    permissions: [],
  });
  const page = await context.newPage();
  page.on('console', (m) => browserLog(`[console.${m.type()}] ${m.text().slice(0, 500)}`));
  page.on('pageerror', (e) => browserLog(`[pageerror] ${String(e).slice(0, 500)}`));

  await page.goto(args.url, { waitUntil: 'load', timeout: 45_000 });
  await page.waitForTimeout(2500);

  // WebGPU check (tablecloth needs it)
  const gpu = await page.evaluate(async () => {
    if (!navigator.gpu) return { ok: false, why: 'navigator.gpu missing' };
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return { ok: false, why: 'no GPU adapter' };
      const info = adapter.info || {};
      return {
        ok: true,
        vendor: info.vendor || '',
        architecture: info.architecture || '',
        description: info.description || '',
      };
    } catch (e) {
      return { ok: false, why: String(e) };
    }
  });
  stats.webgpu = gpu;
  logLine(`webgpu=${JSON.stringify(gpu)} url=${args.url}`);
  if (!gpu.ok) {
    console.error(`WebGPU unavailable: ${gpu.why}`);
    if (new URL(args.url).hostname.endsWith('mulualem.com')) {
      const fallback = 'https://black-dots.mulualem.com/';
      console.error(`Falling back to another mulualem.com game: ${fallback}`);
      args.url = fallback;
      stats.url = fallback;
      args.goal = 'Play this game, score points or reach the end, then answer done.';
      await page.goto(fallback, { waitUntil: 'load', timeout: 45_000 });
      await page.waitForTimeout(2500);
    } else {
      throw new Error('WebGPU unavailable and URL is not on mulualem.com');
    }
  }

  const history = [];
  const deadline = startedAt + TIME_LIMIT_MS;

  for (let step = 1; step <= MAX_STEPS; step++) {
    if (Date.now() >= deadline) {
      stats.stopReason = 'time limit (5 min)';
      break;
    }
    const shotName = `step-${String(step).padStart(2, '0')}.png`;
    const shotPath = join(runDir, shotName);
    const shot = await page.screenshot({ path: shotPath, type: 'png' });
    const dataUrl = `data:image/png;base64,${shot.toString('base64')}`;

    let result;
    try {
      result = await callModel(apiKey, dataUrl, history);
    } catch (e) {
      // one retry
      stats.errors.push(String(e).slice(0, 200));
      await page.waitForTimeout(1000);
      try {
        result = await callModel(apiKey, dataUrl, history);
      } catch (e2) {
        stats.errors.push(String(e2).slice(0, 200));
        stats.stopReason = 'model error: ' + String(e2).slice(0, 160);
        break;
      }
    }

    stats.steps = step;
    stats.modelTimes.push(result.ms);
    stats.models.add(result.model);
    if (result.cost !== null) {
      stats.costShown = true;
      stats.totalCost += result.cost;
    }
    if (typeof result.totalTokens === 'number') stats.totalTokens += result.totalTokens;

    let action = normalizeAction(extractJson(result.content));
    let parseNote = '';
    if (!action) {
      parseNote = ' (invalid model output, treated as wait)';
      action = { action: 'wait', ms: 500 };
    }

    const tokensStr =
      result.totalTokens !== undefined
        ? `${result.promptTokens ?? '?'}in/${result.completionTokens ?? '?'}out/${result.totalTokens}total`
        : 'n/a';
    const costStr = result.cost !== null ? ` cost=$${result.cost.toFixed(6)}` : '';
    logLine(
      `step=${step} action=${JSON.stringify(action)} model_ms=${result.ms} tokens=${tokensStr}${costStr} model=${result.model}${parseNote}`,
    );

    history.push(`step ${step}: ${JSON.stringify(action)}`);

    if (action.action === 'done') {
      stats.done = true;
      stats.doneNote = action.note || '';
      stats.stopReason = 'done';
      break;
    }

    try {
      await executeAction(page, action);
    } catch (e) {
      stats.errors.push(`action failed: ${String(e).slice(0, 200)}`);
      logLine(`step=${step} action_error=${JSON.stringify(String(e).slice(0, 200))}`);
    }
    // let the game advance a little before the next screenshot
    await page.waitForTimeout(600);
    if (Date.now() >= deadline) {
      stats.stopReason = 'time limit (5 min)';
      break;
    }
  }

  if (!stats.stopReason) {
    stats.stopReason = stats.steps >= MAX_STEPS ? `step limit (${MAX_STEPS})` : 'ended';
  }
} catch (e) {
  stats.errors.push(String(e).slice(0, 300));
  stats.stopReason = 'error: ' + String(e).slice(0, 200);
  exitCode = 1;
  console.error('Run error:', String(e).slice(0, 500));
} finally {
  if (browser) {
    try {
      await browser.close();
    } catch {
      // ignore close errors
    }
  }
  const durationS = Math.round((Date.now() - startedAt) / 1000);
  const times = stats.modelTimes;
  const avg = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;
  const slowest = times.length ? Math.max(...times) : 0;
  const fastest = times.length ? Math.min(...times) : 0;

  const md = [
    `# Run result — ${runDir.split('/').pop()}`,
    '',
    `- URL: ${stats.url}`,
    `- Goal: ${args.goal}`,
    `- Finished (model said done): **${stats.done ? 'yes' : 'no'}**`,
    `- Stop reason: ${stats.stopReason}`,
    `- Steps: ${stats.steps}`,
    `- Duration: ${durationS}s`,
    `- WebGPU: ${JSON.stringify(stats.webgpu)}`,
    `- Model(s) returned: ${[...stats.models].join(', ') || 'n/a'}`,
    `- Model time: avg ${avg} ms, slowest ${slowest} ms, fastest ${fastest} ms`,
    `- Tokens total: ${stats.totalTokens}`,
    `- Cost shown by API: ${stats.costShown ? `$${stats.totalCost.toFixed(6)} total` : 'none shown'}`,
    `- Final note: ${stats.doneNote || '(none)'}`,
    `- Errors: ${stats.errors.length ? stats.errors.join(' | ') : 'none'}`,
    '',
    `Log: \`log.txt\`, screenshots: \`step-*.png\`, browser console: \`browser.log\`.`,
    '',
  ].join('\n');
  writeFileSync(resultPath, md);

  console.log('');
  console.log(`Run saved: ${runDir}`);
  console.log(
    `Finished: ${stats.done ? 'yes' : 'no'} | steps: ${stats.steps} | avg model: ${avg}ms | slowest: ${slowest}ms | cost: ${
      stats.costShown ? '$' + stats.totalCost.toFixed(6) : 'n/a'
    }`,
  );
}

process.exit(exitCode);
