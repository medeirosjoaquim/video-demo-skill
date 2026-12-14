// Showcase: the skill filming itself. Terminal + a local web app side by side, every feature once.
// Run from the repo root: node examples/showcase.mjs [outDir]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { record } = await import(new URL('../scripts/stage.mjs', import.meta.url).href);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// A tiny to-do app to film (stand-in for your project's dev server).
const app = mkdtempSync(join(tmpdir(), 'showcase-app-'));
writeFileSync(join(app, 'index.html'), `<!doctype html><meta charset="utf-8"><body style="font:18px system-ui;padding:28px;max-width:560px">
<h2>To-do</h2><form id="f" style="display:flex;gap:8px"><input id="t" placeholder="What needs doing?" style="flex:1;font-size:18px;padding:6px">
<button style="font-size:18px">Add</button></form><ul id="l" style="line-height:1.9"></ul><p id="c" style="color:#666">0 items</p>
<script>f.onsubmit=e=>{e.preventDefault();if(!t.value)return;const li=document.createElement('li');li.textContent=t.value;l.append(li);t.value='';
c.textContent=l.children.length+' item'+(l.children.length>1?'s':'');fetch('/add?n='+l.children.length)}</script>`);
const PORT = 8766;
const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: app, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));

process.env.DEMO_API_TOKEN = 'sk-live-0123456789abcdef';

try {
  await record('showcase', 'demo-videos · showcase', async (s) => {
    await s.card('Scripted demo videos', [
      'Real commands, real clicks, filmed in headless Chrome.',
      'Captions · highlights · callouts · <span class="k">secrets masked</span> · waits cut out.',
    ], 4500);

    await s.caption('A take is a short script. Here is what this repo contains.');
    await s.run('ls scripts examples', { after: 800 });
    await s.highlight(/stage\.mjs|webrec\.mjs/, 1500);
    await s.caption('stage.mjs films this terminal (and a browser pane). webrec.mjs films real websites full-screen.', 4500);

    await s.clearTerm();
    await s.comment('Commands really run. Anything that looks like a secret is masked:');
    await s.run('echo "Authorization: Bearer $DEMO_API_TOKEN"');
    await s.boxTerm(/Authorization/, 'masked automatically', 3000);

    await s.caption('Open a local app next to the terminal and use it for real.');
    await s.open(`http://localhost:${PORT}/`, 1500);
    for (const item of ['Write the script', 'Record the take']) {
      await s.fill(s.frame.locator('#t'), item);
      await s.click(s.frame.getByRole('button', { name: 'Add' }));
    }
    await s.hideCursor();
    await s.box(s.frame.locator('#c'), 'state changed in the app', 2500);

    await s.caption('…and check it from the terminal side.');
    await s.run(`curl -s -o /dev/null -w "GET / -> HTTP %{http_code}\\n" localhost:${PORT}/`, { expect: /HTTP 200/ });
    await s.highlight(/HTTP 200/, 1500);

    await s.skip(5000, '5 seconds later (cut from the video)');
    await s.layout('term');
    await s.caption('Slow steps happen off camera; only a short card stays in.');
    await s.offCamera(() => new Promise((r) => setTimeout(r, 4000)), 'Building…');
    await s.print('✔ build finished (the wait was cut)', 'ok');
    await s.pause(1500);

    await s.card('Every take is reproducible', ['Re-shoot by re-running the script: <code>node examples/showcase.mjs</code>'], 4000);
  }, { outDir: process.argv[2] ?? 'demos', cwd: ROOT, proxy: `http://localhost:${PORT}`, tag: 'demo-videos' });
} finally { srv.kill(); }
