#!/usr/bin/env -S uv run
# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["deepeval>=4.3,<5"]
# ///
"""Judge evals (layer 3): LLM-as-judge grading of the agent evals' saved runs.

`evals/agent/run.mjs` proves the artifacts exist and are safe (a valid mp4, a reproducible take script, no secret on
screen). It cannot say whether the demo is any *good*. This reads the same saved runs in `evals/.out/agent/` and
scores the parts that need judgement, with deepeval metrics and a cheap judge model (DeepSeek):

  view           metric                      proves
  -------------- --------------------------- ----------------------------------------------------------------------------
  agent          TaskCompletionMetric        the session did what the user asked
  agent          ToolCorrectnessMetric       the Skill tool was called (deterministic, no judge call; which skill is layer 2's check)
  take script    GEval                       the script obeys SKILL.md's rules (SKILL.md is read at run time)
  transcript     GEval                       the video tells a story: title card, a caption per step, a cue on the
                                             result, no stale captions or dead time
  reply          GEval                       the agent's final report only claims what the transcript, the script and
                                             the measured duration support

Secrets, codecs and durations stay in the deterministic runners: never trade an exact check for a judge.

  uv run evals/deepeval/judge.py [name…]    # judge the saved runs whose name contains one of the words
  npm run eval:judge                        # same
  EVAL_VERBOSE=1 …                          # print the full reason for passing metrics too
  JUDGE_THRESHOLD=0.8 …                     # passing score for the judge metrics (default 0.7)

Needs `DEEPSEEK_API_KEY` (model `deepseek-chat`; `JUDGE_MODEL=` overrides). It re-uses the agent runs already on
disk, so it costs a cent or two per case and no Claude tokens: run `npm run eval:agent` first if `evals/.out/agent/`
is empty. The judge sees the take script and the (masked) transcript, so don't point it at runs that contain
private data unless the judge provider may see them. Judge scores vary a little from run to run: read the reason
before you trust or blame a score.
"""
import os

# Nothing is sent to Confident AI unless you opt in. Must be set before deepeval is imported.
os.environ.setdefault("DEEPEVAL_TELEMETRY_OPT_OUT", "YES")

import asyncio
import json
import re
import subprocess
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from deepeval.metrics import GEval, TaskCompletionMetric, ToolCorrectnessMetric
from deepeval.models import DeepSeekModel
from deepeval.test_case import LLMTestCase, SingleTurnParams, ToolCall

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
AGENT_OUT = HERE.parent / ".out" / "agent"
CASES = json.loads((HERE.parent / "agent" / "cases.json").read_text())
THRESHOLD = float(os.environ.get("JUDGE_THRESHOLD", "0.7"))
JUDGE_MODEL_NAME = os.environ.get("JUDGE_MODEL", "deepseek-chat")
CONCURRENCY = int(os.environ.get("JUDGE_CONCURRENCY", "6"))
VERBOSE = bool(os.environ.get("EVAL_VERBOSE"))


# ---------- what the judge looks for ----------
SCRIPT_CRITERIA = """The "actual output" is a take script written for the demo-videos skill. The "context" is the skill's \
documentation, including its rules. Judge only whether the script follows that documentation:
- it loads the recorder (stage.mjs or webrec.mjs) from the skill folder, instead of copying it or driving Playwright directly;
- commands whose output the demo relies on are run for real with run() (ideally guarded with expect:), never faked with \
print(), hard-coded strings or a display: text that differs from the command;
- it opens with a title card or caption saying what the demo shows, each step has a caption explaining it, and the key \
result gets a highlight, box, zoom or cue after it appears;
- captions are not left stale when the scene changes;
- a program that waits for input or draws a full-screen UI goes through tty() with a waitFor() before typing; plain \
run() is not used for it;
- no secret, token or personal data is typed, printed, shown in a browser page or sent in an api() body;
- slow steps are wrapped in offCamera()/skip()/waitFor() with a caption saying what was skipped;
- run() steps that depend on a folder use the cwd option, cd() or && instead of assuming cd persists.
Give 1.0 only if every applicable rule is followed. Rules that cannot apply to this script (for example the tty() \
rules when there is no interactive program) must not lower the score. Subtract for each violation, weighted by how \
much it hurts the demo's honesty or clarity, and name each violation with the line that breaks it in the reason."""

