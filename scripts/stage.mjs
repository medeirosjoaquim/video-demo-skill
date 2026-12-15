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
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, HOME, findChrome, loadEnvFile, makeMasker, finalize, prepOut, waitForAnswer, bbox, makeTranscript, stripTags } from './common.mjs';

const html = ({ W, H, tag, accent }) => `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/__xterm/xterm.css"><script src="/__xterm/xterm.js"></script><script src="/__xterm/addon-fit.js"></script><style>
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
#xt{flex:1;padding:10px 12px;display:none;min-height:0} body.ttymode #tout{display:none} body.ttymode #xt{display:block}
#xt .xterm{height:100%} #xt .xterm-viewport{background:#0d1117!important;overflow:hidden!important}
.xhl{position:absolute;background:rgba(255,214,0,.25);outline:2px solid #ffd600;border-radius:3px;z-index:14;pointer-events:none}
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
 <div id="term"><div class="bar" id="tbar"></div><div id="tout"></div><div id="xt"></div></div>
</div>
<div id="cap"><span class="who">▶</span><span id="captext"></span></div>
<div id="card"></div><div id="cursor"></div>
<script>
setInterval(()=>{document.getElementById('clock').textContent=new Date().toISOString().replace('T',' ').slice(0,19)+' UTC'},200);
window.esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
window.add=(html)=>{const t=document.getElementById('tout');t.insertAdjacentHTML('beforeend',html);t.scrollTop=t.scrollHeight;
  while(t.scrollHeight>t.clientHeight+4&&t.firstChild){window.dropped.push(t.firstChild.textContent);if(window.dropped.length>400)window.dropped.shift();t.removeChild(t.firstChild)}};
window.dropped=[];
// ---- real terminal (xterm.js), fed by a PTY on the Node side ----
window.tty={
  open(fs){ if(this.term) this.term.dispose(); document.body.classList.add('ttymode');
    const el=document.getElementById('xt'); el.innerHTML='';
    this.term=new Terminal({fontSize:fs,fontFamily:'"JetBrains Mono",ui-monospace,Menlo,monospace',lineHeight:1.15,cursorBlink:false,
      scrollback:2000,allowProposedApi:true,theme:{background:'#0d1117',foreground:'#c9d1d9',cursor:'#c9d1d9',selectionBackground:'#264f78',
      black:'#484f58',red:'#ff7b72',green:'#3fb950',yellow:'#d29922',blue:'#58a6ff',magenta:'#bc8cff',cyan:'#39c5cf',white:'#b1bac4',
      brightBlack:'#6e7681',brightRed:'#ffa198',brightGreen:'#56d364',brightYellow:'#e3b341',brightBlue:'#79c0ff',brightMagenta:'#d2a8ff',brightCyan:'#56d4dd',brightWhite:'#f0f6fc'}});
    this.fit=new FitAddon.FitAddon(); this.term.loadAddon(this.fit); this.term.open(el); this.fit.fit();
    return {cols:this.term.cols,rows:this.term.rows}; },
  write(b64){ return new Promise(r=>{ const bin=atob(b64),u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i); this.term.write(u,r); }); },
  screen(){ const b=this.term.buffer.active,out=[]; for(let y=0;y<this.term.rows;y++){const l=b.getLine(b.viewportY+y); out.push(l?l.translateToString(true):'');} return out.join('\\n'); },
  // Pixel rects of regex matches on the visible screen (for highlights and boxes).
  find(src,flags){ const re=new RegExp(src,flags.replace('g','')+'g'),b=this.term.buffer.active,hits=[];
    const scr=document.querySelector('#xt .xterm-screen').getBoundingClientRect(),cw=scr.width/this.term.cols,rh=scr.height/this.term.rows;
    for(let y=0;y<this.term.rows;y++){const l=b.getLine(b.viewportY+y); if(!l) continue; const t=l.translateToString(true); let m;
      while((m=re.exec(t))){ if(!m[0].length){re.lastIndex++;continue;} hits.push({x:scr.left+m.index*cw,y:scr.top+y*rh,width:m[0].length*cw,height:rh}); } }
    return hits; },
  close(){ document.body.classList.remove('ttymode'); }
};
</script></body></html>`;

