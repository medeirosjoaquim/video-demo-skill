# demo-videos API

## `stage.mjs` — `record(name, title, fn, opts)` → mp4 path

`name` becomes `<outDir>/<name>.mp4`. `title` shows in the header. `fn(s)` receives a Stage.

| opt | default | meaning |
|---|---|---|
| `outDir` | cwd | where the mp4 goes (a `.tmp-<name>` dir is used while recording) |
| `cwd` | cwd | where `run()` commands execute; shown in the terminal title bar |
| `envFile` | — | `KEY=VALUE` file loaded into the environment of commands (doesn't override existing vars) |
| `secrets` | `[]` | extra strings or env var **names** to mask (secret-looking names are masked anyway) |
| `proxy` | — | an origin (`http://localhost:3000`, `https://app.example.com`). URLs on it load in the browser pane through a local same-origin proxy: cookies/localStorage work, `X-Frame-Options`/CSP `frame-ancestors` are stripped so the iframe isn't blocked. The address bar still shows the real URL. Without it, the iframe loads URLs directly (many sites refuse to be framed — use webrec for those). |
| `width`,`height` | 1440, 900 | video size |
| `tag` | `''` | badge text left of the title (empty hides it) |
| `accent` | `#6e40c9` | accent color (badge, caption border, api blocks) |
| `termTitle` | `bash — <cwd>` | terminal title bar text |
| `fontSize` | 15 | terminal font px |
| `captions`, `clock` | true | show the caption bar / UTC clock |
| `waitDir` | `<outDir>/.wait` | where `waitFor()` request/answer files go |
| `fps`, `crf` | 25, 23 | output encoding |
| `transcript` | false | also write `<name>.transcript.txt`: a timestamped, masked text log of everything shown (also enabled by `DEMO_TRANSCRIPT=1`) |

### Stage methods

Narration
- `caption(text, holdMs?)` — set the caption bar; waits `holdMs` (default ~55 ms/char, min 2.5 s). Persists until changed.
- `card(heading, lines[], holdMs=4500)` — full-screen title card; lines accept HTML (`<span class="k">`, `<code>`).
- `pause(ms)` — wait `ms` with the screen unchanged (e.g. to let a result be read before the next step). Returns a promise; `await` it.

Terminal
- `run(cmd, {display, cwd, env, timeout=120000, after=1200, speed=28, quiet, expect})` → output string.
  Types `display ?? cmd` (multi-line ok), runs `bash -c cmd`, streams stdout (white) and stderr (red). `expect` = regex
  that must match the output or the take throws. `s.lastExit` holds the exit code.
- `comment(text)` — grey `# ...` lines, typed. `print(text, cls='o'|'err'|'ok'|'c')` — instant output line.
- `type(text, cls, speedMs)` — low-level typed line.
- `highlight(regex, holdMs?)` → number of matches — yellow highlight on every match currently in the terminal. 0 usually means a script bug.
- `boxTerm(regex, label, holdMs=2500)` — red box around the last terminal line matching. Throws if nothing matches.
- `zoom(regex, scale=1.7, holdMs=3500)` — smoothly zooms the terminal into the last line matching, holds, zooms back
  out (about 1.5 s of motion plus `holdMs`). The zoom stays inside the pane. Targets in the left half zoom from the
  left edge, so the start of the line stays on screen. Works on the scripted terminal and on a shown `tty()` session.
- `cue({pattern, kind='highlight'|'box'|'zoom', caption?, label?, hold?, scale?})` — one call per visual cue: sets
  the caption (if given), then highlights, boxes (`label`) or zooms. A zoom cue highlights the match first (scripted
  terminal only). Throws if the pattern matches nothing, so a broken cue fails the take.
- **Matching rules for highlight, boxTerm, zoom and cue:** a pattern matches within one printed line; `$` matches the
  end of that line (patterns get the `m` flag). Text that wrapped onto two screen lines won't match: point at a
  shorter piece. Output taller than the pane pushes the top lines off; a pattern that only matches a line that
  scrolled off fails with an error saying so. Print fewer lines, or `clearTerm()` first.
- `api(label, body, holdMs=5000, heading='API')` — a framed block for data fetched off camera (masked).
- `clearTerm()`, `cd(dir)`, `s.env.KEY = value` (persist across `run()` calls).

Browser pane
- `layout('term'|'split'|'browser')` — `open()` switches to split automatically.
- `open(url, waitMs=2500)`.
- `s.frame` — Playwright FrameLocator of the pane: `s.frame.getByRole('button', {name: /Save/})`, `s.frame.locator('#out')`.
- `frameHandle()` — the Frame (for `evaluate`, `waitForSelector`).
- `click(locator, label?)` — move the red cursor dot, optional red box + label (stays until `unbox()`), real click.
- `fill(locator, text, speedMs=45)` — click then type visibly.
- `box(locator, label, holdMs=2500)` — red box; `holdMs=0` keeps it until `unbox()`. Works on page or pane elements.
- `unbox()`, `hideCursor()`.

Real terminal (PTY + xterm.js)
- `tty(cmd, {display, cwd, env, speed=28, fontSize})` → `Tty`. Types `$ <display ?? cmd>` at a fake prompt
  (`display: false` skips it), then runs `bash -c cmd` in a pseudo-terminal sized to the pane. The pane shows a real
  xterm.js terminal: colors, cursor movement, alternate screen, mouse-free TUIs. Only one session at a time.
  `run`/`type`/`comment`/`print`/`api` switch the pane back to the scripted terminal (`ttyOff()` does it explicitly).
- `t.waitFor(text|regex, {timeout=30000})` → match. Polls the visible screen, ignoring the typed `$ command` line.
  Throws with a screen dump on timeout, or if the program exits first.
- `t.type(text, {speed=60})` sends keystrokes one character at a time. The program echoes them like a real terminal.
- `t.press(key, times=1, {delay=150})`: `Enter`, `Tab`, `Escape`, `Backspace`, `Delete`, `Up`/`Down`/`Left`/`Right`,
  `Home`/`End`, `PageUp`/`PageDown`, `Space`, `Ctrl+<letter>`, `Alt+<char>`, or a single character. Arrows follow the
  terminal's cursor-key mode, so they work in full-screen apps too.
- `t.screen()` → visible text exactly as rendered. `t.snapshot(label)` logs it to the transcript.
- `t.highlight(regex, holdMs=2500)` → match count (yellow overlay; `hold=0` keeps it until `s.unbox()`).
  `t.box(regex, label, holdMs=2500)` draws a red box around the last match and throws if nothing matches.
- `t.zoom(regex, scale=1.7, holdMs=3500)` and `t.cue({...})`: same as the stage's `zoom` and `cue`, on this session.
- `t.wait({timeout=120000, expectCode})` → exit code (130 = Ctrl+C). Logs the final screen.
  `t.close()` stops a running program (SIGHUP, then SIGKILL). Any session still running when the take ends is closed.
- `t.running`, `t.code`, `t.cols`, `t.rows`.
- Masking: the output stream is masked as it is drawn. It holds back up to (longest secret − 1) characters at chunk
  edges, which it flushes after 60 ms of quiet. A program that paints a secret in pieces with cursor moves can still
  show it, so check the transcript's `screen` snapshots, which are deliberately not re-masked.
- Needs `python3` (`scripts/ptyhost.py`), on Linux or macOS. `TERM=xterm-256color`; override with `env: { TERM_OVERRIDE: '…' }`.

Time
- `skip(ms, label)` — really waits `ms` (e.g. for a 5-minute alert), shows "⏩ label", cuts the wait.
- `offCamera(async () => {...}, cardTitle)` — run any async work behind a card; the time is cut. Returns fn's result.
- `waitFor(request, cardTitle)` — pause until someone writes `<waitDir>/<name>-<n>.json`
  (`{"label": "...", "body": "..."}`; the request text is in the matching `.req` file and printed to stdout).
  Use when the data comes from a tool the script can't call (an MCP connector, a human). Then `s.api(r.label, r.body)`.
  Run the take in the background and watch stdout for `WAITING`.

## `webrec.mjs` — `record(name, title, fn, opts)` → mp4 path

Films the real page full-screen. Overlay: caption bar (bottom), title + UTC clock (+ `clicks: N`) at bottom right.

| opt | default | meaning |
|---|---|---|
| `profile` | — (throwaway) | persistent Chrome profile: a name (→ `~/.cache/demo-videos/profiles/<name>`) or a path. Make it signed in with `login.mjs`. |
| `secrets` | `[]` | masked in captions, cards, box labels and the title (the page itself is NOT masked) |
| `transcript` | false | as stage |
| `initScript` | — | function/string run in every page before its scripts (e.g. set a feature flag, stub a config) |
| `outDir`, `width`, `height`, `accent`, `captions`, `waitDir`, `fps`, `crf` | | as stage |

Methods: `goto(url, waitMs=3000)` (waits for network idle up to 20 s), `caption`, `card`, `box`, `unbox`,
`click(locator, label?, {sameTab})` (`sameTab` strips `target=_blank` so the journey stays in one recording — say so
in the caption), `fill`, `scroll(dy, ms)`, `countClicks(true|false)`, `hideCursor`, `skip`, `offCamera`, `waitFor`,
`pause`. `ui.page` is the Playwright Page for anything else.

### Signing in once

```bash
node ~/.agents/skills/demo-videos/scripts/login.mjs myapp https://app.example.com/login '/dashboard'
```

Opens a **visible** Chrome; the user signs in; it closes when the URL matches the regex (or when the window is closed if
no regex). Then `record(..., { profile: 'myapp' })`. The profile holds live session cookies: keep it out of git and
never publish it.

## Tooling

- `scripts/contact-sheet.sh video.mp4 [out.png] [cols=4] [rows=4]` — timestamped frame grid for review.
- `scripts/setup.sh` — install + checks.
- Frame at a time: `ffmpeg -ss 12.5 -i take.mp4 -frames:v 1 frame.png`.
- Join takes: `printf "file '%s'\n" 01.mp4 02.mp4 > l.txt && ffmpeg -f concat -safe 0 -i l.txt -c copy all.mp4`
  (same size/fps, which these recorders guarantee).
- Make a GIF: `ffmpeg -i take.mp4 -vf "fps=10,scale=960:-1:flags=lanczos" take.gif`.
- Narration/music: this recorder makes silent video; add audio with the `video-production` skill or
  `ffmpeg -i take.mp4 -i voice.mp3 -c:v copy -shortest out.mp4`.

## How it works (for debugging)

- stage: a local HTTP server on 127.0.0.1 serves the stage page at `/__stage` and proxies `opts.proxy` for every other
  path. The page is plain HTML/CSS; methods mutate it via `page.evaluate`. The terminal div drops old lines when full.
- webrec: `context.addInitScript` injects the overlay into every top-level document; state is re-synced on each
  `domcontentloaded`.
- Each `skip/offCamera/waitFor` records `[start, end]` seconds; at the end ffmpeg keeps the complement
  (`trim` + `concat`) and encodes H.264 yuv420p with `+faststart`. If the take throws, the partial video is still written.

## Native apps

Not supported by these recorders. For a real X11 desktop window the generic fallback is
`ffmpeg -f x11grab -video_size 1440x900 -framerate 25 -i :0.0+X,Y out.mp4` (untested here; it records the live screen,
so whatever else is on it, including notifications, gets recorded too).
