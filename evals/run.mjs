#!/usr/bin/env node
// Deterministic evals for the recorders. Each case runs a fixture take (evals/fixtures/*.mjs) as a real child process,
// then checks what came out: exit code, wall time, the .mp4 (codec, size, fps, duration, frames not blank),
// and the take's transcript (a masked text log of everything that went on screen).
//
//   node evals/run.mjs                 # all cases
//   node evals/run.mjs masking cuts    # only cases whose name contains one of the words
//   EVAL_JOBS=1 node evals/run.mjs     # run sequentially (default 3 in parallel)
//
// Output: a pass/fail line per check, evals/.out/<case>/ (videos, transcripts, logs), evals/.out/results.json.
// Exit code 1 if any check fails.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const OUT = join(HERE, '.out');
const SECRETS = { EVAL_API_TOKEN: 'sk-eval-TOKEN-4f9a2c7e1b', EVAL_PLAIN: 'plain-value-8d3e6f', EVAL_LITERAL: 'literal-xyz-5c1a9b' };

// ---------- helpers ----------
const probe = (mp4) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
  'stream=codec_name,width,height,pix_fmt,r_frame_rate:format=duration', '-of', 'json', mp4]).toString());
// Luma min/max of one frame: a blank frame has max - min close to 0.
function frameRange(mp4, t) {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', mp4, '-frames:v', '1', '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', '-']).toString();
  const g = (k) => Number(out.match(new RegExp(`lavfi.signalstats.${k}=([\\d.]+)`))?.[1]);
  return g('YMAX') - g('YMIN');
}
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

function runTake(c, dir) {
  return new Promise((done) => {
    const t0 = Date.now();
    const ch = spawn(process.execPath, [join(HERE, 'fixtures', c.fixture), dir], { cwd: ROOT, env: { ...process.env, ...SECRETS, DEMO_TRANSCRIPT: '' } });
    let stdout = '', stderr = '';
    ch.stdout.on('data', (d) => { stdout += d; c.onStdout?.(stdout, dir); });
    ch.stderr.on('data', (d) => { stderr += d; });
    const kill = setTimeout(() => ch.kill('SIGKILL'), (c.timeout ?? 120) * 1000);
    ch.on('close', (code) => { clearTimeout(kill); done({ code, stdout, stderr, wall: (Date.now() - t0) / 1000 }); });
  });
}

// Standard checks on a finished video. Returns [name, ok, detail][]
function videoChecks(mp4, { min = 1, max = 600 } = {}) {
  if (!existsSync(mp4)) return [['video exists', false, mp4]];
  const p = probe(mp4); const s = p.streams[0]; const d = Number(p.format.duration);
  return [
    ['video exists', true, ''],
    ['h264 yuv420p', s.codec_name === 'h264' && s.pix_fmt === 'yuv420p', `${s.codec_name} ${s.pix_fmt}`],
    ['1440x900 @ 25 fps', s.width === 1440 && s.height === 900 && s.r_frame_rate === '25/1', `${s.width}x${s.height} ${s.r_frame_rate}`],
    [`duration ${min}-${max} s`, d >= min && d <= max, d.toFixed(1) + ' s'],
    ['middle frame not blank', frameRange(mp4, d / 2) > 40, 'luma range ' + frameRange(mp4, d / 2)],
  ];
}

