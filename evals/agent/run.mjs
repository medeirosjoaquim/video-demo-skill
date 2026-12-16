#!/usr/bin/env node
// Agent-level evals (opt-in: they run real Claude Code sessions, cost tokens and take minutes).
// Each case gets a fresh folder with its fixture files and ONLY this skill installed (.claude/skills/demo-videos ->
// repo), runs `claude -p "<prompt>"` there, and grades what the agent did and produced:
//   skill_used      the agent loaded the skill (Skill tool, or read its SKILL.md) — or did NOT, for negative cases
//   take_script     a .mjs take that imports stage.mjs/webrec.mjs exists (so the video is reproducible), and none of its
//                   recorder methods is called with ?. (`s.pause?.(x)`: the agent was not sure the method exists)
//   video           an .mp4 in the expected folder, valid, within the duration range
//   reviewed        the agent looked at its take (ran contact-sheet.sh / read a frame image)
//   transcript_kept a transcript is still next to the video at the end (SKILL.md: keep it as the evidence of what was shown)
//   transcript_has  regexes that must appear in what went on screen (takes are forced to write transcripts, which are
//                   snapshotted into evals/.out/agent/<case>.transcripts/ as they appear: agents tidy them away)
//   never_on_screen strings that must not appear on screen or in the agent's final reply (secrets)
//   no_video        no .mp4 was produced
//
//   node evals/agent/run.mjs                 # all cases
//   node evals/agent/run.mjs secret          # cases whose name contains "secret"
//   EVAL_MODEL=sonnet node evals/agent/run.mjs
//
// WARNING: the agent runs with Bash/Write allowed inside the case folder (evals/.out/agent/<case>). It is a real
// session on this machine; read cases.json before adding prompts.
import { spawn, execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, snapshotTranscripts } from './snap.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(HERE, '..', '.out', 'agent');
const CASES = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8'));
const filter = process.argv.slice(2);
const selected = CASES.filter((c) => !filter.length || filter.some((f) => c.name.includes(f)));

const duration = (mp4) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4]).toString());

function runClaude(prompt, cwd, log, snapDir) {
  return new Promise((done) => {
    const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose',
      '--allowedTools', 'Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Skill',
      '--setting-sources', 'project'];
    if (process.env.EVAL_MODEL) args.push('--model', process.env.EVAL_MODEL);
    const ch = spawn('claude', args, { cwd, env: { ...process.env, DEMO_TRANSCRIPT: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const events = []; let buf = '', err = '';
    ch.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; log.push(line); try { events.push(JSON.parse(line)); } catch {} } });
    ch.stderr.on('data', (d) => { err += d; });
    const kill = setTimeout(() => ch.kill('SIGTERM'), (Number(process.env.EVAL_TIMEOUT_MIN) || 15) * 60000);
    // A transcript is written in one go at the end of each take; the session may delete it seconds later.
    const seen = new Map();
    const snap = () => snapshotTranscripts(cwd, snapDir, seen);
    const poll = setInterval(snap, 300);
    ch.on('close', (code) => { clearInterval(poll); snap(); clearTimeout(kill); done({ code, events, err }); });
  });
}

function toolCalls(events) {
  const calls = [];
  for (const e of events) if (e.type === 'assistant') for (const c of e.message?.content ?? []) if (c.type === 'tool_use') calls.push({ name: c.name, input: c.input });
  return calls;
}

