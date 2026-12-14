// Web demo: film a real site full-screen with the overlay (captions, boxes, cursor, click counter).
// Run from the repo root: node examples/web-demo.mjs [outDir]
const { record } = await import(new URL('../scripts/webrec.mjs', import.meta.url).href);

await record('example-web', 'Example · a real web page', async (ui) => {
  await ui.goto('https://example.com/', 1500);
  await ui.card('Filming a real page', ['Overlay: caption bar, UTC clock, <span class="k">click counter</span>.'], 3000);
  await ui.countClicks(true);
  await ui.caption('What the page says about itself:');
  await ui.box(ui.page.locator('p').first(), 'the first paragraph', 2500);
  await ui.caption('Follow the link (forced into this tab so it stays in the recording).');
  await ui.click(ui.page.getByRole('link').first(), 'the link', { sameTab: true });
  await ui.caption('One click, and we are on the IANA page.', 3000);
}, { outDir: process.argv[2] ?? '.' });
