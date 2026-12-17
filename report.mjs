#!/usr/bin/env node
// Build (or open) the self-contained report page for a swarm run.
// Usage:
//   pnpm report                 -> opens the newest run's report.html (builds it if needed)
//   pnpm report <runDir>        -> opens that run's report.html
//   node report.mjs --build <runDir>  -> builds only (used by swarm.mjs)

import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SEV_RANK = { blocker: 0, major: 1, minor: 2 };

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function latestScreenshot(runDir, playerId) {
  const dir = join(runDir, 'players', playerId);
  if (!existsSync(dir)) return null;
  try {
    const files = readdirSync(dir)
      .filter((f) => /^step-\d+\.png$/.test(f))
      .sort();
    if (!files.length) return null;
    return `players/${playerId}/${files[files.length - 1]}`;
  } catch {
    return null;
  }
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function sevOf(p) {
  const s = String(p.severity || '').toLowerCase();
  if (s === 'blocker' || s === 'major' || s === 'minor') return s;
  if (p.kind === 'broken' || p.kind === 'stuck') return 'major';
  return 'minor';
}

function verdictOf(p) {
  const v = p.verification?.verdict;
  if (v === 'confirmed' || v === 'not_reproduced' || v === 'tester_error') return v;
  return 'not_reproduced';
}

export function buildReport(runDir) {
  const pjPath = join(runDir, 'problems.json');
  if (!existsSync(pjPath)) throw new Error(`No problems.json in ${runDir}`);
  const data = JSON.parse(readFileSync(pjPath, 'utf8'));
  const players = Array.isArray(data.players) ? data.players : [];
  const problems = Array.isArray(data.problems) ? data.problems : [];
  const counts = data.counts || {
    found: problems.length,
    confirmed: problems.filter((p) => verdictOf(p) === 'confirmed').length,
    not_reproduced: problems.filter((p) => verdictOf(p) === 'not_reproduced').length,
    tester_error: problems.filter((p) => verdictOf(p) === 'tester_error').length,
  };

  const confirmed = problems
    .filter((p) => verdictOf(p) === 'confirmed')
    .sort(
      (a, b) =>
        SEV_RANK[sevOf(a)] - SEV_RANK[sevOf(b)] ||
        (b.players_hit || 0) - (a.players_hit || 0) ||
        String(a.title).localeCompare(String(b.title)),
    );
  const top = confirmed.slice(0, 5);

  const costStr = data.cost_shown && typeof data.cost === 'number' ? `$${data.cost.toFixed(4)}` : 'n/a';
  const durStr = data.duration_s != null ? `${data.duration_s} s` : 'n/a';
  const finished = players.filter((p) => p.finished).length;

  const cardsHtml = top.length
    ? top
        .map((p, i) => {
          const sev = sevOf(p);
          const clip = p.verification?.clip || (Array.isArray(p.clips) ? p.clips[0] : null);
          const steps = Array.isArray(p.steps_to_repeat) ? p.steps_to_repeat.slice(0, 5) : [];
          const fix = p.fix || p.verification?.fix || '';
          const reason = p.verification?.reason || '';
          const hitList = Array.isArray(p.players) ? p.players.join(', ') : '';
          return `
      <article class="card">
        <div class="card-top">
          <span class="num">${i + 1}</span>
          <span class="sev ${sev}">${esc(sev)}</span>
          <span class="hits">${p.players_hit || 1} player${(p.players_hit || 1) === 1 ? '' : 's'} hit</span>
          <span class="kind">${esc(p.kind || 'problem')}</span>
        </div>
        <h2>${esc(p.title)}</h2>
        <div class="card-grid">
          <div class="clipbox">
            ${
              clip
                ? `<video controls muted loop playsinline preload="metadata" src="${esc(clip)}"></video>`
                : `<div class="nocip">no clip</div>`
            }
            <div class="cliplabel">${clip ? `checker clip · ${esc(p.verification?.checker || 'checker')}` : 'no clip'}</div>
          </div>
          <div class="card-body">
            <div class="meta">Confirmed by a fresh checker${reason ? `: “${esc(reason)}”` : ''}${hitList ? ` · reported by ${esc(hitList)}` : ''}</div>
            <h3>Steps to repeat</h3>
            <ol>${steps.map((s) => `<li>${esc(s)}</li>`).join('') || '<li>(no steps recorded)</li>'}</ol>
            <div class="fix"><b>Fix idea:</b> ${esc(fix || 'Inspect the clip and fix the blocked control.')}</div>
          </div>
        </div>
      </article>`;
        })
        .join('\n')
    : `<div class="empty">No confirmed problems in this run.</div>`;

  const wallHtml = players
    .map((p) => {
      const shot = p.final_screenshot || latestScreenshot(runDir, p.id);
      const status = p.finished ? 'finished' : p.gave_up ? 'gave up' : 'stopped';
      return `
      <div class="wall-tile">
        ${shot ? `<img src="${esc(shot)}" alt="${esc(p.id)} final screen">` : `<div class="noshot">no screen</div>`}
        <div class="wall-name"><b>${esc(p.id)}</b><span>${esc(p.character || '')} · ${esc(status)} · ${p.steps ?? 0} steps</span></div>
      </div>`;
    })
    .join('\n');

  const ledgerHtml = problems
    .map((p) => {
      const v = verdictOf(p);
      const sev = sevOf(p);
      return `<tr>
        <td>${esc(p.title)}</td>
        <td><span class="sev ${sev}">${esc(sev)}</span></td>
        <td class="c">${p.players_hit || 1}</td>
        <td><span class="verdict ${v}">${esc(v.replace('_', ' '))}</span></td>
        <td class="reason">${esc(p.verification?.reason || '')}</td>
      </tr>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Playtest Swarm report — ${esc(hostOf(data.url || ''))}</title>
<style>
  :root {
    --bg: #070a10; --panel: #0e131d; --panel2: #111827; --line: rgba(148,163,184,.16);
    --text: #e6edf7; --muted: #8b98ad; --accent: #ff7a1a;
    --red: #ff4d43; --amber: #f5a524; --gray: #94a3b8; --green: #2ecc71;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0; color: var(--text);
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    background:
      radial-gradient(1100px 520px at 10% -10%, rgba(255,122,26,.13), transparent 60%),
      radial-gradient(900px 500px at 100% 0%, rgba(56,130,246,.10), transparent 60%),
      var(--bg);
    line-height: 1.45;
  }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 34px 22px 46px; }
  header.top { display: flex; flex-wrap: wrap; gap: 18px; align-items: flex-end; justify-content: space-between; margin-bottom: 18px; }
  .eyebrow { font-size: 11px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); font-weight: 800; }
  h1 { margin: 4px 0 4px; font-size: 32px; line-height: 1.1; letter-spacing: -.02em; }
  .url { color: var(--muted); font-size: 14px; word-break: break-all; }
  .url b { color: var(--text); }
  .headline-counts { display: flex; gap: 10px; flex-wrap: wrap; }
  .pill {
    background: var(--panel); border: 1px solid var(--line); border-radius: 999px;
    padding: 7px 13px; font-size: 13px; color: var(--muted); white-space: nowrap;
  }
  .pill b { color: var(--text); font-variant-numeric: tabular-nums; }
  .pill.good b { color: var(--green); }
  .stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 10px; margin: 18px 0 26px; }
  .stat { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 11px 13px; }
  .stat i { display: block; font-style: normal; font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); margin-bottom: 3px; }
  .stat b { display: block; font-size: 19px; font-variant-numeric: tabular-nums; line-height: 1.2; }
  .stat small { display: block; color: var(--muted); font-size: 11px; margin-top: 2px; }
  h2.section { font-size: 13px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); margin: 30px 0 12px; font-weight: 800; }
  .card {
    background: linear-gradient(180deg, rgba(255,255,255,.02), transparent), var(--panel);
    border: 1px solid var(--line); border-radius: 16px; padding: 16px 18px 18px; margin-bottom: 16px;
    box-shadow: 0 12px 30px rgba(0,0,0,.28);
  }
  .card-top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
  .num { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; background: rgba(255,122,26,.16); color: var(--accent); font-weight: 800; font-size: 13px; }
  .sev { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
  .sev.blocker { background: rgba(255,77,67,.18); color: #ff7a72; border: 1px solid rgba(255,77,67,.4); }
  .sev.major { background: rgba(245,165,36,.15); color: #ffc45c; border: 1px solid rgba(245,165,36,.38); }
  .sev.minor { background: rgba(148,163,184,.14); color: #c3cfdf; border: 1px solid rgba(148,163,184,.3); }
  .hits, .kind { font-size: 12px; color: var(--muted); }
  .hits { font-weight: 700; color: #cfd9e8; }
  .card h2 { margin: 2px 0 12px; font-size: 21px; letter-spacing: -.01em; }
  .card-grid { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 18px; align-items: start; }
  .clipbox { background: #04060a; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  .clipbox video { display: block; width: 100%; aspect-ratio: 16 / 10; background: #000; }
  .nocip { aspect-ratio: 16 / 10; display: grid; place-items: center; color: var(--muted); font-size: 13px; }
  .cliplabel { padding: 6px 10px; font-size: 11px; color: var(--muted); border-top: 1px solid var(--line); }
  .meta { font-size: 12.5px; color: var(--muted); margin-bottom: 10px; }
  .card-body h3 { margin: 0 0 5px; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); }
  .card-body ol { margin: 0 0 12px; padding-left: 20px; font-size: 13.5px; color: #d7e0ee; }
  .card-body li { margin-bottom: 4px; }
  .fix { font-size: 13.5px; background: rgba(46,204,113,.07); border: 1px solid rgba(46,204,113,.22); border-radius: 10px; padding: 9px 11px; color: #d9f5e5; }
  .fix b { color: #7ee2a8; }
  .empty { background: var(--panel); border: 1px dashed var(--line); border-radius: 14px; padding: 30px; text-align: center; color: var(--muted); }
  .wall { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
  .wall-tile { background: var(--panel); border: 1px solid var(--line); border-radius: 11px; overflow: hidden; }
  .wall-tile img { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: cover; object-position: top center; background: #04060a; }
  .noshot { aspect-ratio: 16 / 10; display: grid; place-items: center; color: var(--muted); font-size: 12px; background: #04060a; }
  .wall-name { padding: 7px 9px 8px; display: flex; flex-direction: column; gap: 1px; }
  .wall-name b { font-size: 12.5px; }
  .wall-name span { font-size: 10.5px; color: var(--muted); }
  table.ledger { width: 100%; border-collapse: collapse; font-size: 13px; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  table.ledger th { text-align: left; font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); padding: 9px 11px; border-bottom: 1px solid var(--line); background: rgba(255,255,255,.02); }
  table.ledger td { padding: 9px 11px; border-bottom: 1px solid rgba(148,163,184,.08); vertical-align: top; }
  table.ledger tr:last-child td { border-bottom: 0; }
  table.ledger td.c { text-align: center; }
  table.ledger td.reason { color: var(--muted); font-size: 12px; }
  .verdict { font-size: 11px; font-weight: 700; }
  .verdict.confirmed { color: var(--green); }
  .verdict.not_reproduced { color: var(--gray); }
  .verdict.tester_error { color: var(--amber); }
  footer { margin-top: 34px; padding-top: 16px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; color: var(--muted); font-size: 12.5px; }
  footer b { color: var(--text); }
  @media (max-width: 820px) {
    .stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .card-grid { grid-template-columns: 1fr; }
    h1 { font-size: 26px; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div>
      <div class="eyebrow">Playtest Swarm · verified report</div>
      <h1>${esc(hostOf(data.url || 'Swarm report'))}</h1>
      <div class="url"><b>${esc(data.url || '')}</b>${data.goal ? ` · goal: ${esc(data.goal)}` : ''}</div>
    </div>
    <div class="headline-counts">
      <div class="pill"><b>${counts.found}</b> found</div>
      <div class="pill good"><b>${counts.confirmed}</b> confirmed</div>
      <div class="pill"><b>${counts.not_reproduced}</b> not reproduced</div>
      <div class="pill"><b>${counts.tester_error}</b> tester error</div>
    </div>
  </header>

  <div class="stats">
    <div class="stat"><i>Players</i><b>${players.length}</b><small>${finished} finished</small></div>
    <div class="stat"><i>Run time</i><b>${esc(durStr)}</b><small>${data.call_count || 0} model calls</small></div>
    <div class="stat"><i>Cost</i><b>${esc(costStr)}</b><small>${data.tokens ? Number(data.tokens).toLocaleString() + ' tokens' : ''}</small></div>
    <div class="stat"><i>Found</i><b>${counts.found}</b><small>joined problems</small></div>
    <div class="stat"><i>Confirmed</i><b>${counts.confirmed}</b><small>reproduced by a checker</small></div>
    <div class="stat"><i>Retry rate</i><b>${data.retries ? esc(String(data.retries_rate_pct ?? data.retries.retry_rate_pct ?? 0) + '%') : 'n/a'}</b><small>${data.peak_mem_mb ? 'peak ' + data.peak_mem_mb + ' MB' : 'parse + network'}</small></div>
  </div>

  <h2 class="section">Top 5 confirmed problems</h2>
  ${cardsHtml}

  <h2 class="section">Verification ledger — every joined problem</h2>
  <table class="ledger">
    <thead><tr><th>Problem</th><th>Severity</th><th>Players</th><th>Verdict</th><th>Checker note</th></tr></thead>
    <tbody>${ledgerHtml || '<tr><td colspan="5">No problems reported.</td></tr>'}</tbody>
  </table>

  <h2 class="section">Player wall — final screen of every player</h2>
  <div class="wall">${wallHtml || '<div class="empty">No players.</div>'}</div>

  <footer>
    <span><b>Played by AI players on Fireworks Nexus Auto (open models)</b></span>
    <span>Generated ${esc(data.generated_at || '')} · clips are relative files in this run folder</span>
  </footer>
</div>
</body>
</html>
`;

  const outPath = join(runDir, 'report.html');
  writeFileSync(outPath, html);
  return outPath;
}

function newestRunDir() {
  const runsRoot = resolve('_', 'runs');
  if (!existsSync(runsRoot)) throw new Error('No _/runs folder yet — run pnpm swarm first.');
  const dirs = readdirSync(runsRoot)
    .map((d) => join(runsRoot, d))
    .filter((d) => {
      try {
        return statSync(d).isDirectory() && existsSync(join(d, 'problems.json'));
      } catch {
        return false;
      }
    })
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!dirs.length) throw new Error('No run with problems.json found in _/runs.');
  return dirs[0];
}

function openPath(p) {
  try {
    execFileSync('open', [p], { stdio: 'ignore' });
  } catch {
    console.log(p);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const argv = process.argv.slice(2);
  const buildOnly = argv.includes('--build');
  const argDir = argv.find((a) => !a.startsWith('--'));
  const runDir = argDir ? resolve(argDir) : newestRunDir();
  const reportPath = join(runDir, 'report.html');
  const built = buildReport(runDir);
  console.log(`Report: ${built}`);
  if (!buildOnly) openPath(reportPath);
}
