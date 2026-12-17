// Live wall: a localhost-only page that shows every player's screen live in a grid.
// Frames are pushed by the swarm every 0.5 s; the page polls /state and fetches changed frames.

import http from 'node:http';

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Playtest Swarm — live wall</title>
<style>
  :root {
    --bg: #070a10;
    --panel: #0e131d;
    --line: rgba(148, 163, 184, .16);
    --text: #e6edf7;
    --muted: #8b98ad;
    --accent: #ff7a1a;
    --red: #ff3b30;
    --green: #2ecc71;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); overflow: hidden; }
  body {
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    background:
      radial-gradient(1100px 520px at 12% -10%, rgba(255, 122, 26, .14), transparent 60%),
      radial-gradient(900px 500px at 100% 0%, rgba(56, 130, 246, .12), transparent 60%),
      var(--bg);
    display: flex; flex-direction: column;
  }
  header {
    flex: 0 0 auto;
    display: flex; align-items: center; gap: 18px;
    padding: 12px 22px 10px;
    border-bottom: 1px solid var(--line);
    background: rgba(7, 10, 16, .72);
    backdrop-filter: blur(10px);
  }
  .brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
  .live-dot {
    width: 11px; height: 11px; border-radius: 50%; background: var(--red);
    box-shadow: 0 0 0 0 rgba(255, 59, 48, .6); animation: pulse 1.6s infinite;
    flex: 0 0 auto;
  }
  @keyframes pulse {
    0% { box-shadow: 0 0 0 0 rgba(255, 59, 48, .55); }
    70% { box-shadow: 0 0 0 10px rgba(255, 59, 48, 0); }
    100% { box-shadow: 0 0 0 0 rgba(255, 59, 48, 0); }
  }
  .title { font-size: 18px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; white-space: nowrap; }
  .title span { color: var(--accent); }
  .game { font-size: 14px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .spacer { flex: 1 1 auto; }
  .stats { display: flex; align-items: center; gap: 22px; flex: 0 0 auto; }
  .stat { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.15; }
  .stat b { font-size: 17px; font-variant-numeric: tabular-nums; }
  .stat i { font-style: normal; font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); }
  .stat.red b { color: var(--red); }
  .stat.green b { color: var(--green); }
  #grid {
    flex: 1 1 auto; min-height: 0;
    display: flex; flex-wrap: wrap; align-content: center; justify-content: center;
    gap: 12px; padding: 10px 16px 8px; overflow: hidden;
  }
  .tile {
    position: relative; flex: 0 0 auto; min-width: 0; min-height: 0;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 13px;
    overflow: hidden;
    display: flex; flex-direction: column;
    box-shadow: 0 10px 26px rgba(0, 0, 0, .35);
    transition: border-color .2s ease, box-shadow .2s ease;
  }
  .tile-head {
    flex: 0 0 auto;
    display: flex; align-items: center; gap: 8px;
    padding: 7px 10px 6px;
    background: rgba(255, 255, 255, .025);
    border-bottom: 1px solid var(--line);
  }
  .pname { font-size: 13.5px; font-weight: 700; letter-spacing: .01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pstep { margin-left: auto; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .screen-wrap { position: relative; flex: 1 1 auto; min-height: 0; background: #04060a; overflow: hidden; }
  .screen-wrap .bg {
    position: absolute; inset: -24px;
    background-size: cover; background-position: center;
    filter: blur(22px) saturate(1.25); opacity: .32; transform: scale(1.06);
  }
  .screen-wrap img { position: relative; width: 100%; height: 100%; object-fit: contain; display: block; }
  .screen-wrap img.pending { visibility: hidden; }
  .thought {
    position: absolute; left: 0; right: 0; bottom: 0;
    padding: 18px 10px 7px;
    background: linear-gradient(to top, rgba(3, 6, 11, .94), rgba(3, 6, 11, .55) 62%, transparent);
    font-size: 12.5px; line-height: 1.3; color: #d7e0ee;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .thought b { color: var(--accent); font-weight: 700; }
  .badge {
    position: absolute; top: 8px; right: 8px;
    display: none; align-items: center; gap: 5px;
    padding: 4px 8px; border-radius: 999px;
    background: var(--red); color: #fff;
    font-size: 10.5px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase;
    box-shadow: 0 4px 16px rgba(255, 59, 48, .5);
  }
  .tile.problem .badge { display: inline-flex; }
  .tile.problem {
    border-color: rgba(255, 59, 48, .85);
    box-shadow: 0 0 0 2px rgba(255, 59, 48, .35), 0 0 34px rgba(255, 59, 48, .28), 0 10px 26px rgba(0, 0, 0, .35);
  }
  .flash {
    position: absolute; inset: 0; pointer-events: none; opacity: 0;
    background: radial-gradient(circle at 50% 50%, rgba(255, 59, 48, .42), rgba(255, 59, 48, .08) 70%);
  }
  .tile.flashing .flash { animation: flashAnim 1.5s ease-out; }
  @keyframes flashAnim {
    0% { opacity: 1; }
    100% { opacity: 0; }
  }
  .tile.done .pstep { color: var(--green); }
  .empty { flex: 1 1 100%; display: grid; place-items: center; color: var(--muted); font-size: 18px; }
  footer {
    flex: 0 0 auto; padding: 6px 22px 8px;
    font-size: 11px; color: #64748b; display: flex; justify-content: space-between;
  }
</style>
</head>
<body>
<header>
  <div class="brand">
    <div class="live-dot"></div>
    <div class="title">Playtest <span>Swarm</span></div>
  </div>
  <div class="game" id="game"></div>
  <div class="spacer"></div>
  <div class="stats">
    <div class="stat"><b id="players">0</b><i>players</i></div>
    <div class="stat"><b id="elapsed">0:00</b><i>elapsed</i></div>
    <div class="stat green"><b id="done">0</b><i>done</i></div>
    <div class="stat red"><b id="problems">0</b><i>problems noted</i></div>
  </div>
</header>
<div id="grid"><div class="empty">Waiting for the swarm…</div></div>
<footer>
  <span>Played by AI players on Fireworks Nexus Auto (open models)</span>
  <span id="stamp">live</span>
</footer>
<script>
  const grid = document.getElementById('grid');
  const tiles = new Map();
  const lastProblem = new Map();
  const lastFrame = new Map();
  let built = false;
  let lastPlayers = [];

  function layout(players) {
    const n = Math.max(1, players.length);
    const headH = 30;
    const gap = 12;
    const header = document.querySelector('header').offsetHeight;
    const footer = document.querySelector('footer').offsetHeight;
    const W = window.innerWidth - 32;
    const H = window.innerHeight - header - footer - 18;
    let best = { cols: n, w: 200, h: 200, score: 0 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const maxW = (W - (cols - 1) * gap) / cols;
      const maxH = (H - (rows - 1) * gap) / rows;
      if (maxW < 80 || maxH < 80) continue;
      const hFromW = maxW / 1.6 + headH;
      let w, h;
      if (hFromW <= maxH) {
        w = maxW;
        h = hFromW;
      } else {
        h = maxH;
        w = Math.max(80, (maxH - headH) * 1.6);
      }
      // Prefer the layout with the largest tile area.
      const score = w * h;
      if (score > best.score) best = { cols, w, h, score };
    }
    grid.style.gap = gap + 'px';
    for (const p of players) {
      const t = tiles.get(p.id);
      if (!t) continue;
      t.el.style.width = Math.floor(best.w) + 'px';
      t.el.style.height = Math.floor(best.h) + 'px';
    }
  }

  function fmtTime(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function build(players) {
    grid.innerHTML = '';
    tiles.clear();
    for (const p of players) {
      const el = document.createElement('div');
      el.className = 'tile';
      el.innerHTML =
        '<div class="tile-head"><div class="pname"></div><div class="pstep"></div></div>' +
        '<div class="screen-wrap"><div class="bg"></div><img alt=""><div class="badge">problem</div><div class="flash"></div>' +
        '<div class="thought"><b>›</b> <span class="ttext">starting…</span></div></div>';
      el.querySelector('.pname').textContent =
        p.id === p.name.toLowerCase() ? p.name : p.name + ' · ' + p.id;
      tiles.set(p.id, {
        el,
        step: el.querySelector('.pstep'),
        img: el.querySelector('img'),
        bg: el.querySelector('.bg'),
        badge: el.querySelector('.badge'),
        thought: el.querySelector('.ttext'),
      });
      const imgEl = el.querySelector('img');
      imgEl.classList.add('pending');
      imgEl.addEventListener('load', () => imgEl.classList.remove('pending'));
      imgEl.addEventListener('error', () => imgEl.classList.add('pending'));
      grid.appendChild(el);
    }
    layout(players);
    built = true;
  }
  window.addEventListener('resize', () => {
    if (built && lastPlayers.length) layout(lastPlayers);
  });

  async function tick() {
    try {
      const res = await fetch('/state', { cache: 'no-store' });
      const s = await res.json();
      if (!built || tiles.size !== s.players.length) build(s.players);
      lastPlayers = s.players;
      document.getElementById('game').textContent = s.url;
      document.getElementById('players').textContent = s.players.length;
      document.getElementById('elapsed').textContent = fmtTime(s.now - s.startedAt);
      document.getElementById('problems').textContent = s.problemsTotal;
      document.getElementById('done').textContent = s.players.filter(p => p.status === 'done').length;
      for (const p of s.players) {
        const t = tiles.get(p.id);
        if (!t) continue;
        t.step.textContent =
          p.status === 'playing' ? 'step ' + p.step : p.status === 'queued' ? 'queued' : p.status + ' · ' + p.step;
        t.el.classList.toggle('done', p.status === 'done');
        t.thought.textContent = p.thought || '';
        if (lastFrame.get(p.id) !== p.frameVersion) {
          lastFrame.set(p.id, p.frameVersion);
          if (p.frameVersion > 0) {
            const src = '/frame/' + encodeURIComponent(p.id) + '?v=' + p.frameVersion;
            t.img.classList.add('pending');
            t.img.src = src;
            t.bg.style.backgroundImage = 'url(' + src + ')';
          }
        }
        const fresh = p.problemAt && p.problemAt > Date.now() - 9000;
        t.el.classList.toggle('problem', !!fresh);
        if (fresh) t.badge.textContent = 'problem';
        if (p.problemAt && lastProblem.get(p.id) !== p.problemAt) {
          lastProblem.set(p.id, p.problemAt);
          t.el.classList.remove('flashing');
          void t.el.offsetWidth;
          t.el.classList.add('flashing');
          setTimeout(() => t.el.classList.remove('flashing'), 1600);
        }
      }
    } catch (e) {
      document.getElementById('stamp').textContent = 'reconnecting…';
      return;
    }
    document.getElementById('stamp').textContent = 'live · 0.5 s frames';
  }
  tick();
  setInterval(tick, 500);
</script>
</body>
</html>`;

function oneLine(s, max = 180) {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

export async function startLiveServer({ url, roster }) {
  const players = new Map();
  for (const r of roster) {
    players.set(r.id, {
      id: r.id,
      name: r.label,
      viewport: r.phone ? '390x844' : r.wide ? '3440x1080' : '1280x800',
      thought: 'loading…',
      step: 0,
      status: 'loading',
      frameVersion: 0,
      problemAt: 0,
      problemText: '',
    });
  }
  const frames = new Map();
  const startedAt = Date.now();
  let problemsTotal = 0;

  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/') {
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(PAGE);
        return;
      }
      if (u.pathname === '/state') {
        const body = JSON.stringify({
          url,
          startedAt,
          now: Date.now(),
          problemsTotal,
          players: [...players.values()],
        });
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        });
        res.end(body);
        return;
      }
      if (u.pathname.startsWith('/frame/')) {
        const id = decodeURIComponent(u.pathname.slice('/frame/'.length));
        const buf = frames.get(id);
        if (!buf) {
          res.writeHead(404);
          res.end('no frame');
          return;
        }
        res.writeHead(200, {
          'content-type': 'image/jpeg',
          'cache-control': 'no-store',
          'content-length': buf.length,
        });
        res.end(buf);
        return;
      }
      res.writeHead(404);
      res.end('not found');
    } catch {
      res.writeHead(500);
      res.end('error');
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  const localUrl = `http://127.0.0.1:${port}`;

  return {
    port,
    url: localUrl,
    pushFrame(id, buf) {
      const p = players.get(id);
      if (!p) return;
      frames.set(id, buf);
      p.frameVersion++;
    },
    pushThought(id, text) {
      const p = players.get(id);
      if (!p) return;
      p.thought = oneLine(text);
    },
    pushStep(id, step) {
      const p = players.get(id);
      if (!p) return;
      p.step = step;
    },
    pushStatus(id, status) {
      const p = players.get(id);
      if (!p) return;
      p.status = oneLine(status, 40);
    },
    pushProblem(id, what) {
      const p = players.get(id);
      if (!p) return;
      p.problemAt = Date.now();
      p.problemText = oneLine(what);
      p.thought = 'PROBLEM: ' + oneLine(what, 160);
      problemsTotal++;
    },
    close() {
      return new Promise((resolve) => {
        try {
          server.close(() => resolve());
          server.closeAllConnections?.();
        } catch {
          resolve();
        }
      });
    },
  };
}
