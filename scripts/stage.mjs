// Stage recorder: a headless Chrome page, filmed by Playwright, that looks like a desktop with
// a header (title + live UTC clock), an optional browser pane (a real site in an iframe),
// a terminal pane (real commands, real output, secrets masked), a caption bar and title cards.
//
//   const { record } = await import(process.env.HOME + '/.agents/skills/demo-videos/scripts/stage.mjs');
//   await record('01-demo', 'Demo · what it shows', async (s) => { await s.run('ls -la'); }, { outDir: 'videos' });
import { chromium } from 'playwright-core';
import http from 'node:http';
import https from 'node:https';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { sleep, HOME, findChrome, loadEnvFile, makeMasker, finalize, prepOut, waitForAnswer, bbox, makeTranscript, stripTags } from './common.mjs';

const html = ({ W, H, tag, accent }) => `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box} body{margin:0;width:${W}px;height:${H}px;background:#0b0f14;color:#e6edf3;font-family:Inter,"Segoe UI",system-ui,sans-serif;overflow:hidden}
#hdr{height:44px;display:flex;align-items:center;gap:14px;padding:0 18px;background:#161b22;border-bottom:1px solid #30363d;font-size:16px}
#hdr .tag{background:${accent};color:#fff;border-radius:6px;padding:3px 9px;font-weight:600;font-size:13px} #hdr .tag:empty{display:none}
#hdr #title{font-weight:600} #clock{margin-left:auto;font-family:ui-monospace,Menlo,monospace;color:#7ee787}
#main{position:absolute;top:44px;bottom:110px;left:0;right:0;display:flex;gap:10px;padding:10px}
body.nocap #main{bottom:0} body.nocap #cap{display:none} body.noclock #clock{display:none}
#browser{display:none;flex:0 0 58%;flex-direction:column;border:1px solid #30363d;border-radius:8px;overflow:hidden;background:#fff;position:relative}
body.bonly #browser{flex:1} body.bonly #term{display:none}
#browser .bar{height:34px;background:#e8eaed;display:flex;align-items:center;padding:0 10px;gap:8px;color:#333;font-size:14px}
#browser .dots span{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px;background:#ccc}
#url{flex:1;background:#fff;border-radius:14px;padding:4px 12px;font-family:ui-monospace,monospace;font-size:13px;white-space:nowrap;overflow:hidden}
#frame{flex:1;border:0;width:100%;background:#fff}
#term{flex:1;border:1px solid #30363d;border-radius:8px;background:#0d1117;display:flex;flex-direction:column;overflow:hidden}
#term .bar{height:34px;background:#161b22;display:flex;align-items:center;padding:0 12px;font-size:13px;color:#8b949e}
#tout{flex:1;padding:12px 14px;font-family:"JetBrains Mono",ui-monospace,Menlo,monospace;font-size:var(--fs,15px);line-height:1.45;white-space:pre-wrap;word-break:break-all;overflow:hidden}
.c{color:#8b949e;font-style:italic} .p{color:#7ee787} .cmd{color:#e6edf3} .err{color:#ff7b72} .o{color:#c9d1d9} .ok{color:#7ee787}
.hl{background:rgba(255,214,0,.22);outline:2px solid #ffd600;border-radius:3px}
.api{display:block;border:1px solid ${accent};border-radius:6px;margin:6px 0;padding:8px 10px;background:#161029}
.api b{color:#d2a8ff}
#cap{position:absolute;left:0;right:0;bottom:0;height:110px;background:#161b22;border-top:3px solid ${accent};display:flex;align-items:center;padding:0 26px;font-size:24px;line-height:1.3}
#cap .who{color:#d2a8ff;font-weight:700;margin-right:12px;white-space:nowrap}
#card{position:absolute;inset:0;background:#0b0f14;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:60px;z-index:40}
#card h1{font-size:46px;margin:0 0 18px} #card p{font-size:24px;color:#c9d1d9;max-width:1100px;line-height:1.45;margin:6px 0}
#card .k{color:#d2a8ff} #card code{font-family:ui-monospace,monospace;color:#7ee787}
#cursor{position:absolute;width:22px;height:22px;border-radius:50%;background:rgba(255,80,80,.55);border:2px solid #fff;z-index:20;display:none;transition:all .5s ease;pointer-events:none}
.box{position:absolute;border:3px solid #ff3b30;border-radius:6px;z-index:15;pointer-events:none;box-shadow:0 0 0 4px rgba(255,59,48,.25)}
.boxlbl{position:absolute;background:#ff3b30;color:#fff;font-weight:700;font-size:15px;padding:3px 8px;border-radius:4px;z-index:16;white-space:nowrap}
</style></head><body>
<div id="hdr"><span class="tag">${tag}</span><span id="title"></span><span id="clock"></span></div>
<div id="main">
 <div id="browser"><div class="bar"><span class="dots"><span></span><span></span><span></span></span><div id="url"></div></div><iframe id="frame"></iframe></div>
 <div id="term"><div class="bar" id="tbar"></div><div id="tout"></div></div>
</div>
<div id="cap"><span class="who">▶</span><span id="captext"></span></div>
<div id="card"></div><div id="cursor"></div>
<script>
setInterval(()=>{document.getElementById('clock').textContent=new Date().toISOString().replace('T',' ').slice(0,19)+' UTC'},200);
window.esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
window.add=(html)=>{const t=document.getElementById('tout');t.insertAdjacentHTML('beforeend',html);t.scrollTop=t.scrollHeight;
  while(t.scrollHeight>t.clientHeight+4&&t.firstChild){t.removeChild(t.firstChild)}};
</script></body></html>`;

