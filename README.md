# demo-videos

An agent skill (and a small Node library) for recording **scripted, narrated MP4 demo videos** of things running on
your computer: CLI commands with their real output in a styled terminal, a web app in a browser pane next to it, or a
real website full-screen.

![showcase](demos/showcase.gif)

Full showcase: [`demos/showcase.mp4`](demos/showcase.mp4) — made by [`examples/showcase.mjs`](examples/showcase.mjs).

## What you get

- **Real commands, real clicks.** Commands are typed on screen and actually run in bash, and their output streams in.
  Clicks in the browser pane really click.
- **A real terminal too.** `s.tty()` runs interactive and full-screen programs (prompts, REPLs, `vim`, `htop`,
  `less`, agent CLIs) in a pseudo-terminal rendered by xterm.js, driven with keystrokes.
- **Narration and callouts:** a caption bar, title cards, yellow text highlights, red boxes with labels, a visible
  cursor dot, a live UTC clock, and a click counter.
- **Secrets masked:** any env var that looks like a secret (`*TOKEN*`, `*SECRET*`, `*API_KEY*`, …) shows as
  `••••••••` in typed text and output.
- **Waits cut out:** `skip()`, `offCamera()` and `waitFor()` leave a short card, and ffmpeg removes the waiting.
- **Reproducible:** a take is a script; re-shoot by re-running it. Works headless, with no screen capture.
- **Review built in:** `contact-sheet.sh` turns a take into a grid of timestamped frames, so you (or an agent) can
  check it at a glance.

## Requirements

Node ≥ 18, ffmpeg/ffprobe, python3 (for `s.tty()`), and Google Chrome or Chromium (or `npx playwright install chromium`).

```bash
scripts/setup.sh        # installs playwright-core, checks Chrome + ffmpeg
```

## Quick start

```js
// my-take.mjs
const { record } = await import('/path/to/this/repo/scripts/stage.mjs');

await record('01-hello', 'Hello demo', async (s) => {
  await s.card('Hello', ['A <span class="k">real</span> command:'], 3000);
  await s.caption('What machine is this?');
  await s.run('uname -a', { expect: /Linux|Darwin/ });
  await s.highlight(/Linux|Darwin/);
  await s.open('http://localhost:3000/');                // browser pane next to the terminal
  await s.click(s.frame.getByRole('button', { name: 'Sign up' }), 'Sign up');
}, { outDir: 'videos', proxy: 'http://localhost:3000' });
```

```bash
node my-take.mjs                                       # → videos/01-hello.mp4
scripts/contact-sheet.sh videos/01-hello.mp4           # → videos/01-hello.sheet.png
```

## Two recorders

| | `scripts/stage.mjs` | `scripts/webrec.mjs` |
|---|---|---|
| Films | a fake desktop: terminal, browser pane, or both | the real page, full-screen |
| Use for | CLIs, scripts, APIs, an app plus the commands behind it | web journeys, signed-in apps (profile via `scripts/login.mjs`) |

Full API and options: [`references/api.md`](references/api.md).

## Examples

| script | video |
|---|---|
| [`examples/showcase.mjs`](examples/showcase.mjs) | [`demos/showcase.mp4`](demos/showcase.mp4) |
| [`examples/terminal-demo.mjs`](examples/terminal-demo.mjs) | [`demos/example-terminal.mp4`](demos/example-terminal.mp4) |
| [`examples/split-demo.mjs`](examples/split-demo.mjs) | [`demos/example-split.mp4`](demos/example-split.mp4) |
| [`examples/web-demo.mjs`](examples/web-demo.mjs) | [`demos/example-web.mp4`](demos/example-web.mp4) |
| [`examples/tty-demo.mjs`](examples/tty-demo.mjs) | [`demos/example-tty.mp4`](demos/example-tty.mp4) |

Run any of them from the repo root: `node examples/showcase.mjs`.

## Evals

```bash
npm test               # recorder evals: 10 fixture takes, 74 checks, about 1 minute
npm run eval:agent     # agent evals: real Claude Code sessions use the skill (costs tokens)
```

See [`evals/README.md`](evals/README.md) for what each case proves.

## Use as an agent skill

Copy or symlink this folder into your agent's skills directory (for example `~/.agents/skills/demo-videos` or
`~/.claude/skills/demo-videos`). [`SKILL.md`](SKILL.md) tells the agent when to use it, how to write a take, and to
review every take's contact sheet before calling it done.

## Limits

- The browser pane and `webrec` pages are **not** masked, so don't film pages that show secrets.
- In `s.tty()`, secrets are masked in the terminal stream as it is drawn (best effort, see `references/api.md`).
- Native (non-web) desktop apps aren't covered.
- Videos are silent. Add a voice-over or music with ffmpeg.

## License

[MIT](LICENSE)
