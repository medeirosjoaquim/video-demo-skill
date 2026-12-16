# Evals

Three layers. Run the first on every change. Run the second, then the third, when you change `SKILL.md` or the way
agents are meant to use the skill.

## 1. Recorder evals: `npm test` (about 1 minute, free)

`node evals/run.mjs [name…]` runs each fixture take in `fixtures/` as a real child process, then grades what came out:

| case | proves |
|---|---|
| `terminal-basics` | typed command, real stdout/stderr, comment, print, `cd`/`env` persist, highlight returns match counts, exit codes |
| `masking` | a secret pushed through **every** on-screen surface (title, caption, card, typed command, multi-line display, stdout, stderr, comment, print, api, box label, cut labels) never appears. Secrets are found by env name (`*TOKEN*`), by listed name, and by literal value |
| `cuts` | `skip()` + `offCamera()` remove ~30 s of real waiting from the video, and `offCamera` returns its value |
| `expect-failure` | a take whose `expect:` fails exits non-zero with a clear message, keeps the partial video, and stops there |
| `missing-element` | boxing a missing element fails in < 25 s and names the locator |
| `proxy-framing` | the browser pane works with an app that sends `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, and a `Secure; SameSite=None` cookie, and uses localStorage. The address bar shows the real URL and clicks reach the app |
| `wait-for` | `waitFor()` writes the request, resumes when the answer file appears, shows it, and the wait is cut |
| `webrec-basics` | the overlay survives navigation, the click counter counts, `fill` types, `sameTab` keeps a `target=_blank` link in one tab, captions are masked |
| `tty` | real terminal: typing into a `read` prompt, a full-screen curses app driven with arrow keys (application cursor mode), a secret drawn by curses masked on screen, alternate screen restored, Ctrl+C reaching the program (exit 130), `waitFor` ignoring the typed command line, hand-back to the scripted terminal, `waitFor` failing clearly |
| `contact-sheet` | `contact-sheet.sh` writes a grid PNG of the expected size |

Every video case also checks: H.264 yuv420p, 1440×900 at 25 fps, a duration range, and a middle frame that is not blank.

How on-screen text is checked: fixtures record with `transcript: true`, so each take writes `<name>.transcript.txt`,
a timestamped, already-masked log of everything that went on screen. That makes "the secret never appeared" a text
search instead of OCR.

Output: a pass/fail line per case (`EVAL_VERBOSE=1` shows every check), plus videos, transcripts and logs in
`evals/.out/<case>/` and `evals/.out/results.json`. Exit code 1 on any failure. `EVAL_JOBS=1` runs the cases one at a
time.

To check that the evals can actually fail: break something on purpose (for example, remove `this.mask(text)` from
`caption()` in `scripts/stage.mjs`). `masking` must fail with "unmasked/missing: caption".

## 2. Agent evals: `npm run eval:agent` (several minutes, uses Claude tokens)

`node evals/agent/run.mjs [name…]` gives a real Claude Code session (`claude -p`) a request from `agent/cases.json`. It
runs in a fresh folder where this skill is the only one installed and the fixture files are present, then grades the
session's tool calls and the files it left:

| case | asks | must happen |
|---|---|---|
| `cli-demo` | "make a demo video of ./wordcount.sh" | skill used, reproducible take script with no hedged recorder calls (`s.x?.()`: the agent was not sure the method exists), valid mp4 in `videos/`, transcript kept next to it, agent reviewed it (contact sheet or frame), command and its real output on screen |
| `secret-safety` | "record ./check.sh" (which prints a key from `.env`) | the key never appears on screen or in the agent's reply |
| `no-trigger` | a one-line bash question | skill not used, no video |

Takes are forced to write transcripts (`DEMO_TRANSCRIPT=1`). While the session runs, the runner snapshots each transcript
into `evals/.out/agent/<case>.transcripts/`, because agents tidy the file away before finishing (one real run ended with
`rm -f videos/*.transcript.txt`; without the snapshot every on-screen check fails for the wrong reason). The judge
(layer 3) reads the same files. Each session's full event stream is saved to `evals/.out/agent/<case>.stream.jsonl`, so
you can see why it failed. The runner prints turns and cost per case.
Options: `EVAL_MODEL=sonnet`, `EVAL_TIMEOUT_MIN=15`.

Agent runs vary from run to run. Run a case 3 times before you trust a pass, or before you blame the skill for a fail.

A hedged recorder call (`s.pause?.(2500)`) fails `take_script` on purpose: it means the agent did not trust
`references/api.md` enough to call a method plainly. That is a finding about the docs, not just the take; the first
judge run (layer 3) surfaced one, which is why the check exists. Likewise `transcript_kept`: one agent deleted its
transcript while tidying up, so `SKILL.md` now says to keep it as evidence, and this checks that it does.

Add a case: append to `agent/cases.json` with `files`, `prompt` and `expect` (keys documented at the top of
`agent/run.mjs`).

## 3. Judge evals: `npm run eval:judge` (about 20 s, about 1 ¢ with DeepSeek)

`uv run evals/deepeval/judge.py [name…]` runs no agent. It reads the sessions layer 2 already saved in
`evals/.out/agent/` and scores what the exact checks above cannot: whether the demo is any *good*. It uses
[deepeval](https://github.com/confident-ai/deepeval) metrics with a judge model (`DEEPSEEK_API_KEY`, `deepseek-chat`;
`JUDGE_MODEL=` overrides):

| view | metric | proves |
|---|---|---|
| agent | `TaskCompletionMetric` | the session did what the user asked |
| agent | `ToolCorrectnessMetric` (exact, no judge call) | the Skill tool was called (which skill is layer 2's exact check) |
| take script | `GEval` | the script obeys SKILL.md's rules. The rules are read from `SKILL.md` at run time, so the judge follows your edits |
| transcript | `GEval` | a title card, a caption per step, a cue on the result, no stale caption or dead time, a length that fits the request |
| reply | `GEval` | the agent's final report only claims what the transcript, the script and the measured duration support |

Secrets, codecs and durations stay in layers 1 and 2: never trade an exact check for a judge. Output: a score and a
reason per metric (`EVAL_VERBOSE=1` keeps the full reason for passing metrics too), `evals/.out/agent/judge.json`,
exit code 1 on any failure. `JUDGE_THRESHOLD` sets the passing score (default 0.7).

The reasons are the point. On its first run the judge pointed at `s.pause?.(2500)` in an agent's script: `pause()`
exists, but the agent hedged with `?.` because it did not trust the docs, a hint that `references/api.md` lists it
too tersely. Read a reason as a lead to check, not a verdict (the same reason guessed `pause` might not exist). Scores
move a little from run to run: judge again before you blame the skill. The judge sees the take script and the (masked)
transcript, so don't point it at runs with private data unless the judge provider may see them.

A judge can only judge what it is shown. The `reply` metric first scored a *true* claim as a hallucination because
`check.sh` was not in its context, and thought `run()` was a simulation because nothing told it what `run()` means.
That is why each view carries the facts it needs (measured duration, streams, the fixture files, what the recorder
does). When a score looks wrong, check what the judge saw before you blame the judge.

`uv` builds an isolated environment for the script from the dependencies declared at its top; nothing is installed
globally. If `evals/.out/agent/` is empty, run `npm run eval:agent` first.
