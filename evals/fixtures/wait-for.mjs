// waitFor() pauses until an answer file appears (the runner writes it), shows it, and cuts the wait.
const { record } = await import(new URL('../../scripts/stage.mjs', import.meta.url).href);

await record('wait-for', 'eval · waitFor', async (s) => {
  await s.run('echo asking', { after: 200 });
  const r = await s.waitFor('need the magic number');
  await s.api(r.label, r.body, 800);
}, { outDir: process.argv[2], transcript: true });
