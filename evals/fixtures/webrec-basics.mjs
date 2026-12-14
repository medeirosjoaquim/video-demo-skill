// webrec: overlay present, click counter counts, sameTab keeps a target=_blank journey in one recording,
// fill types visibly, captions are masked.
import http from 'node:http';
const { record } = await import(new URL('../../scripts/webrec.mjs', import.meta.url).href);

const srv = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(req.url === '/next'
    ? '<h1 id="h">second page</h1>'
    : '<h1>first page</h1><input id="q"><a id="go" href="/next" target="_blank">next</a>');
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}`;

try {
  await record('webrec-basics', 'eval · webrec', async (ui) => {
    await ui.goto(BASE + '/', 500);
    if (!(await ui.page.locator('#__ov_cap').count())) throw new Error('overlay not injected');
    await ui.countClicks(true);
    await ui.caption('token is ' + process.env.EVAL_API_TOKEN, 300);
    await ui.fill(ui.page.locator('#q'), 'typed-visibly');
    if ((await ui.page.locator('#q').inputValue()) !== 'typed-visibly') throw new Error('fill failed');
    await ui.click(ui.page.locator('#go'), 'next', { sameTab: true });
    if (!ui.page.url().endsWith('/next')) throw new Error('sameTab: still on ' + ui.page.url());
    if (ui.page.context().pages().length !== 1) throw new Error('a second tab was opened');
    if (!(await ui.page.locator('#__ov_cap').count())) throw new Error('overlay missing after navigation');
    await ui.box(ui.page.locator('#h'), 'arrived', 500);
  }, { outDir: process.argv[2], transcript: true });
} finally { srv.close(); }
