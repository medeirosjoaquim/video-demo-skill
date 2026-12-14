// Boxing an element that doesn't exist must fail fast with a clear message, not stall or silently skip.
const { record } = await import(new URL('../../scripts/webrec.mjs', import.meta.url).href);

await record('missing-element', 'eval · missing element', async (ui) => {
  await ui.goto('data:text/html,<h1>only a heading</h1>', 300);
  await ui.box(ui.page.locator('#does-not-exist'), 'nope');
}, { outDir: process.argv[2], transcript: true });
