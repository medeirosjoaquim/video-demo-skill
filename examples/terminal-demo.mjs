// Terminal-only demo: real commands, a comment, a highlight, a box, a cut wait, a title card.
// Run from the repo root: node examples/terminal-demo.mjs [outDir]
const { record } = await import(new URL('../scripts/stage.mjs', import.meta.url).href);

process.env.DEMO_API_TOKEN = 'sk-demo-1234567890'; // looks secret by name -> masked everywhere on screen

await record('example-terminal', 'Example · terminal demo', async (s) => {
  await s.card('A terminal demo', ['Real commands, real output, <span class="k">secrets masked</span>.'], 3000);
  await s.caption('First, what machine is this?');
  await s.run('uname -sr && node --version');
  await s.comment('Secrets never reach the screen:');
  await s.run('echo "token is $DEMO_API_TOKEN"');
  await s.highlight(/••••••••/);
  await s.boxTerm(/token is/, 'masked automatically', 2500);
  await s.skip(3000, 'a moment later');
  await s.run('ls /nonexistent', { after: 600 });
  await s.caption('Errors show in red. Done.', 2500);
}, { outDir: process.argv[2] ?? '.', tag: 'demo' });
