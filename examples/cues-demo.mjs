// Visual cues: s.cue() with highlight, box and zoom, a `$`-anchored pattern, and the scroll-off hint.
// Run from the skill folder: node examples/cues-demo.mjs [outDir]
const { record } = await import(new URL('../scripts/stage.mjs', import.meta.url).href);

await record('example-cues', 'Example · visual cues', async (s) => {
  await s.card('Visual cues', ['Highlight, box and <span class="k">zoom</span> on the line that matters.'], 3000);
  await s.caption('A report with one line worth pointing at.');
  await s.print('Readiness report · Goal 2');
  await s.print('A1 Problem and value      ✅ evidenced');
  await s.print('B1 Scope contradiction     ⚠️ two records disagree on guest merge', 'err');
  await s.print('C2 Nominated engineers     🟠 not verified');
  await s.print('Result: HOLD', 'ok');
  await s.pause(1200);

  // One call per cue: caption, then the effect.
  await s.cue({ pattern: /^Result: HOLD$/, kind: 'zoom', caption: 'The verdict first', scale: 2 }); // `$` works per line
  await s.cue({ pattern: /B1 Scope contradiction/, kind: 'box', label: 'The HOLD trigger', caption: 'The row behind it' });
  await s.cue({ pattern: /not verified/, caption: 'Unreadable sources are marked, never assumed' });

  // Lines that scroll off the top can't be pointed at: the error says so instead of "matched nothing".
  for (let i = 1; i <= 60; i++) await s.print(`filler line ${i}`, 'c');
  try { await s.zoom(/Readiness report/); throw new Error('expected a scroll-off error'); }
  catch (e) { if (!/scrolled off/.test(e.message)) throw e; await s.caption('Scrolled-off lines give a clear error.', 2500); }
}, { outDir: process.argv[2] ?? '.', tag: 'demo', transcript: true });
