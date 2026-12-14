// The browser pane must work with an app that forbids framing (X-Frame-Options + CSP frame-ancestors) and that
// relies on a Secure cookie and localStorage. The page reports what it can see; the take asserts it.
import http from 'node:http';
const { record } = await import(new URL('../../scripts/stage.mjs', import.meta.url).href);

const PAGE = `<!doctype html><meta charset="utf-8"><body style="font:20px system-ui;padding:20px">
<p id="st">checking</p><button id="b">Add</button> <span id="n">0</span>
<script>
localStorage.k = 'v';
st.textContent = (document.cookie.includes('sess=abc') ? 'cookie ok' : 'cookie MISSING') + ', ' + (localStorage.k === 'v' ? 'storage ok' : 'storage MISSING');
b.onclick = () => { n.textContent = +n.textContent + 1; };
</script>`;
const srv = http.createServer((req, res) => {
  if (req.url === '/') { res.writeHead(302, { location: `http://localhost:${srv.address().port}/app`, 'set-cookie': 'sess=abc; Path=/; Secure; SameSite=None' }); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" });
  res.end(PAGE);
});
await new Promise((r) => srv.listen(0, r)); // all interfaces: 'localhost' may resolve to ::1
const ORIGIN = `http://localhost:${srv.address().port}`;

try {
  await record('proxy-framing', 'eval · proxy framing', async (s) => {
    await s.open(ORIGIN + '/', 1500);
    const st = await s.frame.locator('#st').textContent();
    if (st !== 'cookie ok, storage ok') throw new Error('in-frame app state: ' + st);
    const url = await s.page.locator('#url').textContent();
    if (url !== ORIGIN + '/') throw new Error('address bar shows ' + url);
    await s.click(s.frame.locator('#b'), 'Add'); await s.click(s.frame.locator('#b'));
    const n = await s.frame.locator('#n').textContent();
    if (n !== '2') throw new Error('clicks did not reach the app: ' + n);
    await s.print('frame-checks-passed', 'ok');
  }, { outDir: process.argv[2], transcript: true, proxy: ORIGIN });
} finally { srv.close(); }
