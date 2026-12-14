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

Chrome is found at `$CHROME_PATH`, `/usr/bin/google-chrome`, Chromium, or Playwright's `~/.cache/ms-playwright`.
Run `npx playwright install chromium` if there is none.

## 1. Pick the recorder

| What to show | Use | Looks like |
|---|---|---|
| CLI commands, scripts, logs, API calls | `scripts/stage.mjs`, layout `term` | header + terminal + caption bar |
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

Full method list (`run`, `type`, `comment`, `print`, `highlight`, `boxTerm`, `api`, `open`, `click`, `fill`, `box`,
`skip`, `offCamera`, `waitFor`, …) and all options: **`references/api.md`**. Working examples: `examples/`.

## 3. Look at every take before calling it done

```bash
~/.agents/skills/demo-videos/scripts/contact-sheet.sh videos/01-install-and-run.mp4   # → .sheet.png, 4x4 timestamped frames
```

For a text check, record with `{ transcript: true }` (or `DEMO_TRANSCRIPT=1`): `<name>.transcript.txt` lists
everything that went on screen, already masked. Grep it for secrets and for the output the take claims to show.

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
- Terminal output is plain text (colors and ANSI stripped; `FORCE_COLOR=0`, `NO_COLOR=1`). Interactive/TUI programs
  (vim, htop, prompts waiting for input) don't work in `run()`; pipe input in or show the result instead.
- Each `run()` is a fresh `bash -c`: `cd` and `export` don't persist. Use `s.cd(dir)`, `s.env.FOO = 'x'`, or `&&`.
- Long-running servers: start them from the take script with `child_process.spawn` (see `examples/split-demo.mjs`)
  or before recording; kill them in a `finally`.
