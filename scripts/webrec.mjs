// Web recorder: films real web pages (any site, including ones you are signed in to) in headless Chrome,
// with an overlay injected into every page: caption bar, title + live UTC clock, optional click counter,
// red callout boxes, a visible cursor dot and title cards. Off-camera waits are cut like in stage.mjs.
//
//   const { record } = await import(process.env.HOME + '/.agents/skills/demo-videos/scripts/webrec.mjs');
//   await record('02-signup', 'Sign-up flow', async (ui) => { await ui.goto('http://localhost:3000'); }, { outDir: 'videos' });
import { chromium } from 'playwright-core';
import { join } from 'node:path';
import { sleep, HOME, findChrome, finalize, prepOut, waitForAnswer, bbox, makeMasker, makeTranscript, stripTags } from './common.mjs';

const OVERLAY = (accent) => {
  if (window.top !== window) return;
  const css = `#__ov_cap{position:fixed;left:0;right:0;bottom:0;height:86px;z-index:2147483600;background:rgba(13,17,23,.94);border-top:3px solid ${accent};display:flex;align-items:center;gap:18px;padding:0 22px;font:500 21px/1.3 Inter,system-ui,sans-serif;color:#e6edf3;pointer-events:none}
#__ov_cap.off{display:none}
#__ov_cap .t{flex:1} #__ov_cap .m{font:600 13px ui-monospace,monospace;color:#7ee787;text-align:right;white-space:nowrap;line-height:1.5}
#__ov_cap .m b{color:#d2a8ff}
#__ov_card{position:fixed;inset:0;z-index:2147483646;background:#0b0f14;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:60px;color:#e6edf3;font-family:Inter,system-ui,sans-serif}
#__ov_card h1{font-size:44px;margin:0 0 18px} #__ov_card p{font-size:23px;color:#c9d1d9;max-width:1100px;line-height:1.45;margin:6px 0} #__ov_card .k{color:#d2a8ff} #__ov_card code{font-family:ui-monospace,monospace;color:#7ee787}
.__ov_box{position:fixed;border:3px solid #ff3b30;border-radius:6px;z-index:2147483640;pointer-events:none;box-shadow:0 0 0 4px rgba(255,59,48,.25)}
.__ov_lbl{position:fixed;background:#ff3b30;color:#fff;font:700 15px Inter,system-ui,sans-serif;padding:3px 8px;border-radius:4px;z-index:2147483641;white-space:nowrap;pointer-events:none}
#__ov_cur{position:fixed;width:22px;height:22px;border-radius:50%;background:rgba(255,80,80,.6);border:2px solid #fff;z-index:2147483642;pointer-events:none;transition:all .45s ease;display:none}`;
  const mount = () => {
    if (document.getElementById('__ov_cap')) return;
    const st = document.createElement('style'); st.textContent = css; document.documentElement.appendChild(st);
    document.documentElement.insertAdjacentHTML('beforeend', '<div id="__ov_cap"><span class="t"></span><span class="m"></span></div><div id="__ov_card"></div><div id="__ov_cur"></div>');
    window.__ovSet(window.__ov || {});
    setInterval(() => { const m = document.querySelector('#__ov_cap .m'); if (m) m.innerHTML = '<b>' + (window.__ov?.title || '') + '</b><br>' + new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC' + (window.__ov?.clicks != null ? ' · clicks: ' + window.__ov.clicks : ''); }, 200);
  };
  window.__ovSet = (s) => { window.__ov = { ...(window.__ov || {}), ...s }; const c = document.getElementById('__ov_cap'); if (!c) return;
    c.querySelector('.t').textContent = window.__ov.caption || ''; c.classList.toggle('off', window.__ov.bar === false); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
};

/**
 * record(name, title, fn, opts) -> path of the .mp4
 * opts: outDir (cwd), width/height (1440x900), profile (a name or a path; a persistent signed-in Chrome profile made with
 *       login.mjs; default: a throwaway profile), initScript (function or string run in every page before its scripts),
 *       accent (#6e40c9), captions (true), waitDir (outDir/.wait), fps, crf,
 *       secrets (masked in captions/cards/labels; NOT in the page itself), transcript (false; or $DEMO_TRANSCRIPT=1)
 */
export async function record(name, title, fn, opts = {}) {
  const W = opts.width ?? 1440, H = opts.height ?? 900;
  const { dir, tmp, out } = prepOut(name, opts.outDir);
  const launch = { executablePath: findChrome(), headless: true, viewport: { width: W, height: H }, recordVideo: { dir: tmp, size: { width: W, height: H } } };
  let ctx, browser;
  if (opts.profile) ctx = await chromium.launchPersistentContext(profilePath(opts.profile), launch);
  else { browser = await chromium.launch({ executablePath: launch.executablePath, headless: true }); ctx = await browser.newContext({ viewport: launch.viewport, recordVideo: launch.recordVideo }); }
  await ctx.addInitScript(`(${OVERLAY})(${JSON.stringify(opts.accent ?? '#6e40c9')})`);
  if (opts.initScript) await ctx.addInitScript(opts.initScript);
  const page = ctx.pages()[0] || await ctx.newPage();
  const ui = new UI(page, title, { ...opts, waitDir: opts.waitDir ?? join(dir, '.wait'), name });
  if (opts.captions === false) ui.state.bar = false;
  page.on('domcontentloaded', () => ui.sync().catch(() => {}));
  let failed;
  try { await fn(ui); } catch (e) { failed = e; } finally {
    await sleep(800); await ctx.close(); if (browser) await browser.close();
    finalize({ tmpDir: tmp, out, cuts: ui.cuts, fps: opts.fps, crf: opts.crf });
    if (failed) ui.log('FAILED', failed.message);
    const tp = await ui.log.write(out); if (tp) console.log('TRANSCRIPT ' + tp);
  }
  if (failed) { console.error('Take failed (partial video kept at ' + out + ')'); throw failed; }
  console.log('VIDEO ' + out);
  return out;
}

export const profilePath = (p) => (p.includes('/') ? p : join(HOME, '.cache/demo-videos/profiles', p));

class UI {
  constructor(page, title, o) {
    this.page = page; this.o = o; this.t0 = Date.now(); this.cuts = []; this.n = 0;
    this.mask = makeMasker(o.secrets); this.log = makeTranscript(!!(o.transcript ?? process.env.DEMO_TRANSCRIPT), this.t0);
    this.state = { title: this.mask(title), caption: '', clicks: null }; this.log('title', this.state.title);
  }
  now() { return (Date.now() - this.t0) / 1000; }
  pause(ms) { return sleep(ms); }
  async sync() { await this.page.evaluate((s) => window.__ovSet && window.__ovSet(s), this.state); }
  async caption(text, hold) { text = this.mask(text); this.log('caption', text); this.state.caption = text; await this.sync().catch(() => {}); await sleep(hold ?? Math.max(2500, text.length * 55)); }
  // Show "clicks: N" in the overlay and count every ui.click() from now on (to show how many clicks a task takes).
  async countClicks(on = true) { this.state.clicks = on ? 0 : null; await this.sync(); }
  async goto(url, wait = 3000) {
    this.log('goto', url);
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await this.page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    await this.sync(); await sleep(wait);
  }
  async card(h, lines = [], hold = 5000) {
    h = this.mask(h); lines = lines.map((l) => this.mask(l)); this.log('card', stripTags([h, ...lines].join(' | ')));
    await this.page.evaluate(({ h, lines }) => { const c = document.getElementById('__ov_card'); c.innerHTML = '<h1>' + h + '</h1>' + lines.map((l) => '<p>' + l + '</p>').join(''); c.style.display = 'flex'; }, { h, lines });
    await sleep(hold); await this.page.evaluate(() => { document.getElementById('__ov_card').style.display = 'none'; });
  }
  async box(locator, label, hold = 3000) {
    const b = await bbox(locator);
    if (label) label = this.mask(label); this.log('box', label ?? '');
    await this.page.evaluate(({ b, label }) => {
      const d = document.createElement('div'); d.className = '__ov_box'; Object.assign(d.style, { left: b.x - 5 + 'px', top: b.y - 5 + 'px', width: b.width + 10 + 'px', height: b.height + 10 + 'px' }); document.documentElement.appendChild(d);
      if (label) { const l = document.createElement('div'); l.className = '__ov_lbl'; l.textContent = label; Object.assign(l.style, { left: Math.max(4, b.x - 5) + 'px', top: (b.y > 40 ? b.y - 32 : b.y + b.height + 8) + 'px' }); document.documentElement.appendChild(l); }
    }, { b, label });
    if (hold) { await sleep(hold); await this.unbox(); }
  }
  async hideCursor() { await this.page.evaluate(() => { const c = document.getElementById('__ov_cur'); if (c) c.style.display = 'none'; }).catch(() => {}); }
  async unbox() { await this.page.evaluate(() => document.querySelectorAll('.__ov_box,.__ov_lbl').forEach((e) => e.remove())).catch(() => {}); }
  // Move the cursor dot, outline the target, click it for real. sameTab: strip target=_blank so the journey stays in one recording.
  async click(locator, label, { sameTab = false } = {}) {
    const b = await bbox(locator);
    await this.page.evaluate(({ x, y }) => { const c = document.getElementById('__ov_cur'); if (!c) return; c.style.display = 'block'; c.style.left = x + 'px'; c.style.top = y + 'px'; }, { x: b.x + b.width / 2 - 11, y: b.y + b.height / 2 - 11 });
    await sleep(650);
    if (label) await this.box(locator, label, 0);
    await sleep(label ? 1600 : 300);
    if (sameTab) await locator.evaluate((el) => el.removeAttribute('target'));
    if (this.state.clicks != null) this.state.clicks++;
    this.log('click', (label ?? String(locator)) + (this.state.clicks != null ? ` (clicks: ${this.state.clicks})` : ''));
    await this.unbox();
    await locator.click();
    await sleep(1200); await this.sync().catch(() => {});
  }
  // Type into a field at a visible speed.
  async fill(locator, text, speed = 45) { await this.click(locator); this.log('fill', this.mask(text)); await locator.pressSequentially(text, { delay: speed }); }
  // Smooth scroll by dy pixels.
  async scroll(dy, ms = 1200) { const steps = Math.max(1, Math.round(ms / 40)); for (let i = 0; i < steps; i++) { await this.page.mouse.wheel(0, dy / steps); await sleep(40); } await sleep(400); }
  async skip(ms, label) {
    label = this.mask(label); this.log('cut', `skip ${ms} ms: ${label}`);
    await this.page.evaluate((h) => { const c = document.getElementById('__ov_card'); c.innerHTML = '<h1>⏩ ' + h + '</h1>'; c.style.display = 'flex'; }, label);
    await sleep(1500); const a = this.now(); await sleep(ms); this.cuts.push([a, this.now()]); await sleep(1500);
    await this.page.evaluate(() => { document.getElementById('__ov_card').style.display = 'none'; });
  }
  async offCamera(fn, cardTitle = 'Working…') {
    cardTitle = this.mask(cardTitle); this.log('cut', 'off camera: ' + cardTitle);
    await this.page.evaluate((h) => { const c = document.getElementById('__ov_card'); c.innerHTML = '<h1>' + h + '</h1>'; c.style.display = 'flex'; }, cardTitle);
    await sleep(1500); const a = this.now();
    try { return await fn(); } finally {
      this.cuts.push([a, this.now()]); await sleep(300);
      await this.page.evaluate(() => { document.getElementById('__ov_card').style.display = 'none'; }).catch(() => {});
    }
  }
  waitFor(request, cardTitle = 'Fetching data…') {
    const id = `${this.o.name}-${++this.n}`;
    return this.offCamera(() => waitForAnswer(this.o.waitDir, id, request), cardTitle);
  }
}