const HERE = fileURLToPath(new URL('.', import.meta.url));
// Terminal patterns match one printed line; 'm' lets `$` match at the end of that line (each ends with a newline).
const lineRe = (re) => (re instanceof RegExp ? (re.flags.includes('m') ? re : new RegExp(re.source, re.flags + 'm')) : new RegExp(re, 'm'));
const XTERM = {
  'xterm.js': join(HERE, 'node_modules/@xterm/xterm/lib/xterm.js'),
  'xterm.css': join(HERE, 'node_modules/@xterm/xterm/css/xterm.css'),
  'addon-fit.js': join(HERE, 'node_modules/@xterm/addon-fit/lib/addon-fit.js'),
};
const PTY = join(HERE, 'ptyhost.py');
const KEYS = { Enter: '\r', Tab: '\t', Escape: '\x1b', Esc: '\x1b', Backspace: '\x7f', Space: ' ', Delete: '\x1b[3~',
  Up: '\x1b[A', Down: '\x1b[B', Right: '\x1b[C', Left: '\x1b[D', Home: '\x1b[H', End: '\x1b[F', PageUp: '\x1b[5~', PageDown: '\x1b[6~' };
// 'Enter', 'Up', 'Ctrl+C', 'Alt+x', or a single character -> the bytes a terminal sends.
function keyBytes(k) {
  if (KEYS[k]) return KEYS[k];
  if (/^Ctrl\+[A-Za-z@[\]\\^_]$/i.test(k)) return String.fromCharCode(k.slice(-1).toUpperCase().charCodeAt(0) & 0x1f);
  if (/^Alt\+.$/.test(k)) return '\x1b' + k.slice(-1);
  if (k.length === 1) return k;
  throw new Error('unknown key: ' + k);
}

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
    if (req.url.startsWith('/__xterm/')) {
      const f = XTERM[req.url.slice(9)]; if (!f) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'text/javascript' }); return res.end(readFileSync(f));
    }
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
    await s.ttySession?.close().catch(() => {});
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
    await this.ttyOff();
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
  async print(text, cls = 'o') { await this.ttyOff(); const t = this.mask(text); this.log('print', t); await this.page.evaluate(({ t, cls }) => add('<span class="' + cls + '">' + esc(t) + '\n</span>'), { t, cls }); }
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
    await this.ttyOff(); label = this.mask(label); body = this.mask(body); this.log('api', `${heading} · ${label}\n${body}`);
    await this.page.evaluate(({ label, body, heading }) => add('<span class="api"><b>' + esc(heading) + '</b> <span class="c">· ' + esc(label) + '</span>\n' + esc(body) + '</span>'), { label, body, heading });
    await sleep(hold);
  }
  // Highlight every terminal text match of a regex in yellow.
  // Returns how many matches were highlighted (0 = the regex matched nothing on screen; usually a script bug).
  async highlight(re, hold = 0) {
    re = lineRe(re);
    const n = await this.page.evaluate(({ src, flags }) => { const r = new RegExp(src, flags.replace('g', '')); const t = document.getElementById('tout');
      const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); const hits = []; let n; while ((n = walker.nextNode())) if (r.test(n.textContent)) hits.push(n);
      for (const n of hits) { const m = n.textContent.match(r); const a = n.splitText(m.index); a.splitText(m[0].length); const s = document.createElement('span'); s.className = 'hl'; a.parentNode.replaceChild(s, a); s.appendChild(a); } return hits.length; }, { src: re.source, flags: re.flags });
    this.log('highlight', `${re} -> ${n} match${n === 1 ? '' : 'es'}`);
    if (!n) { const why = await this._missHint(re); this.log('warn', `highlight ${re} matched nothing${why}`); }
    if (hold) await sleep(hold);
    return n;
  }
  // Why a terminal regex matched nothing: was the line printed and then scrolled off the top?
  async _missHint(re) {
    const gone = await this.page.evaluate(({ src, flags }) => { const r = new RegExp(src, flags.replace('g', '')); return window.dropped.some((t) => r.test(t)); }, { src: re.source, flags: re.flags });
    return gone ? ': it was printed but scrolled off the top of the terminal. Print fewer lines (or clearTerm()) before pointing at it'
      : ': a pattern matches within one printed line, so text that wrapped onto two lines will not match; use a shorter piece of it';
  }
  // Zoom the terminal smoothly into the last line matching a regex, hold, then zoom back out.
  // Works on the scripted terminal and on a tty() session. Throws if nothing matches.
  async zoom(re, scale = 1.7, hold = 3500) {
    re = lineRe(re);
    let b, el;
    if (this.ttyShown) { const rs = await this.ttySession._rects(re); b = rs[rs.length - 1]; el = '#xt'; }
    else {
      el = '#tout';
      b = await this.page.evaluate(({ src, flags }) => { const r = new RegExp(src, flags.replace('g', '')); const els = [...document.querySelectorAll('#tout span, #tout div')].filter((e) => r.test(e.textContent));
        const e = els.pop(); if (!e) return null; const x = e.getBoundingClientRect(); return { x: x.x, y: x.y, width: x.width, height: x.height }; }, { src: re.source, flags: re.flags });
    }
    if (!b) throw new Error(`zoom ${re} matched nothing on screen${this.ttyShown ? '' : await this._missHint(re)}`);
    this.log('zoom', `${re} x${scale}`);
    // Scale the pane's contents inside the pane (which clips), so the zoom never covers the title bar or caption.
    await this.page.evaluate(({ b, scale, el }) => {
      const pane = document.querySelector(el); let z;
      if (el === '#tout') { z = document.createElement('div'); z.id = 'zoomwrap'; while (pane.firstChild) z.appendChild(pane.firstChild); pane.appendChild(z); }
      else { z = pane.firstElementChild; pane.style.overflow = 'hidden'; }
      const r = z.getBoundingClientRect(); const x = b.x - r.left;
      z.style.transition = 'transform 0.7s ease-in-out';
      // Left-half targets zoom from the left edge so the start of the line stays on screen.
      z.style.transformOrigin = `${x < r.width / 2 ? 0 : x + b.width / 2}px ${b.y - r.top + b.height / 2}px`;
      requestAnimationFrame(() => { z.style.transform = `scale(${scale})`; });
    }, { b, scale, el });
    await sleep(700 + hold);
    await this.page.evaluate((el) => { const pane = document.querySelector(el); const z = el === '#tout' ? document.getElementById('zoomwrap') : pane.firstElementChild; z.style.transform = 'none'; }, el);
    await sleep(800);
    await this.page.evaluate((el) => { const z = document.getElementById('zoomwrap'); if (el === '#tout' && z) { const p = z.parentNode; while (z.firstChild) p.insertBefore(z.firstChild, z); z.remove(); } }, el);
    await sleep(800);
  }
  // One call per visual cue: optional caption, then highlight / box / zoom on a regex.
  // kind: 'highlight' (default) | 'box' (needs label) | 'zoom' (highlights the match, then zooms in on it).
  async cue({ pattern, kind = 'highlight', caption, label, hold, scale } = {}) {
    const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
    if (caption) await this.caption(caption, 1200);
    const t = this.ttyShown ? this.ttySession : null;
    // (tty overlays sit outside the zoomed pane, so a tty zoom skips the highlight)
    if (kind === 'zoom') { if (!t) await this.highlight(re); await this.zoom(re, scale ?? 1.7, hold ?? 3500); await this.unbox(); }
    else if (kind === 'box') { await (t ? t.box(re, label ?? '', hold ?? 3000) : this.boxTerm(re, label ?? '', hold ?? 3000)); }
    else { const n = await (t ? t.highlight(re, hold ?? 2500) : this.highlight(re, hold ?? 2500)); if (!n) throw new Error(`cue: highlight ${re} matched nothing on screen`); }
  }
  async clearTerm() { this.log('clear'); await this.page.evaluate(() => { document.getElementById('tout').innerHTML = ''; }); }
  async hideCursor() { await this.page.evaluate(() => { document.getElementById('cursor').style.display = 'none'; }); }
  // Red box around the last terminal line(s) matching a regex.
  async boxTerm(re, label, hold = 2500) {
    re = lineRe(re);
    const loc = this.page.locator('#tout span, #tout div', { hasText: re }).last();
    if (!(await loc.count())) throw new Error(`boxTerm ${re} matched nothing on screen${await this._missHint(re)}`);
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
  async unbox() { await this.page.evaluate(() => document.querySelectorAll('.box,.boxlbl,.xhl').forEach((e) => e.remove())); }

  // ---- real terminal (PTY + xterm.js) ----
  // Run a program in a real pseudo-terminal shown in the terminal pane: interactive prompts, REPLs, full-screen TUIs
  // (vim, htop, less, agent CLIs). Returns a Tty session (type/press/waitFor/highlight/box/wait/close).
  // opts: display (typed at a fake "$ " prompt first; false = don't), cwd, env, speed (ms/char), fontSize.
  async tty(cmd, { display, cwd, env, speed = 28, fontSize } = {}) {
    if (this.ttySession?.running) throw new Error('tty: a session is already running; close() it first');
    const { cols, rows } = await this.page.evaluate((fs) => tty.open(fs), fontSize ?? this.o.fontSize ?? 15);
    this.ttyShown = true;
    const t = new Tty(this, cols, rows); this.ttySession = t;
    this.log('tty', `${this.mask(cmd)}  (${cols}x${rows})`);
    if (display !== false) await t.fakePrompt(display ?? cmd, speed);
    t.start(cmd, { cwd: cwd ? resolve(this.cwd, cwd) : this.cwd, env: { ...process.env, ...this.env, ...env } });
    return t;
  }
  // Switch the terminal pane back from the real terminal to the scripted one (run/type/print/api do this automatically).
  async ttyOff() {
    if (!this.ttyShown) return;
    this.ttyShown = false; await this.page.evaluate(() => tty.close());
  }
}

