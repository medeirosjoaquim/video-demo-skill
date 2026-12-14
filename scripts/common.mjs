// Shared helpers for stage.mjs (fake terminal + browser pane) and webrec.mjs (real web pages with an overlay).
import { existsSync, readdirSync, readFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const HOME = homedir();

// Find a Chrome/Chromium binary. Order: $CHROME_PATH, system Chrome/Chromium, Playwright's downloaded Chromium.
export function findChrome() {
  const c = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
    '/usr/bin/chromium-browser', '/snap/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  const pw = join(HOME, '.cache/ms-playwright');
  if (existsSync(pw)) for (const d of readdirSync(pw).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse())
    c.push(join(pw, d, 'chrome-linux64/chrome'), join(pw, d, 'chrome-linux/chrome'));
  const hit = c.find((p) => existsSync(p));
  if (!hit) throw new Error('No Chrome found. Install Google Chrome, or run: npx playwright install chromium, or set CHROME_PATH.');
  return hit;
}

// Load KEY=VALUE lines from an env file into process.env (does not override existing vars).
export function loadEnvFile(path) {
  if (!path) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2]; if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

// Build a masker. Masks: explicit secret strings, values of named env vars, and any env var whose NAME looks secret.
const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE|DSN|CREDENTIAL|AUTH/i;
export function makeMasker(secrets = []) {
  const vals = () => {
    const out = new Set();
    for (const s of secrets) { const v = process.env[s] ?? s; if (v && v.length >= 6) out.add(v); }
    for (const [k, v] of Object.entries(process.env)) if (SECRET_NAME.test(k) && v && v.length >= 6) out.add(v);
    return [...out].sort((a, b) => b.length - a.length);
  };
  const mask = (s) => vals().reduce((a, v) => a.split(v).join('••••••••'), String(s));
  mask.values = vals;
  return mask;
}

// Turn Playwright's raw .webm into an .mp4, removing the [start,end] second ranges in `cuts`.
export function finalize({ tmpDir, out, cuts, fps = 25, crf = 23 }) {
  const f = readdirSync(tmpDir).filter((x) => x.endsWith('.webm')).map((x) => join(tmpDir, x));
  if (!f.length) throw new Error('Playwright wrote no video in ' + tmpDir);
  const raw = out + `.${process.pid}.raw.webm`;
  renameSync(f[0], raw); rmSync(tmpDir, { recursive: true, force: true });
  const total = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', raw]).toString());
  const keep = []; let at = 0;
  for (const [a, b] of [...cuts].sort((x, y) => x[0] - y[0])) { if (a > at) keep.push([at, a]); at = Math.max(at, b); }
  if (!total || total > at) keep.push([at, total || at + 3600]);
  const parts = keep.map(([a, b], i) => `[0:v]trim=${a.toFixed(2)}:${b.toFixed(2)},setpts=PTS-STARTPTS[v${i}]`).join(';');
  const filter = `${parts};${keep.map((_, i) => `[v${i}]`).join('')}concat=n=${keep.length}:v=1:a=0[out]`;
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', raw, '-filter_complex', filter, '-map', '[out]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-r', String(fps), '-movflags', '+faststart', out]);
  rmSync(raw);
  return out;
}

// Transcript: a plain-text log of everything a take put on screen (already masked), for review and evals.
// Written next to the video as <name>.transcript.txt when opts.transcript or $DEMO_TRANSCRIPT is set.
export function makeTranscript(enabled, t0) {
  const lines = [];
  const log = (kind, text = '') => { lines.push(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s] ${kind.padEnd(9)} ${String(text).replace(/\n+$/, '').replace(/\n/g, '\n' + ' '.repeat(19))}`); };
  log.write = async (out) => { if (!enabled) return null; const { writeFileSync } = await import('node:fs'); const p = out.replace(/\.mp4$/, '') + '.transcript.txt'; writeFileSync(p, lines.join('\n') + '\n'); return p; };
  return log;
}
export const stripTags = (h) => String(h).replace(/<[^>]*>/g, '');

export function prepOut(name, outDir) {
  const dir = resolve(outDir ?? process.cwd()); mkdirSync(dir, { recursive: true });
  const tmp = join(dir, '.tmp-' + name); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  return { dir, tmp, out: join(dir, name.endsWith('.mp4') ? name : name + '.mp4') };
}

// Pause a take until an answer file appears (for data fetched off-camera). The caller cuts the pause.
export async function waitForAnswer(dir, id, request) {
  mkdirSync(dir, { recursive: true });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(dir, id + '.req'), request + '\n');
  console.log(`WAITING ${id} :: ${request}\n  -> write ${join(dir, id + '.json')} as {"label":"...","body":"..."} to resume`);
  while (!existsSync(join(dir, id + '.json'))) await sleep(1000);
  const res = JSON.parse(readFileSync(join(dir, id + '.json'), 'utf8'));
  console.log('RESUMED ' + id);
  return res;
}

// Wait (up to 10 s) for an element to be visible and return its box; a missing element fails the take loudly.
export async function bbox(locator, timeout = 10000) {
  try { await locator.waitFor({ state: 'visible', timeout }); } catch { throw new Error('Element not visible within ' + timeout + ' ms: ' + locator); }
  await locator.scrollIntoViewIfNeeded({ timeout }).catch(() => {});
  return locator.boundingBox({ timeout });
}