/**
 * record(name, title, fn, opts) -> path of the .mp4
 * opts: outDir (default cwd), cwd (default cwd; where commands run), envFile (loaded for commands),
 *       secrets (strings or env var names to mask; names that look secret are masked anyway),
 *       proxy (origin, e.g. 'http://localhost:3000' or 'https://app.example.com': served same-origin to the stage
 *              so cookies/localStorage work and X-Frame-Options/CSP frame-ancestors don't block the iframe),
 *       width/height (1440x900), tag (header badge text, '' hides), accent (#6e40c9), captions (true),
 *       clock (true), fontSize (15), waitDir (outDir/.wait), fps (25), crf (23),
 *       transcript (false; or set $DEMO_TRANSCRIPT=1): also write <name>.transcript.txt, a masked text log of the take
 */
export async function record(name, title, fn, opts = {}) {
  const W = opts.width ?? 1440, H = opts.height ?? 900;
  loadEnvFile(opts.envFile);
  const { dir, tmp, out } = prepOut(name, opts.outDir);
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: tmp, size: { width: W, height: H } } });
  const HTML = html({ W, H, tag: opts.tag ?? '', accent: opts.accent ?? '#6e40c9' });
  const upstream = opts.proxy ? new URL(opts.proxy) : null;
  const srv = http.createServer((req, res) => {
    if (req.url === '/__stage') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HTML); }
    if (!upstream) { res.writeHead(404); return res.end(); }
    const lib = upstream.protocol === 'https:' ? https : http;
    const up = lib.request(new URL(req.url, upstream), { method: req.method, headers: { ...req.headers, host: upstream.host, 'accept-encoding': 'identity' } }, (r) => {
      const h = { ...r.headers }; delete h['x-frame-options']; delete h['content-security-policy'];
      if (h.location?.startsWith(upstream.origin)) h.location = h.location.slice(upstream.origin.length) || '/';
      if (h['set-cookie']) h['set-cookie'] = [].concat(h['set-cookie']).map((c) => c.replace(/;\s*secure/gi, '').replace(/;\s*domain=[^;]*/gi, '').replace(/;\s*samesite=none/gi, '; SameSite=Lax'));
      res.writeHead(r.statusCode, h); r.pipe(res);
    });
    up.on('error', (e) => { res.writeHead(502); res.end(String(e)); });
    req.pipe(up);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const PROXY = `http://127.0.0.1:${srv.address().port}`;
  const page = await ctx.newPage();
  await page.goto(PROXY + '/__stage');
  const s = new Stage(page, name, { ...opts, PROXY, upstream, waitDir: opts.waitDir ?? join(dir, '.wait') });
  await page.evaluate(({ t, bar, cap, clock, fs }) => {
    document.getElementById('title').textContent = t; document.getElementById('tbar').textContent = bar;
    if (!cap) document.body.classList.add('nocap'); if (!clock) document.body.classList.add('noclock');
    document.documentElement.style.setProperty('--fs', fs + 'px');
  }, { t: s.mask(title), bar: opts.termTitle ?? `bash — ${s.cwd.replace(HOME, '~')}`, cap: opts.captions !== false, clock: opts.clock !== false, fs: opts.fontSize ?? 15 });
  s.log('title', s.mask(title));
  let failed;
  try { await fn(s); } catch (e) { failed = e; } finally {
    await sleep(800);
    await ctx.close(); await browser.close(); srv.close();
    finalize({ tmpDir: tmp, out, cuts: s.cuts, fps: opts.fps, crf: opts.crf });
    if (failed) s.log('FAILED', failed.message);
    const tp = await s.log.write(out); if (tp) console.log('TRANSCRIPT ' + tp);
  }
  if (failed) { console.error('Take failed (partial video kept at ' + out + ')'); throw failed; }
  console.log('VIDEO ' + out);
  return out;
}

