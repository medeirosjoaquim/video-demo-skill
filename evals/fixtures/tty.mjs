// Real terminal (PTY + xterm.js): an interactive prompt, a full-screen curses TUI driven with arrow keys,
// Ctrl+C, the hand-back to the scripted terminal, and a clear failure when expected text never appears.
const { record } = await import(new URL('../../scripts/stage.mjs', import.meta.url).href);
const MENU = new URL('./tui-menu.py', import.meta.url).pathname;
const must = (ok, msg) => { if (!ok) throw new Error(msg); };

await record('tty', 'eval · real terminal', async (s) => {
  // 1. Interactive prompt: the program reads from the terminal, we type into it.
  let t = await s.tty('read -p "Your name? " n; echo "Hello, $n!"');
  await t.waitFor('Your name?'); // the typed "$ read -p ..." line contains this too; waitFor must ignore it
  await t.type('Ada'); await t.press('Enter');
  await t.waitFor(/Hello, Ada!/);
  must((await t.wait()) === 0, 'prompt: non-zero exit');

  // 2. Full-screen TUI: alternate screen, colors, arrow keys, a secret drawn by curses.
  t = await s.tty(`python3 ${MENU}`, { display: 'python3 tui-menu.py' });
  await t.waitFor('Pick a fruit');
  await t.press('Down');
  await t.waitFor('> banana');
  must((await t.highlight(/> banana/, 800)) === 1, 'tui: highlight did not find the selection');
  await t.box(/key: \S+/, 'masked on screen', 800);
  const menu = await t.snapshot('menu');
  must(menu.includes('key: ••••••••'), 'tui: secret not masked on screen:\n' + menu);
  await t.press('Enter');
  await t.waitFor('You picked: banana');
  must((await t.wait()) === 0, 'tui: non-zero exit');
  must(!(await t.screen()).includes('Pick a fruit'), 'tui: alternate screen not restored');

  // 3. Ctrl+C interrupts a running program (exit 130 = killed by SIGINT).
  t = await s.tty('echo started; sleep 100');
  await t.waitFor('started'); // again: must wait for the program's output, not the typed command
  await t.press('Ctrl+C');
  const code = await t.wait({ timeout: 5000 });
  must(code === 130, 'ctrl+c: exit code ' + code);
  must(!/Traceback/.test(await t.screen()), 'ctrl+c hit the pty helper instead of the program');

  // 4. Back to the scripted terminal.
  await s.run('echo back-to-script', { expect: /back-to-script/, after: 300 });

  // 5. Waiting for text that never comes fails clearly instead of hanging.
  t = await s.tty('echo nope', { display: false });
  let err = '';
  try { await t.waitFor('never-printed', { timeout: 1500 }); } catch (e) { err = e.message; }
  must(/exited|not on screen/.test(err), 'waitFor did not fail clearly: ' + err);
  await s.print('tty-checks-passed', 'ok');
}, { outDir: process.argv[2], transcript: true });