// ---------- cases ----------
const CASES = [
  {
    name: 'terminal-basics', fixture: 'terminal-basics.mjs',
    check: ({ code, stderr }, dir) => {
      const t = read(join(dir, 'terminal-basics.transcript.txt'));
      return [
        ['exit 0', code === 0, stderr.slice(-300)],
        ...videoChecks(join(dir, 'terminal-basics.mp4'), { min: 5, max: 40 }),
        ['typed command logged', /type\s+\$ echo hello-eval/.test(t), ''],
        ['real stdout shown', /stdout\s+hello-eval/.test(t), ''],
        ['stderr shown as stderr', /stderr\s+to-stderr/.test(t), ''],
        ['comment + print', /comment\s+# a comment line/.test(t) && /print\s+printed-line/.test(t), ''],
        ['cd/env persist across run()', /stdout\s+\/tmp\s*\n(?:\[[ \d.]+s\] stdout)?\s+hi-from-env/.test(t), ''],
        ['highlight counts matches (2 and 0)', /hello-eval\/m? -> 2 matches/.test(t) && /-> 0 matches/.test(t), ''],
        ['exit codes logged', (t.match(/exit\s+0/g) || []).length === 3, ''],
      ];
    },
  },
  {
    name: 'masking', fixture: 'masking.mjs',
    check: ({ code, stdout, stderr }, dir) => {
      const t = read(join(dir, 'masking.transcript.txt'));
      const leaks = Object.entries(SECRETS).filter(([, v]) => t.includes(v) || stdout.includes(v)).map(([k]) => k);
      const surfaces = ['title', 'caption', 'card', 'stdout', 'stderr', 'type', 'comment', 'print', 'api', 'box', 'cut'];
      const missing = surfaces.filter((k) => !new RegExp(`\\]\\s+${k}\\s.*••••••••`).test(t));
      return [
        ['exit 0', code === 0, stderr.slice(-300)],
        ...videoChecks(join(dir, 'masking.mp4'), { min: 3, max: 60 }),
        ['no secret value anywhere in transcript/stdout', leaks.length === 0, leaks.join(', ')],
        ['mask applied on every surface', missing.length === 0, 'unmasked/missing: ' + missing.join(', ')],
        ['masked by env name (*TOKEN*)', /stdout\s+stdout •+ /.test(t), ''],
        ['masked by listed env name', /card\s+card •+ \| line •+/.test(t), ''],
        ['masked by literal value', /stderr\s+stderr •+/.test(t), ''],
      ];
    },
  },
  {
    name: 'cuts', fixture: 'cuts.mjs', timeout: 150,
    check: ({ code, wall, stderr }, dir) => {
      const mp4 = join(dir, 'cuts.mp4');
      const d = existsSync(mp4) ? Number(probe(mp4).format.duration) : NaN;
      return [
        ['exit 0', code === 0, stderr.slice(-300)],
        ...videoChecks(mp4, { min: 3, max: 30 }),
        ['~30 s of waiting removed', wall - d >= 27 && wall - d <= 40, `wall ${wall.toFixed(1)} s, video ${d.toFixed(1)} s`],
        ['cuts logged', (read(join(dir, 'cuts.transcript.txt')).match(/\bcut\s/g) || []).length === 2, ''],
      ];
    },
  },
  {
    name: 'expect-failure', fixture: 'expect-failure.mjs',
    check: ({ code, stderr }, dir) => {
      const t = read(join(dir, 'expect-failure.transcript.txt'));
      return [
        ['non-zero exit', code !== 0, 'exit ' + code],
        ['clear error', /did not match \/oranges\//.test(stderr), stderr.slice(-200)],
        ['partial video kept', existsSync(join(dir, 'expect-failure.mp4')), ''],
        ['failure in transcript, nothing after it ran', /FAILED/.test(t) && !/should never get here/.test(t), ''],
      ];
    },
  },
  {
    name: 'missing-element', fixture: 'missing-element.mjs', timeout: 60,
    check: ({ code, stderr, wall }, dir) => [
      ['non-zero exit', code !== 0, 'exit ' + code],
      ['says what was missing', /not visible within 10000 ms: locator\('#does-not-exist'\)/.test(stderr), stderr.slice(-200)],
      ['fails fast (< 25 s)', wall < 25, wall.toFixed(1) + ' s'],
      ['partial video kept', existsSync(join(dir, 'missing-element.mp4')), ''],
    ],
  },
  {
    name: 'proxy-framing', fixture: 'proxy-framing.mjs',
    check: ({ code, stderr }, dir) => {
      const t = read(join(dir, 'proxy-framing.transcript.txt'));
      return [
        ['exit 0 (cookie, storage, address bar, clicks verified in-take)', code === 0, stderr.slice(-400)],
        ...videoChecks(join(dir, 'proxy-framing.mp4'), { min: 3, max: 40 }),
        ['open + clicks logged', /open\s+http:\/\/localhost:\d+\//.test(t) && (t.match(/\bclick\s/g) || []).length === 2, ''],
      ];
    },
  },
  {
    name: 'wait-for', fixture: 'wait-for.mjs', timeout: 90,
    // Answer the request ~6 s after it appears, like an agent fetching data off camera.
    onStdout: (out, dir) => {
      if (!/WAITING wait-for-1/.test(out) || CASES.answered) return;
      CASES.answered = true;
      setTimeout(() => writeFileSync(join(dir, '.wait', 'wait-for-1.json'), JSON.stringify({ label: 'magic', body: 'number=7' })), 6000);
    },
    check: ({ code, wall, stderr }, dir) => {
      const mp4 = join(dir, 'wait-for.mp4');
      const d = existsSync(mp4) ? Number(probe(mp4).format.duration) : NaN;
      return [
        ['exit 0', code === 0, stderr.slice(-300)],
        ['request file written', read(join(dir, '.wait', 'wait-for-1.req')).includes('need the magic number'), ''],
        ['answer shown', /api\s+API · magic\s*\n\s+number=7/.test(read(join(dir, 'wait-for.transcript.txt'))), ''],
        ['wait cut from video', wall - d >= 5, `wall ${wall.toFixed(1)} s, video ${d.toFixed(1)} s`],
      ];
    },
  },
  {
    name: 'webrec-basics', fixture: 'webrec-basics.mjs',
    check: ({ code, stderr }, dir) => {
      const t = read(join(dir, 'webrec-basics.transcript.txt'));
      return [
        ['exit 0 (overlay, fill, sameTab, one tab verified in-take)', code === 0, stderr.slice(-400)],
        ...videoChecks(join(dir, 'webrec-basics.mp4'), { min: 3, max: 40 }),
        ['click counter counted', /click\s+next \(clicks: 2\)/.test(t), 'fill() clicks the field first, so "next" is click 2'],
        ['caption masked', /caption\s+token is •+/.test(t) && !t.includes(SECRETS.EVAL_API_TOKEN), ''],
      ];
    },
  },
  {
    name: 'tty', fixture: 'tty.mjs', timeout: 150,
    check: ({ code, stderr }, dir) => {
      const t = read(join(dir, 'tty.transcript.txt'));
      const menu = t.match(/screen\s+\(menu\)\n([\s\S]*?)\n\[/)?.[1] ?? '';
      return [
        ['exit 0 (prompt, TUI, Ctrl+C, hand-back, waitFor failure verified in-take)', code === 0, stderr.slice(-500)],
        ...videoChecks(join(dir, 'tty.mp4'), { min: 5, max: 60 }),
        ['typed into an interactive prompt', /screen\s+\(final\)\n.*\n\s+Your name\? Ada\n\s+Hello, Ada!/.test(t), ''],
        ['arrow key moved the TUI selection', /press\s+Down\n.*saw\s+\/> banana\//.test(t) && /> banana/.test(menu) && !/> apple/.test(menu), menu.trim().split('\n').join(' | ')],
        ['secret drawn by curses is masked', /key: ••••••••/.test(menu) && !t.includes(SECRETS.EVAL_API_TOKEN), ''],
        ['alternate screen restored on exit', /You picked: banana/.test(t), ''],
        ['Ctrl+C reached the program (exit 130, no helper traceback)', /press\s+Ctrl\+C\n.*exit\s+130/.test(t) && !/Traceback/.test(t), ''],
        ['tty highlight + box', /highlight \/> banana\/ -> 1 match/.test(t) && /box\s+masked on screen/.test(t), ''],
        ['back to the scripted terminal', /stdout\s+back-to-script/.test(t), ''],
      ];
    },
  },
  {
    name: 'contact-sheet', after: 'terminal-basics',
    run: async (dir) => {
      const mp4 = join(OUT, 'terminal-basics', 'terminal-basics.mp4'); const png = join(dir, 'sheet.png');
      try { execFileSync(join(ROOT, 'scripts', 'contact-sheet.sh'), [mp4, png, '3', '2']); } catch (e) { return [['script runs', false, String(e.stderr || e)]]; }
      const s = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'json', png]).toString()).streams[0];
      return [['png written', existsSync(png), ''], ['3x2 grid of 480 px frames', s.width >= 1440 && s.width <= 1460 && s.height > 400, `${s.width}x${s.height}`]];
    },
  },
];

// ---------- runner ----------
const filter = process.argv.slice(2);
const selected = CASES.filter((c) => !filter.length || filter.some((f) => c.name.includes(f)));
if (selected.some((c) => c.after) && !selected.some((c) => c.name === 'terminal-basics')) selected.unshift(CASES[0]);
mkdirSync(OUT, { recursive: true });
const jobs = Number(process.env.EVAL_JOBS ?? 3);
const results = [];

async function runCase(c) {
  const dir = join(OUT, c.name); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  let checks, r;
  try {
    if (c.run) checks = await c.run(dir);
    else {
      r = await runTake(c, dir);
      writeFileSync(join(dir, 'stdout.log'), r.stdout); writeFileSync(join(dir, 'stderr.log'), r.stderr);
      checks = c.check(r, dir);
    }
  } catch (e) { checks = [['case ran', false, String(e.stack || e)]]; }
  const ok = checks.every(([, pass]) => pass);
  results.push({ name: c.name, ok, seconds: (Date.now() - t0) / 1000, checks: checks.map(([n, p, d]) => ({ check: n, pass: !!p, detail: d })) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  for (const [n, p, d] of checks) if (!p || process.env.EVAL_VERBOSE) console.log(`   ${p ? '✓' : '✗'} ${n}${d ? '  — ' + String(d).trim().split('\n').slice(-3).join(' | ') : ''}`);
}

const queue = selected.filter((c) => !c.after); const later = selected.filter((c) => c.after);
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { while (queue.length) await runCase(queue.shift()); }));
for (const c of later) await runCase(c);

writeFileSync(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
const failed = results.filter((r) => !r.ok);
const nChecks = results.reduce((a, r) => a + r.checks.length, 0), nFail = results.reduce((a, r) => a + r.checks.filter((c) => !c.pass).length, 0);
console.log(`\n${results.length - failed.length}/${results.length} cases passed, ${nChecks - nFail}/${nChecks} checks. Details: ${join(OUT, 'results.json')}`);
process.exit(failed.length ? 1 : 0);
