---
name: demo-videos
description: Record scripted, narrated MP4 demo videos of things running on this computer — CLI commands and their real output in a styled fake terminal, local or remote web apps in a browser pane beside it, or real websites full-screen (including signed-in ones) — with typed commands, captions, title cards, yellow highlights, red callout boxes, a visible cursor, a live UTC clock, a click counter, automatic secret masking, and off-camera waits cut out by ffmpeg. Built on Playwright + headless Chrome; every take is a reproducible .mjs script. Use when someone wants a demo video, screencast, walkthrough, bug-reproduction video, evidence recording, "record the terminal", "film this flow", or a video of a CLI tool or web app; not for generated/AI footage or music videos (see video-production).
---

# Demo videos

A take is a short Node script. It drives headless Chrome; Playwright records the page to video; ffmpeg cuts the waits and
writes an H.264 `.mp4`. Commands shown in the terminal **really run** (bash), and clicks in the browser **really click**.
Nothing is screen-captured, so it works headless, the layout is identical every time, and a take can be re-shot by
re-running the script.

Paths below are relative to this skill's folder (`~/.agents/skills/demo-videos`).

## 0. Setup (once)

```bash
~/.agents/skills/demo-videos/scripts/setup.sh   # npm install playwright-core, checks Chrome + ffmpeg
```

Needs Node, ffmpeg, and `python3` (for `tty()`'s pseudo-terminal; Linux/macOS).
Chrome is found at `$CHROME_PATH`, `/usr/bin/google-chrome`, Chromium, or Playwright's `~/.cache/ms-playwright`.
Run `npx playwright install chromium` if there is none.

## 1. Pick the recorder

| What to show | Use | Looks like |
|---|---|---|
| CLI commands, scripts, logs, API calls | `scripts/stage.mjs`, layout `term` | header + terminal + caption bar |
| Interactive or full-screen terminal programs: prompts, REPLs, `vim`, `htop`, `less`, agent CLIs | `stage.mjs`, `s.tty()` | a real terminal (PTY + xterm.js) in the same pane |
| An app **and** the commands that drive/inspect it | `stage.mjs`, layout `split` (auto on `s.open()`) | browser pane (58%) + terminal |
| A web app only, inside a framed browser with a fake address bar | `stage.mjs`, layout `browser` | browser pane full width |
| A real site full-screen, incl. sites you must be signed in to | `scripts/webrec.mjs` (+ `login.mjs` once) | the real page + overlay caption bar |

Native desktop (non-web) GUI apps are **not** covered. See `references/api.md` → "Native apps".

## 2. Write the take

Put take scripts in the project, e.g. `videos/recorder/NN-topic.mjs`, so they stay reproducible. Load the library by
absolute path (dependencies resolve from the skill folder):

```js
const { record } = await import(process.env.HOME + '/.agents/skills/demo-videos/scripts/stage.mjs');

await record('01-install-and-run', 'Video 1 · Install and run', async (s) => {
  await s.card('Install and run', ['From a clean clone to a <span class="k">running server</span>.'], 4000);
  await s.caption('Install dependencies.');
  await s.run('npm ci', { expect: /added \d+ packages/ });
  await s.comment('Start the server in the background and hit the health endpoint:');
  await s.run('curl -s localhost:3000/health');
  await s.highlight(/"status":"ok"/);
  await s.open('http://localhost:3000/', 2000);           // switches to split layout
  await s.click(s.frame.getByRole('button', { name: 'Sign up' }), 'Sign up');
}, { outDir: 'videos', cwd: '/path/to/project', proxy: 'http://localhost:3000', envFile: '.env' });
```

Then: `node videos/recorder/01-install-and-run.mjs` → prints `VIDEO <path>.mp4`.

Interactive programs go through `s.tty()`. It runs them in a real pseudo-terminal and drives them with keystrokes.
The patterns below are placeholders; record once, then match the program's real screen text (see its `screen`
snapshots in the transcript):

```js
const t = await s.tty('copilot', { cwd: '/path/to/project' });  // types "$ copilot" at a prompt, then starts it
await t.waitFor(/How can I help/, { timeout: 60000 });           // wait for the program's text (never the typed command)
await t.type('add a --version flag to cli.js'); await t.press('Enter');
await t.waitFor(/Done|Applied/, { timeout: 600000 });
await t.box(/cli\.js/, 'the file it changed');
await t.press('Ctrl+C'); await t.wait();                        // exit code; logs the final screen
await s.run('git diff --stat');                                 // back to the scripted terminal automatically
```

Full method list (`run`, `type`, `comment`, `print`, `highlight`, `boxTerm`, `zoom`, `cue`, `api`, `open`, `click`,
`fill`, `box`, `skip`, `offCamera`, `waitFor`, …) and all options: **`references/api.md`**. Working examples: `examples/`.
Every method listed there exists: call it plainly. If you are unsure of a name, look it up instead of hedging with
`s.something?.()` — a hedged call on a method that doesn't exist is a silent no-op, and the video just misses the step.

