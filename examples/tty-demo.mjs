// Real-terminal demo: a Python REPL and `less`, driven with keystrokes in a PTY rendered by xterm.js.
// Run from the repo root: node examples/tty-demo.mjs [outDir]
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { record } = await import(new URL('../scripts/stage.mjs', import.meta.url).href);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

await record('example-tty', 'Example · a real terminal', async (s) => {
  await s.card('Interactive programs', ['A real terminal: REPLs, pagers, full-screen apps, driven by <span class="k">keystrokes</span>.'], 3500);

  await s.caption('An interactive Python session: type, press Enter, read the answer.');
  let t = await s.tty('python3 -q', { display: 'python3' });
  await t.waitFor('>>>');
  await t.type('2 ** 100'); await t.press('Enter');
  await t.waitFor('1267650600228229401496703205376');
  await t.highlight(/1267650600228229401496703205376/, 2000);
  await t.type('import platform; platform.system()'); await t.press('Enter');
  await t.waitFor(/'\w+'/);
  await t.press('Ctrl+D'); await t.wait();

  await s.caption('A full-screen pager: scroll, search, quit.');
  t = await s.tty('less README.md');
  await t.waitFor('# demo-videos');
  await t.press('Space'); await s.pause(800);
  await t.type('/Evals'); await t.press('Enter');
  await t.waitFor('Evals');
  await t.box(/Evals/, 'search hit', 2000);
  await t.press('q'); await t.wait();

  await s.caption('Back to the scripted terminal whenever you want.', 2500);
  await s.run('echo "done"', { after: 800 });
}, { outDir: process.argv[2] ?? 'demos', cwd: ROOT, tag: 'demo-videos', fontSize: 17 });
