// Snapshot the take transcripts an agent writes, as soon as they appear.
// The evals learn what went on screen only from `<name>.transcript.txt`, and a session may tidy that file away before
// it finishes (seen in a real run: `rm -f videos/wordcount-demo.transcript.txt` as the last command). So the runner
// copies every transcript under the case folder into `evals/.out/agent/<case>.transcripts/` while the session runs.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

/** Every file under `d`, skipping the skill install and its dependencies. Tolerates files vanishing mid-walk. */
export function walk(d, acc = []) {
  let entries; try { entries = readdirSync(d); } catch { return acc; }
  for (const e of entries) {
    if (e === '.claude' || e === 'node_modules' || e.startsWith('.tmp-')) continue;
    const p = join(d, e);
    let s; try { s = statSync(p); } catch { continue; }
    s.isDirectory() ? walk(p, acc) : acc.push(p);
  }
  return acc;
}

/** Copy every *.transcript.txt under `cwd` whose content changed since the last call into `snapDir` (same relative path). */
export function snapshotTranscripts(cwd, snapDir, seen = new Map()) {
  for (const f of walk(cwd)) {
    if (!f.endsWith('.transcript.txt')) continue;
    let body; try { body = readFileSync(f, 'utf8'); } catch { continue; }
    if (seen.get(f) === body) continue;
    seen.set(f, body);
    const to = join(snapDir, relative(cwd, f));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, body);
  }
}