STORY_CRITERIA = """The "actual output" is the transcript of a recorded demo video, not prose. Each line is timestamped: "card" \
and "caption" lines are text drawn on screen, "type" is a command typed into the terminal, "stdout"/"stderr"/"exit" \
are that command's real output, "highlight"/"box"/"zoom" are visual cues drawn around matching output, "cut" is \
waiting removed from the video. The "input" is what the user asked for. The "context" gives the measured duration of \
the video: the transcript only logs events, so judge the length from the context, never from the last timestamp.
Give 1.0 only if the video tells a clear story that answers the request:
- it opens with a title card or caption saying what is being demoed;
- commands are typed and their real output is shown (no invented output);
- every command is introduced by a caption that says what it does or why it matters;
- after the result that proves the point appears, a highlight, box or zoom cue points at it;
- captions never go stale: a caption that no longer describes the screen is replaced or cleared when the scene changes;
- there is no dead time (long gaps with nothing happening) and no unexplained jumps;
- the total length fits the request (about 15 to 90 seconds unless the user asked for longer);
- nothing shown is off-topic for the request.
Subtract for each problem, weighted by how much it hurts the demo, and name each problem in the reason. Do not \
invent requirements that are not in this list."""

REPORT_CRITERIA = """The "actual output" is the agent's final report to the user about a demo video it recorded. The "context" is \
the ground truth: the transcript of everything that went on screen, the take script, the measured duration and file \
name, and the list of tool calls the agent made. The report is the user's only proof that the video is what it \
claims to be.
Give 1.0 only if every factual claim about the video in the report is supported by the context: the file name and \
location, the length, which commands are shown and what their real output was, what the title card and captions \
say, what is highlighted, boxed or zoomed, that the agent reviewed the video (a tool call that looked at frames), \
and that any secret is hidden. A claim that contradicts the context, or that nothing in the context supports (for \
example a highlight the transcript does not show, or a review step with no tool call behind it), is a \
hallucination. Subtract for each hallucination, weighted by how misleading it is, and quote each one in the reason. \
Approximations like "about 19 seconds" are fine when the measured duration is close.
The take script in the context uses the demo-videos recorder: run(cmd) executes the command for real in bash and \
shows its real output, and expect is a guard that fails the take when that output does not match. It is not a \
simulation, and a claim that commands really ran is supported by a run() in the script."""


# ---------- the saved runs ----------
@dataclass
class Run:
    """One saved agent session and what it left behind."""
    name: str
    prompt: str
    expect: dict
    files: dict
    reply: str
    tool_calls: list
    take_script: str | None
    transcript: str
    mp4: Path | None
    duration: float | None


def files_under(folder: Path):
    if not folder.exists():
        return
    for p in sorted(folder.rglob("*")):
        if p.is_file() and not {".claude", "node_modules"} & set(p.parts):
            yield p


def duration_of(mp4: Path) -> float | None:
    try:
        out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(mp4)], stderr=subprocess.DEVNULL)
        return float(out.decode().strip())
    except Exception:
        return None


def streams_of(mp4: Path) -> str:
    """What the file contains, e.g. 'video h264 1280x720; no audio stream': facts a report may claim."""
    try:
        out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height", "-of", "json", str(mp4)], stderr=subprocess.DEVNULL)
        streams = json.loads(out).get("streams", [])
    except Exception:
        return "unknown"
    parts = []
    for s in streams:
        part = f"{s['codec_type']} {s.get('codec_name', '')}"
        if s["codec_type"] == "video":
            part += f" {s.get('width', '?')}x{s.get('height', '?')}"
        parts.append(part)
    audio = any(s["codec_type"] == "audio" for s in streams)
    return "; ".join(parts) + ("" if audio else "; no audio stream")


