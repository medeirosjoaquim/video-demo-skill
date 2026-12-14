// skip() and offCamera() must remove their waiting time from the video.
const { record } = await import(new URL('../../scripts/stage.mjs', import.meta.url).href);

await record('cuts', 'eval · cuts', async (s) => {
  await s.run('echo before', { after: 300 });
  await s.skip(20000, '20 s later');
  const v = await s.offCamera(() => new Promise((r) => setTimeout(() => r(42), 10000)), 'working 10 s');
  if (v !== 42) throw new Error('offCamera did not return the function result');
  await s.run('echo after', { after: 300 });
}, { outDir: process.argv[2], transcript: true });