class Stage {
  constructor(page, name, o) {
    this.page = page; this.name = name; this.o = o; this.mode = 'term'; this.t0 = Date.now(); this.cuts = []; this.n = 0;
    this.cwd = resolve(o.cwd ?? process.cwd()); this.env = {}; this.mask = makeMasker(o.secrets);
    this.proxy = o.PROXY; this.upstream = o.upstream;
    this.log = makeTranscript(!!(o.transcript ?? process.env.DEMO_TRANSCRIPT), this.t0);
  }
  now() { return (Date.now() - this.t0) / 1000; }
  pause(ms) { return sleep(ms); }

  // ---- narration ----
  async caption(text, hold = 0) {
    text = this.mask(text); this.log('caption', text);
    await this.page.evaluate((t) => { document.getElementById('captext').textContent = t; }, text);
    await sleep(hold || Math.max(2500, text.length * 55));
  }
  // Full-screen title card. Lines may contain HTML (<span class="k">, <code>).
  async card(h, lines = [], hold = 4500) {
    h = this.mask(h); lines = lines.map((l) => this.mask(l)); this.log('card', stripTags([h, ...lines].join(' | ')));
    await this.page.evaluate(({ h, lines }) => { const c = document.getElementById('card'); c.innerHTML = '<h1>' + h + '</h1>' + lines.map((l) => '<p>' + l + '</p>').join(''); c.style.display = 'flex'; }, { h, lines });
    await sleep(hold);
    await this.page.evaluate(() => { document.getElementById('card').style.display = 'none'; });
  }
  // Wait in real time and cut it from the video, leaving a short "⏩ label" card.
  async skip(ms, label) {
    label = this.mask(label); this.log('cut', `skip ${ms} ms: ${label}`);
    await this.page.evaluate((h) => { const c = document.getElementById('card'); c.innerHTML = '<h1>⏩ ' + h + '</h1>'; c.style.display = 'flex'; }, label);
    await sleep(1500); const a = this.now(); await sleep(ms); this.cuts.push([a, this.now()]); await sleep(1500);
    await this.page.evaluate(() => { document.getElementById('card').style.display = 'none'; });
  }
  // Run fn() off camera (any async work: API calls, builds, waiting for a condition) behind a card; the wait is cut.
  async offCamera(fn, cardTitle = 'Working…') {
    cardTitle = this.mask(cardTitle); this.log('cut', 'off camera: ' + cardTitle);
    await this.page.evaluate((h) => { const c = document.getElementById('card'); c.innerHTML = '<h1>' + h + '</h1>'; c.style.display = 'flex'; }, cardTitle);
    await sleep(1500); const a = this.now();
    try { return await fn(); } finally {
      this.cuts.push([a, this.now()]); await sleep(300);
      await this.page.evaluate(() => { document.getElementById('card').style.display = 'none'; });
    }
  }
  // Like offCamera, but waits for a human/agent to write <waitDir>/<name>-<n>.json ({label, body, ...}).
  waitFor(request, cardTitle = 'Fetching data…') {
    const id = `${this.name}-${++this.n}`;
    return this.offCamera(() => waitForAnswer(this.o.waitDir, id, request), cardTitle);
  }