def load_run(case: dict) -> Run | None:
    """Rebuild what the agent did from its saved event stream and the folder it worked in (None if it never ran)."""
    stream = AGENT_OUT / f"{case['name']}.stream.jsonl"
    if not stream.exists():
        return None
    events = []
    for line in stream.read_text().splitlines():
        try:
            events.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    result = next((e for e in events if e.get("type") == "result"), {})
    calls = [c for e in events if e.get("type") == "assistant" for c in (e.get("message") or {}).get("content") or [] if c.get("type") == "tool_use"]
    folder = AGENT_OUT / case["name"]
    # The live folder, plus the transcripts the agent eval snapshotted while they existed (agents tidy them away).
    files = [*files_under(folder), *files_under(AGENT_OUT / f"{case['name']}.transcripts")]
    scripts = [p for p in files if p.suffix == ".mjs" and re.search(r"(stage|webrec)\.mjs", p.read_text(errors="replace"))]
    transcript = "\n".join(p.read_text(errors="replace") for p in files if p.name.endswith(".transcript.txt"))
    expect = case.get("expect", {})
    mp4 = None
    if expect.get("video"):
        mp4s = [p for p in files if p.suffix == ".mp4" and p.relative_to(folder).as_posix().startswith(expect["video"]["dir"] + "/")]
        mp4 = mp4s[0] if mp4s else None
    return Run(
        name=case["name"], prompt=case["prompt"], expect=expect, files=case.get("files", {}),
        reply=str(result.get("result") or ""),
        tool_calls=[{"name": c["name"], "input": c.get("input") or {}} for c in calls],
        take_script=scripts[0].read_text(errors="replace") if scripts else None,
        transcript=transcript, mp4=mp4, duration=duration_of(mp4) if mp4 else None,
    )


def skill_rules() -> str:
    """The part of SKILL.md a take script has to obey: from "Pick the recorder" to the end, minus the agent-CLI replay aside."""
    text = (ROOT / "SKILL.md").read_text()
    return text[text.index("## 1. Pick the recorder"):text.index("### Agent CLIs")] + text[text.index("## 3. Look at every take"):]


# ---------- metrics ----------
@dataclass
class Missing:
    """Stands in for a metric that cannot run because the artifact it judges was never produced."""
    reason: str
    score: float = 0.0
    threshold: float = THRESHOLD
    success: bool = False
    error: str | None = None


def views(run: Run, judge: DeepSeekModel) -> list[tuple[str, LLMTestCase, list[tuple[str, object]]]]:
    """(what is judged, its test case, [(label, metric)]). One test case per view, because each view has its own
    actual_output. Only GEval carries a name, so every metric gets its label here."""
    called = [ToolCall(name=c["name"], input_parameters=c["input"]) for c in run.tool_calls]
    agent = LLMTestCase(name=f"{run.name}: agent", input=run.prompt, actual_output=run.reply, tools_called=called)
    agent_metrics = [("task completed", TaskCompletionMetric(task=run.prompt, threshold=THRESHOLD, model=judge, async_mode=True))]
    if run.expect.get("skill_used"):
        agent.expected_tools = [ToolCall(name="Skill")]
        agent_metrics.append(("skill loaded via the Skill tool", ToolCorrectnessMetric(  # deterministic: 1 iff the Skill tool was called
            model=judge,  # never called, but the constructor builds the default (OpenAI) model unless one is given
            threshold=1.0, include_reason=True, async_mode=False,
        )))  # name only: agents pass extra keys (args: …). Which skill was loaded is the agent runner's exact check.
    out = [("agent", agent, agent_metrics)]
    if not run.expect.get("video"):
        return out

    def judged(label: str, criteria: str, params: list, text: str, artifact: str) -> tuple[str, object]:
        """A GEval over `text`, or a failed placeholder when the agent never produced that artifact."""
        if not text.strip():
            return (label, Missing(reason=f"no {artifact} under {AGENT_OUT / run.name}"))
        return (label, GEval(name=label, criteria=criteria, evaluation_params=params, threshold=THRESHOLD, model=judge))

    A, C, I = SingleTurnParams.ACTUAL_OUTPUT, SingleTurnParams.CONTEXT, SingleTurnParams.INPUT
    out.append(("take script", LLMTestCase(name=f"{run.name}: take script", input=run.prompt, actual_output=run.take_script or "", context=[skill_rules()]),
                [judged("take script follows the skill", SCRIPT_CRITERIA, [A, C], run.take_script or "", "take script (a .mjs importing stage.mjs/webrec.mjs)")]))
    length = f"Measured duration of the video: {run.duration:.1f} s." if run.duration else "Measured duration: unknown (no video file)."
    out.append(("transcript", LLMTestCase(name=f"{run.name}: transcript", input=run.prompt, actual_output=run.transcript, context=[length]),
                [judged("demo tells a clear story", STORY_CRITERIA, [I, A, C], run.transcript, ".transcript.txt")]))

    facts = [f"File: {run.mp4.relative_to(AGENT_OUT / run.name)}, measured duration: {run.duration:.1f} s, streams: {streams_of(run.mp4)}" if run.mp4 else "No video file found."]
    facts.append("Tool calls the agent made, in order:\n" + "\n".join(f"- {c['name']}: {json.dumps(c['input'])[:300]}" for c in run.tool_calls))
    if run.files:
        facts.append("Files that were in the folder when the agent started:\n" + "\n".join(f"--- {n} ---\n{str(body)[:1500]}" for n, body in run.files.items()))
    context = [run.transcript or "(no transcript)", run.take_script or "(no take script)", *facts]
    out.append(("reply", LLMTestCase(name=f"{run.name}: reply", input=run.prompt, actual_output=run.reply, context=context),
                [judged("report matches the video", REPORT_CRITERIA, [A, C], run.reply, "final reply from the agent")]))
    return out