### Visual cues: point at what matters

After the output that proves the point, add a cue on the key line: a caption saying why it matters, plus a
highlight, a red box or a zoom. `s.cue()` does both in one call (also `t.cue()` in a `tty()` session):

```js
await s.cue({ pattern: /^Result: HOLD$/, kind: 'zoom', caption: 'The verdict first', scale: 2 });
await s.cue({ pattern: /B1 Scope contradiction/, kind: 'box', label: 'The HOLD trigger', caption: 'The row behind it' });
await s.cue({ pattern: /not verified/, caption: 'Unreadable sources are marked, never assumed' });
```

- Use a **zoom** for the one headline result, a **box** for the cause or trigger, and **highlights** for supporting
  lines. Two to five cues per screen of output is plenty.
- Patterns match within one printed line (`$` = end of that line). Point at a short, unique piece of text: wrapped
  text and lines that scrolled off the top don't match, and the error says which.
- A cue that matches nothing throws, so the take fails instead of shipping a video with a missing cue.
- Example: `examples/cues-demo.mjs`.

### Agent CLIs (Copilot, Claude Code, …): record first, replay later

Filming an agent live shows minutes of thinking and noisy tool calls. For long agent runs it is better to run the
agent headless first, then replay the steps worth showing from its session log on this stage, with `print()`,
`clearTerm()` and cues. Nothing is invented: the replay shows the recorded prompt, tool calls and answer. If this
project has `copilot-traces/` (a trace reader and replayer for Copilot CLI sessions built on this skill), use it.

## 3. Look at every take before calling it done

```bash
~/.agents/skills/demo-videos/scripts/contact-sheet.sh videos/01-install-and-run.mp4   # → .sheet.png, 4x4 timestamped frames
```

For a text check, record with `{ transcript: true }` (or `DEMO_TRANSCRIPT=1`): `<name>.transcript.txt` lists
everything that went on screen, including `tty()` screen snapshots as rendered. Grep it for secrets and for the output
the take claims to show. Keep it next to the video when you tidy up: it is the evidence of what the video shows.

Read the PNG. Check: text readable, highlights and boxes on the right thing, no secret visible, no stale caption,
cut points clean, nothing stuck (a long run of identical frames = a stall). For a specific moment:
`ffmpeg -ss 12 -i take.mp4 -frames:v 1 f.png`. Re-shoot by re-running the script; never patch the video by hand.

## Rules that keep takes honest and safe

- **Real means real.** `s.run()` executes in bash with your env: no `rm`, deploys, or outage triggers in a take unless
  that is the point and the user agreed. Use `display:` to show a shorter command than the one run only when it is
  equivalent (e.g. hiding a long `--header` flag), never to fake output.
- **Secrets.** Output, typed text and `api()` bodies are masked: values of `opts.secrets` (strings or env var names)
  plus any env var whose name contains TOKEN/SECRET/PASSWORD/API_KEY/DSN/AUTH/… (≥ 6 chars) become `••••••••`.
  The **browser pane and webrec pages are not masked** — don't open pages that show tokens, API keys or personal data.
  Check the contact sheet for leaks before sharing.
- **Guard the story.** Use `run(..., { expect: /regex/ })` and plain `if (...) throw` checks so a take fails when the
  thing it claims to show didn't happen (the partial `.mp4` is kept for debugging). A missing element in
  `click`/`box` fails after 10 s instead of silently skipping.
- **Cuts are labelled.** `skip()` leaves a "⏩ label" card, and `offCamera()`/`waitFor()` show a card while work happens
  off-screen; the waiting itself is cut. Say in the caption what was skipped.
- **Captions persist** until the next `caption()`. Change or clear them (`caption('')`) when the scene changes.
- `run()` output is plain text (colors and ANSI stripped; `FORCE_COLOR=0`, `NO_COLOR=1`) and has no keyboard. A
  program that waits for input, or draws a full-screen UI, hangs or garbles there. Use `s.tty()` for it.
- In `tty()`, always `waitFor()` something the program prints before typing or pressing keys, and end with `wait()`
  (exit) or `close()`. Secrets are masked in the terminal stream as it is drawn, but this is best effort: a UI that
  draws a secret one piece at a time with cursor moves can slip through. Its `screen` snapshots in the transcript
  show exactly what was rendered, so grep them for secrets.
- Each `run()` is a fresh `bash -c`: `cd` and `export` don't persist. Use `s.cd(dir)`, `s.env.FOO = 'x'`, or `&&`.
- Long-running servers: start them from the take script with `child_process.spawn` (see `examples/split-demo.mjs`)
  or before recording; kill them in a `finally`.
