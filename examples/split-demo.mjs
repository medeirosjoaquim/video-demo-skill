// Split demo: starts a local web server from the terminal, then shows the app in the browser pane next to it.
// Run from the repo root: node examples/split-demo.mjs [outDir]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { record } = await import(new URL('../scripts/stage.mjs', import.meta.url).href);

// A tiny app to film. In real use this is your project's dev server.
const dir = mkdtempSync(join(tmpdir(), 'demo-app-'));
writeFileSync(join(dir, 'index.html'), `<!doctype html><body style="font:20px system-ui;padding:30px">
<h1>Counter</h1><button id="b" style="font-size:22px">Add one</button> <span id="n">0</span>
<script>b.onclick=()=>{n.textContent=+n.textContent+1;fetch('/clicked?'+n.textContent)}</script>`);
const PORT = 8765;
const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((r) => setTimeout(r, 800));

try {
  await record('example-split', 'Example · app + terminal', async (s) => {
    await s.caption('The app is running locally. Open it in the browser pane.');
    await s.open(`http://localhost:${PORT}/`, 1500);
    const btn = s.frame.getByRole('button', { name: 'Add one' });
    await s.click(btn, 'click 1'); await s.unbox();
    await s.click(btn); await s.click(btn);
    await s.box(s.frame.locator('#n'), 'count = 3', 2000);
    await s.caption('The server saw each click:');
    await s.run(`curl -s -o /dev/null -w "HTTP %{http_code}\\n" http://localhost:${PORT}/`);
    await s.layout('term');
    await s.caption('Back to the terminal only.', 2000);
  }, { outDir: process.argv[2] ?? '.', proxy: `http://localhost:${PORT}` });
} finally { srv.kill(); }