class Tty {
  constructor(stage, cols, rows) {
    this.s = stage; this.cols = cols; this.rows = rows; this.q = Promise.resolve();
    this.running = false; this.code = null; this.carry = ''; this.dec = new TextDecoder();
  }
  _paint(str) { // queued so writes reach xterm in order
    const b64 = Buffer.from(str, 'utf8').toString('base64');
    this.q = this.q.then(() => this.s.page.evaluate((b) => tty.write(b), b64)).catch(() => {});
    return this.q;
  }
  async fakePrompt(text, speed) {
    this.promptLines = ('$ ' + this.s.mask(text)).split('\n');
    await this._paint('\x1b[32m$ \x1b[0m');
    for (const ch of this.s.mask(text)) { await this._paint(ch); await sleep(speed); }
    await this._paint('\r\n'); await sleep(300);
  }
  start(cmd, { cwd, env }) {
    this.running = true;
    this.proc = spawn('python3', [PTY, String(this.cols), String(this.rows), '--', 'bash', '-c', cmd], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.exited = new Promise((done) => this.proc.on('close', (code) => { clearTimeout(this.ft); this._flush(); this.running = false; this.code = code; done(code); }));
    this.proc.stdout.on('data', (d) => this._out(d));
    this.proc.stderr.on('data', (d) => this._out(d)); // pty.py's own errors (e.g. command not found)
    this.proc.stdin.on('error', () => {});
  }
  // Secrets are masked in the output stream. A secret can be split across chunks, so the last (longest secret - 1)
  // characters are held back until the next chunk or 60 ms of quiet. Best effort: a program that paints a secret in
  // separate pieces (cursor moves between characters) can defeat it, so check the transcript's screen snapshots.
  _out(buf) {
    const masked = this.s.mask(this.carry + this.dec.decode(buf, { stream: true }));
    const hold = Math.max(0, ...this.s.mask.values().map((v) => v.length - 1));
    let cut = Math.max(0, masked.length - hold);
    if (cut > 0 && cut < masked.length && /[\ud800-\udbff]/.test(masked[cut - 1])) cut--;
    this.carry = masked.slice(cut);
    if (cut) this._paint(masked.slice(0, cut));
    clearTimeout(this.ft); if (this.carry) this.ft = setTimeout(() => this._flush(), 60);
  }
  _flush() { if (this.carry) { const c = this.carry; this.carry = ''; this._paint(c); } }
  _send(str) { if (!this.running) throw new Error(`tty: the program has exited (code ${this.code})`); this.proc.stdin.write(str); }

  // Visible screen as text, exactly as rendered (deliberately NOT re-masked, so a secret that got past the stream
  // masking shows up in the transcript and in evals instead of being hidden there while visible in the video).
  async screen() { await this.q; return this.s.page.evaluate(() => tty.screen()); }
  // Log the current screen to the transcript (for review and evals).
  async snapshot(label = '') { const t = await this.screen(); this.s.log('screen', (label ? `(${label})\n` : '') + t.replace(/\s+$/, '')); return t; }
  // Type text as keystrokes, one character at a time (the program echoes it, as in a real terminal).
  async type(text, { speed = 60 } = {}) {
    this.s.log('keys', this.s.mask(text));
    for (const ch of text) { this._send(ch); await sleep(speed); }
    await sleep(150);
  }
  // Press a named key: Enter, Tab, Escape, Backspace, Up/Down/Left/Right, Home/End, PageUp/PageDown, Ctrl+C, Alt+x, or one character.
  async press(key, times = 1, { delay = 150 } = {}) {
    this.s.log('press', times > 1 ? `${key} x${times}` : key);
    let b = keyBytes(key);
    // Full-screen apps turn on "application cursor keys" (DECCKM): arrows/Home/End are then ESC O x instead of ESC [ x.
    if (/^\x1b\[[ABCDHF]$/.test(b) && await this.s.page.evaluate(() => tty.term.modes.applicationCursorKeysMode)) b = '\x1bO' + b[2];
    for (let i = 0; i < times; i++) { this._send(b); await sleep(delay); }
    await sleep(150);
  }
  // Screen text the program produced: the typed "$ command" line is left out, so waitFor('x') can't match the
  // command's own text before the program has printed anything. (A command long enough to wrap is not filtered.)
  async _programScreen() {
    const t = await this.screen(); if (!this.promptLines) return t;
    return t.split('\n').filter((l) => !this.promptLines.includes(l.trimEnd())).join('\n');
  }
  // Wait until text (string or regex) is on screen; returns the match. Fails with the screen dump on timeout or exit.
  async waitFor(pattern, { timeout = 30000 } = {}) {
    const re = typeof pattern === 'string' ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : pattern;
    const end = Date.now() + timeout;
    for (;;) {
      const t = await this._programScreen(); const m = t.match(re);
      if (m) { this.s.log('saw', String(re)); return m; }
      if (!this.running) { await sleep(150); const t2 = await this._programScreen(); const m2 = t2.match(re); if (m2) return m2;
        await this.snapshot('exited'); throw new Error(`tty: program exited (code ${this.code}) before ${re} appeared. Screen:\n${t2}`); }
      if (Date.now() > end) { await this.snapshot('timeout'); throw new Error(`tty: ${re} not on screen within ${timeout} ms. Screen:\n${t}`); }
      await sleep(100);
    }
  }
  // Wait for the program to exit; logs the final screen. expectCode: throw if the exit code differs.
  async wait({ timeout = 120000, expectCode } = {}) {
    let timer;
    const code = await Promise.race([this.exited, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`tty: still running after ${timeout} ms`)), timeout); })]).finally(() => clearTimeout(timer));
    await this.q; this.s.log('exit', code); await this.snapshot('final');
    if (expectCode != null && code !== expectCode) throw new Error(`tty: exit code ${code}, expected ${expectCode}`);
    return code;
  }
  async _rects(re) { await this.q; return this.s.page.evaluate(({ src, flags }) => tty.find(src, flags), { src: re.source, flags: re.flags }); }
  // Yellow highlight over every on-screen match of a regex, for `hold` ms (0 = until unbox()). Returns the match count.
  async highlight(re, hold = 2500) {
    const rects = await this._rects(re);
    await this.s.page.evaluate((rs) => rs.forEach((b) => { const d = document.createElement('div'); d.className = 'xhl';
      Object.assign(d.style, { left: b.x - 2 + 'px', top: b.y + 'px', width: b.width + 4 + 'px', height: b.height + 'px' }); document.body.appendChild(d); }), rects);
    this.s.log('highlight', `${re} -> ${rects.length} match${rects.length === 1 ? '' : 'es'}`);
    if (hold) { await sleep(hold); await this.s.page.evaluate(() => document.querySelectorAll('.xhl').forEach((e) => e.remove())); }
    return rects.length;
  }
  // Red box + label around the last on-screen match of a regex. Throws if nothing matches.
  async box(re, label, hold = 2500) {
    const rects = await this._rects(re);
    if (!rects.length) { await this.snapshot('box target missing'); throw new Error(`tty: ${re} is not on screen, nothing to box`); }
    const b = rects[rects.length - 1];
    if (label) label = this.s.mask(label); this.s.log('box', label ?? '');
    await this.s.page.evaluate(({ b, label }) => { const d = document.createElement('div'); d.className = 'box'; Object.assign(d.style, { left: b.x - 6 + 'px', top: b.y - 4 + 'px', width: b.width + 12 + 'px', height: b.height + 8 + 'px' }); document.body.appendChild(d);
      if (label) { const l = document.createElement('div'); l.className = 'boxlbl'; l.textContent = label; Object.assign(l.style, { left: b.x - 6 + 'px', top: Math.max(46, b.y - 34) + 'px' }); document.body.appendChild(l); } }, { b, label });
    if (hold) { await sleep(hold); await this.s.unbox(); }
  }
  // Zoom into the last on-screen match, hold, zoom back out (same as stage.zoom while this session is shown).
  zoom(re, scale, hold) { return this.s.zoom(re, scale, hold); }
  cue(c) { return this.s.cue(c); }
  // Stop the program if it is still running (SIGHUP to it, like closing a terminal window).
  async close() {
    if (this.running) { this.proc.kill('SIGTERM'); await Promise.race([this.exited, sleep(3000)]); if (this.running) this.proc.kill('SIGKILL'); await Promise.race([this.exited, sleep(1000)]); }
    await this.q;
  }
}
