// A take whose story doesn't happen must fail (non-zero exit) but still leave the partial video.
const { record } = await import(new URL('../../scripts/stage.mjs', import.meta.url).href);

await record('expect-failure', 'eval · expect failure', async (s) => {
  await s.run('echo apples', { expect: /oranges/, after: 100 });
  await s.caption('should never get here', 100);
}, { outDir: process.argv[2], transcript: true });