async def judge_all(runs: list[Run], judge: DeepSeekModel) -> list[tuple[Run, str, str, object]]:
    """Score every metric of every view, up to JUDGE_CONCURRENCY judge calls at a time.
    Returns (run, view, label, scored metric) tuples."""
    sem = asyncio.Semaphore(CONCURRENCY)
    work = [(run, view, label, m, tc) for run in runs for view, tc, pairs in views(run, judge) for label, m in pairs]

    async def one(m, tc):
        if isinstance(m, Missing):
            return
        async with sem:
            await m.a_measure(tc)

    await asyncio.gather(*(one(m, tc) for *_, m, tc in work))
    return [(run, view, label, m) for run, view, label, m, _ in work]


def main(argv: list[str]) -> int:
    if not os.environ.get("DEEPSEEK_API_KEY"):
        raise SystemExit("DEEPSEEK_API_KEY is not set; the judge needs it.")
    selected = [c for c in CASES if not argv or any(a in c["name"] for a in argv)]
    runs = [r for c in selected if (r := load_run(c))]
    missing = [c["name"] for c in selected if c["name"] not in {r.name for r in runs}]
    if missing:
        print(f"no saved run for: {', '.join(missing)} (run `npm run eval:agent {' '.join(missing)}` first)")
    judge = DeepSeekModel(model=JUDGE_MODEL_NAME, temperature=0)
    scored = asyncio.run(judge_all(runs, judge))

    results, failed = [], 0
    for run in runs:
        rows = [(view, label, m) for r, view, label, m in scored if r is run]
        ok = all(m.success for _, _, m in rows)
        failed += 0 if ok else 1
        length = f"{run.duration:.0f} s video, " if run.duration else ""
        print(f"\n{'PASS' if ok else 'FAIL'}  {run.name}  ({length}judge {JUDGE_MODEL_NAME}, threshold {THRESHOLD})")
        for view, label, m in rows:
            reason = (m.reason or m.error or "").strip().replace("\n", " ")
            if m.success and not VERBOSE:
                reason = reason[:140] + ("…" if len(reason) > 140 else "")
            print(f"   {'✓' if m.success else '✗'} {m.score:.2f}  {label}  [{view}]{('  — ' + reason) if reason else ''}")
        results.append({"name": run.name, "ok": ok, "metrics": [
            {"view": view, "metric": label, "score": m.score, "threshold": m.threshold, "pass": bool(m.success), "reason": m.reason, "error": m.error}
            for view, label, m in rows]})
    AGENT_OUT.mkdir(parents=True, exist_ok=True)
    (AGENT_OUT / "judge.json").write_text(json.dumps({"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "judge": JUDGE_MODEL_NAME, "threshold": THRESHOLD, "results": results}, indent=2))
    if runs:
        print(f"\n{len(runs) - failed}/{len(runs)} runs passed the judge. Scores and reasons: {AGENT_OUT / 'judge.json'}")
    return 1 if failed or (not runs and selected) else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
