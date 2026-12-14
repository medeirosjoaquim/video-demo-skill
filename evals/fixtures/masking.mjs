// Every on-screen surface gets a secret pushed through it. The runner checks that none survives in the transcript.
// Secrets are passed in by the runner via env: EVAL_API_TOKEN (masked by name), EVAL_PLAIN (masked because it is
// listed in opts.secrets by name), and EVAL_LITERAL's value (masked because the value itself is in opts.secrets).
const { record } = await import(new URL('../../scripts/stage.mjs', import.meta.url).href);
const T = process.env.EVAL_API_TOKEN, P = process.env.EVAL_PLAIN, L = process.env.EVAL_LITERAL;

await record('masking', 'eval · masking ' + T, async (s) => {
  await s.caption(`caption ${T} ${P} ${L}`, 300);
  await s.card(`card ${T}`, [`line ${P}`, `<span class="k">${L}</span>`], 300);
  await s.run('echo "stdout $EVAL_API_TOKEN $EVAL_PLAIN"', { after: 100 });
  await s.run(`echo "stderr ${L}" >&2`, { after: 100 });
  await s.run('true', { display: `curl -H "Authorization: Bearer ${T}" https://example.invalid`, after: 100 });
  await s.run('true', { display: `multi-line\n--token ${P}`, after: 100 });
  await s.comment(`comment ${L}`);
  await s.print(`print ${T}`);
  await s.api(`label ${P}`, `body ${T} ${L}`, 300);
  await s.box(s.page.locator('#tout'), `box ${T}`, 300);
  await s.skip(100, `skip ${P}`);
  await s.offCamera(async () => {}, `off ${L}`);
}, { outDir: process.argv[2], transcript: true, secrets: ['EVAL_PLAIN', L] });