  // ---- layout ----
  async layout(mode) { // 'term' | 'split' | 'browser'
    this.mode = mode; this.log('layout', mode);
    await this.page.evaluate((m) => {
      document.getElementById('browser').style.display = m === 'term' ? 'none' : 'flex';
      document.body.classList.toggle('bonly', m === 'browser');
      document.getElementById('cursor').style.display = 'none';
    }, mode);
  }

  // ---- terminal ----
  async type(text, cls, speed) {
    const p = cls === 'c' ? '' : '<span class="p">$ </span>';
    this.log(cls === 'c' ? 'comment' : 'type', (cls === 'c' ? '' : '$ ') + this.mask(text));
    await this.page.evaluate((p) => add('<div class="line">' + p + '<span class="typing"></span></div>'), p);
    for (const ch of this.mask(text)) {
      await this.page.evaluate(({ ch, cls }) => { const el = [...document.querySelectorAll('.typing')].pop(); el.className = 'typing ' + cls; el.textContent += ch; }, { ch, cls });
      await sleep(speed);
    }
    await this.page.evaluate(() => { [...document.querySelectorAll('.typing')].pop().classList.remove('typing'); });
  }
  // Grey "# ..." comment lines (multi-line ok).
  async comment(text) { for (const l of text.split('\n')) await this.type('# ' + l, 'c', 18); await sleep(500); }
  // Print text without typing it (cls: 'o' normal, 'err' red, 'ok' green, 'c' grey).
  async print(text, cls = 'o') { const t = this.mask(text); this.log('print', t); await this.page.evaluate(({ t, cls }) => add('<span class="' + cls + '">' + esc(t) + '\n</span>'), { t, cls }); }
  cd(dir) { this.cwd = resolve(this.cwd, dir); }
  // Type a command, run it for real in bash, stream real output (secrets masked).
  // opts: display (what is typed instead of cmd), cwd, env, timeout (120 s), after (pause after, 1200 ms),
  //       speed (28 ms/char), quiet (run but don't show output), expect (regex; throws if output doesn't match).
  async run(cmd, { display, cwd, env, timeout = 120000, after = 1200, speed = 28, quiet = false, expect } = {}) {
    const lines = (display ?? cmd).split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (i === 0) await this.type(lines[i], 'cmd', speed);
      else { this.log('type', '  ' + this.mask(lines[i])); await this.page.evaluate(() => add('<div class="line"><span class="typing"></span></div>')); for (const ch of this.mask(lines[i])) { await this.page.evaluate((ch) => { [...document.querySelectorAll('.typing')].pop().textContent += ch; }, ch); await sleep(speed * 0.8); } await this.page.evaluate(() => [...document.querySelectorAll('.typing')].pop().classList.remove('typing')); }
    }
    await sleep(400);
    const out = await new Promise((done) => {
      const ch = spawn('bash', ['-c', cmd], { cwd: cwd ? resolve(this.cwd, cwd) : this.cwd, env: { ...process.env, ...this.env, ...env, FORCE_COLOR: '0', NO_COLOR: '1' } });
      let all = '';
      const push = (d, cls) => {
        const t = this.mask(d.toString()).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''); all += t;
        if (quiet) return;
        this.log(cls === 'err' ? 'stderr' : 'stdout', t);
        const parts = t.match(/[^\n]*\n|[^\n]+$/g) || [];
        this.page.evaluate(({ parts, cls }) => parts.forEach((p) => add('<span class="' + cls + '">' + esc(p) + '</span>')), { parts, cls }).catch(() => {});
      };
      ch.stdout.on('data', (d) => push(d, 'o')); ch.stderr.on('data', (d) => push(d, 'err'));
      const k = setTimeout(() => ch.kill('SIGTERM'), timeout);
      ch.on('close', (code) => { clearTimeout(k); this.lastExit = code; this.log('exit', code); done(all); });
    });
    await this.page.evaluate(() => add('<div></div>'));
    if (expect && !expect.test(out)) throw new Error(`run(${cmd}): output did not match ${expect}:\n${out.slice(-2000)}`);
    await sleep(after);
    return out;
  }
  // Show a labelled block of data that was fetched off camera (e.g. from an API).
  async api(label, body, hold = 5000, heading = 'API') {
    label = this.mask(label); body = this.mask(body); this.log('api', `${heading} · ${label}\n${body}`);
    await this.page.evaluate(({ label, body, heading }) => add('<span class="api"><b>' + esc(heading) + '</b> <span class="c">· ' + esc(label) + '</span>\n' + esc(body) + '</span>'), { label, body, heading });
    await sleep(hold);
  }
  // Highlight every terminal text match of a regex in yellow.
  // Returns how many matches were highlighted (0 = the regex matched nothing on screen; usually a script bug).
  async highlight(re, hold = 0) {
    const n = await this.page.evaluate(({ src, flags }) => { const r = new RegExp(src, flags.replace('g', '')); const t = document.getElementById('tout');
      const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); const hits = []; let n; while ((n = walker.nextNode())) if (r.test(n.textContent)) hits.push(n);
      for (const n of hits) { const m = n.textContent.match(r); const a = n.splitText(m.index); a.splitText(m[0].length); const s = document.createElement('span'); s.className = 'hl'; a.parentNode.replaceChild(s, a); s.appendChild(a); } return hits.length; }, { src: re.source, flags: re.flags });
    this.log('highlight', `${re} -> ${n} match${n === 1 ? '' : 'es'}`);
    if (hold) await sleep(hold);
    return n;
  }
  async clearTerm() { this.log('clear'); await this.page.evaluate(() => { document.getElementById('tout').innerHTML = ''; }); }
  async hideCursor() { await this.page.evaluate(() => { document.getElementById('cursor').style.display = 'none'; }); }
  // Red box around the last terminal line(s) matching a regex.
  async boxTerm(re, label, hold = 2500) {
    const loc = this.page.locator('#tout span, #tout div', { hasText: re }).last();
    await this.box(loc, label, hold);
  }

  // ---- browser pane ----
  get frame() { return this.page.frameLocator('#frame'); }
  // Open a URL in the browser pane. URLs on the proxy origin load through the local proxy; the address bar shows the real URL.
  async open(url, wait = 2500) {
    if (this.mode === 'term') await this.layout('split');
    this.log('open', url);
    const src = this.upstream && url.startsWith(this.upstream.origin) ? this.proxy + (url.slice(this.upstream.origin.length) || '/') : url;
    await this.page.evaluate(({ u, src }) => { document.getElementById('url').textContent = u; document.getElementById('frame').src = src; }, { u: url, src });
    await sleep(wait);
  }
  // The Playwright Frame of the iframe (for evaluate(), waitForSelector, etc.).
  frameHandle() { return this.page.frames().find((f) => f.url().startsWith(this.proxy) && f !== this.page.mainFrame()) || this.page.frames()[1]; }
  // Move the fake cursor to an element, optionally outline it, then click it for real.
  async click(locator, label) {
    const b = await bbox(locator);
    await this.page.evaluate(({ x, y }) => { const c = document.getElementById('cursor'); c.style.display = 'block'; c.style.left = x + 'px'; c.style.top = y + 'px'; }, { x: b.x + b.width / 2 - 11, y: b.y + b.height / 2 - 11 });
    await sleep(700);
    this.log('click', label ?? String(locator));
    if (label) await this.box(locator, label, 0);
    await locator.click();
    await sleep(900);
  }
  // Type into a field in the browser pane at a visible speed.
  async fill(locator, text, speed = 45) { await this.click(locator); this.log('fill', this.mask(text)); await locator.pressSequentially(text, { delay: speed }); }
  // Red outline + label around any element (in the page or the iframe). hold=0 keeps it until unbox().
  async box(locator, label, hold = 2500) {
    const b = await bbox(locator);
    if (label) label = this.mask(label); this.log('box', label ?? '');
    await this.page.evaluate(({ b, label }) => { const d = document.createElement('div'); d.className = 'box'; Object.assign(d.style, { left: b.x - 5 + 'px', top: b.y - 5 + 'px', width: b.width + 10 + 'px', height: b.height + 10 + 'px' }); document.body.appendChild(d);
      if (label) { const l = document.createElement('div'); l.className = 'boxlbl'; l.textContent = label; Object.assign(l.style, { left: b.x - 5 + 'px', top: Math.max(46, b.y - 32) + 'px' }); document.body.appendChild(l); } }, { b, label });
    if (hold) { await sleep(hold); await this.unbox(); }
  }
  async unbox() { await this.page.evaluate(() => document.querySelectorAll('.box,.boxlbl').forEach((e) => e.remove())); }
}
