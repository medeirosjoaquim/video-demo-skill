// Terminal features: typed command, real output, stderr, comment, print, cd/env persistence, highlight counts.
const { record } = await import(new URL('../../scripts/stage.mjs', import.meta.url).href);

await record('terminal-basics', 'eval · terminal basics', async (s) => {
  await s.caption('basics', 800);
  await s.run('echo hello-eval', { after: 200, expect: /hello-eval/ });
  await s.run('echo to-stderr >&2', { after: 200 });
  await s.comment('a comment line');
  await s.print('printed-line', 'ok');
  s.cd('/tmp'); s.env.EVAL_GREETING = 'hi-from-env';
  await s.run('pwd; echo "$EVAL_GREETING"', { after: 200, expect: /^\/tmp\nhi-from-env/ });
  const one = await s.highlight(/hello-eval/);
  const none = await s.highlight(/no-such-text-anywhere/);
  // 2 = the typed command and its output both contain the text
  if (one !== 2 || none !== 0) throw new Error(`highlight counts wrong: ${one}, ${none}`);
  await s.pause(1000);
}, { outDir: process.argv[2], transcript: true, captions: true });