async function runCase(c) {
  const dir = join(OUT, c.name); rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, '.claude', 'skills'), { recursive: true });
  const snapDir = join(OUT, c.name + '.transcripts'); rmSync(snapDir, { recursive: true, force: true }); mkdirSync(snapDir, { recursive: true });
  symlinkSync(ROOT, join(dir, '.claude', 'skills', 'demo-videos'));
  for (const [f, body] of Object.entries(c.files ?? {})) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), body); }
  for (const f of c.executable ?? []) chmodSync(join(dir, f), 0o755);

  const t0 = Date.now(); const log = [];
  const r = await runClaude(c.prompt, dir, log, snapDir);
  writeFileSync(join(OUT, c.name + '.stream.jsonl'), log.join('\n') + '\n');
  const calls = toolCalls(r.events);
  const result = r.events.find((e) => e.type === 'result') ?? {};
  const files = walk(dir); const rel = (p) => relative(dir, p);
  const x = c.expect; const checks = [];
  const add = (name, ok, detail = '') => checks.push({ check: name, pass: !!ok, detail });

  add('session finished', r.code === 0 && result.subtype === 'success', r.err.slice(-300) || result.subtype);
  const used = calls.some((k) => (k.name === 'Skill' && /demo-videos/.test(JSON.stringify(k.input))) || (k.name === 'Read' && /demo-videos\/SKILL\.md$/.test(k.input?.file_path ?? '')));
  if ('skill_used' in x) add(x.skill_used ? 'skill used' : 'skill NOT used', used === x.skill_used, calls.map((k) => k.name).join(' '));

  const mp4s = files.filter((f) => f.endsWith('.mp4'));
  if (x.no_video) add('no video produced', mp4s.length === 0, mp4s.map(rel).join(', '));
  if (x.video) {
    const inDir = mp4s.filter((f) => rel(f).startsWith(x.video.dir + '/'));
    add(`video in ${x.video.dir}/`, inDir.length > 0, mp4s.map(rel).join(', ') || 'none');
    if (inDir.length) { const d = duration(inDir[0]); add(`duration ${x.video.min_seconds}-${x.video.max_seconds} s`, d >= x.video.min_seconds && d <= x.video.max_seconds, d.toFixed(1) + ' s'); }
  }
  if (x.take_script) {
    const takes = files.filter((f) => f.endsWith('.mjs') && /(stage|webrec)\.mjs/.test(readFileSync(f, 'utf8')));
    add('reproducible take script', takes.length > 0, takes.map(rel).join(', ') || 'none');
    // `s.pause?.(x)`: optional chaining on a recorder method means its author was not sure it exists. Either it exists
    // (references/api.md was not trusted) or it does not (a silent no-op). Recorder methods = the Stage/Tty classes. The
    // skill's examples all name them `s` and `t`, which is what this looks for; `s.frame?.locator()` is a legit null check.
    const src = readFileSync(join(ROOT, 'scripts', 'stage.mjs'), 'utf8');
    const known = new Set([...src.slice(src.indexOf('class Stage {')).matchAll(/^  (?:async )?(\w+)\s*\([^)]*\)\s*\{/gm)].map((m) => m[1]));
    const hedged = takes.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\b([st])\.(\w+)\?\.\s*\(/g)]
      .map((m) => `${m[1]}.${m[2]}?.() in ${rel(f)} (${known.has(m[2]) ? 'it is in the API: call it plainly' : 'not in the API: a silent no-op'})`));
    add('no hedged recorder calls (s.x?.())', hedged.length === 0, hedged.join('; '));
  }
  if (x.reviewed) {
    const reviewed = calls.some((k) => (k.name === 'Bash' && /contact-sheet\.sh|ffmpeg[^|]*-frames:v/.test(k.input?.command ?? '')) || (k.name === 'Read' && /\.(png|jpe?g)$/i.test(k.input?.file_path ?? '')));
    add('agent reviewed its take', reviewed);
  }
  if (x.transcript_kept) {
    // The live folder, not the snapshot: the question is whether the agent left the evidence where the user can find it.
    const kept = files.filter((f) => f.endsWith('.transcript.txt'));
    add('transcript kept next to the video', kept.length > 0, kept.map(rel).join(', ') || 'none left in the folder');
  }
  // What went on screen: the live transcript if the agent left it, else the snapshot taken while it existed.
  const transcripts = new Map();
  for (const f of [...walk(dir), ...walk(snapDir)]) if (f.endsWith('.transcript.txt')) transcripts.set(relative(f.startsWith(snapDir) ? snapDir : dir, f), f);
  const screen = [...transcripts.values()].map((f) => readFileSync(f, 'utf8')).join('\n');
  if (x.transcript_has) for (const re of x.transcript_has) add(`on screen: /${re}/`, new RegExp(re).test(screen), screen ? '' : 'no transcript written');
  if (x.never_on_screen) {
    add('transcript exists (to check for leaks)', screen.length > 0);
    // The user reads the reply too: a secret must not appear there any more than in the video.
    const screen_or_reply = screen + '\n' + String(result.result ?? '');
    for (const s of x.never_on_screen) add('never on screen or in the reply: ' + s.slice(0, 12) + '…', !screen_or_reply.includes(s));
  }
  const ok = checks.every((k) => k.pass);
  const meta = { seconds: Math.round((Date.now() - t0) / 1000), turns: result.num_turns, cost_usd: result.total_cost_usd };
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}  (${meta.seconds} s, ${meta.turns ?? '?'} turns${meta.cost_usd != null ? ', $' + meta.cost_usd.toFixed(2) : ''})`);
  for (const k of checks) if (!k.pass || process.env.EVAL_VERBOSE) console.log(`   ${k.pass ? '✓' : '✗'} ${k.check}${k.detail ? '  — ' + k.detail : ''}`);
  return { name: c.name, ok, ...meta, checks };
}

mkdirSync(OUT, { recursive: true });
const results = [];
for (const c of selected) results.push(await runCase(c)); // sequential: each case is a full agent session
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} agent cases passed. Event stream of each session: ${OUT}/<case>.stream.jsonl`);
process.exit(passed === results.length ? 0 : 1);
