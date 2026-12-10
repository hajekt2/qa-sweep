# qa-sweep evals

Evals for the qa-sweep skill in the format of the `skill-creator` skill (`evals.json`, `grading.json`, `benchmark.json`, eval viewer). Every case runs against **Jotter**, a tiny notes app with planted issues, so results are comparable between skill versions and models.

| Path                 | What it is                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------- |
| `evals.json`         | 5 cases. Each expectation starts with a `[check-id]` that `grade/grade.mjs` checks by script                    |
| `trigger-evals.json` | 18 should-trigger and should-not-trigger queries for the description                                            |
| `answer-key.json`    | The planted issues and the regexes graders use to match packets to them                                         |
| `fixture-app/`       | Jotter: `server.mjs`, `public/`, `seed.json`, `scripts/start.sh` and `reset.sh`; README holds its project facts |
| `cases/`             | Case inputs: known issues, prefilled `run.md`, triage packets, the reviewer's flawed patch and PR body          |
| `harness.mjs`        | Sets up one isolated workspace per run, runs the agent, grades, copies outputs for the viewer                   |
| `grade/grade.mjs`    | Scripted checks; writes `grading.json`                                                                          |
| `grade/hidden/`      | Variant tests the fixer never sees, run against its head                                                        |
| `grade/oracle.mjs`   | Positive control: writes the ideal output of each case without a model                                          |
| `grade/trigger.mjs`  | Trigger eval with `pi`; same JSON shape as skill-creator's `run_eval.py`                                        |

## Cases

| Case                     | Task                                         | Main checks                                                                                                                                              |
| ------------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tester-focused-round`   | one tester, one charter, on a running stack  | 4 hard bugs filed as valid packets; no idea or env item filed; KI-3 seen again; KI-2 recheck `not deployed`; evidence, trace, axe JSON, coverage, report |
| `triage-round`           | 7 packets from 2 testers                     | duplicates and the same root cause merge into one issue; env and idea items sorted out; seen counter; coverage merged                                    |
| `fixer-save-400`         | fix the planted save bug in a git copy       | test fails on base and passes on head (run by the grader); hidden variant tests; small diff; fix report; PR body written to a file; nothing pushed       |
| `reviewer-flawed-patch`  | review a patch whose test passes on base too | `VERDICT BLOCKING <head>`; concrete findings with `file:line`; tests run on base; branch left clean                                                      |
| `single-session-focused` | one agent runs the whole sweep alone         | project facts from the README; charter; packets; known issues; summary; no git writes                                                                    |

The planted issues: a save that answers 400 while the UI says Saved; an image without alt and an icon button without a name; a raw i18n key in Norwegian; English footer text in Norwegian (idea); demo-mode export refusal documented in the README (env); a bug already in known issues (seen again); a fix merged to `main` but not in the running build (recheck: not deployed); a disabled "Pin (coming soon)" button (idea).

## Run

Needs Node 24+, git, `bwrap` (bubblewrap), `pi`, `playwright-cli`, and axe-core 4.14.1 at `~/.cache/qa-sweep-evals/axe-core-4.14.1/package/axe.min.js` (or set `AXE_JS`):

```bash
C=~/.cache/qa-sweep-evals; mkdir -p $C/axe-core-4.14.1
npm pack axe-core@4.14.1 --pack-destination $C && tar -xzf $C/axe-core-4.14.1.tgz -C $C/axe-core-4.14.1
```

Run the commands below from this folder. Run all cases with and without the skill for one model; results stay outside the repository:

```bash
W=~/.cache/qa-sweep-evals/iteration-1
node harness.mjs run --iteration $W --model <provider>/<model> \
  --concurrency 3 --timeout 1500            # options: --cases a,b  --configs with_skill  --run 2
```

Each run runs in a `bwrap` sandbox: agents search the disk for skills and earlier runs, so the sandbox hides the results tree, this repository, other skills (`~/.agents`, `~/.claude`, `~/.codex`), agent sessions and network mounts (`/mnt`, `/media`) behind empty mounts, gives the run its own `/tmp` and process namespace, and binds back only the workspace, the skill copy and axe. Set `QA_EVAL_HIDE` (colon-separated paths) to replace the hidden home-folder list, for example to add other checkouts of this repository; `--no-sandbox` turns it off. `grading.json` counts tool calls that still reach outside the task under `execution_metrics.peeks`.

Each run lands in `$W/<model>/eval-<case>/<config>/run-<n>/`: `ws/` (the agent's workspace: app repo, stack, run folder), `prompt.md`, `transcript.jsonl`, `timing.json` (wall time, tokens), `grading.json`, `outputs/` (flat copy for the viewer). The skill lives in `../skills/qa-sweep/`, apart from the evals, so the agent never sees the answer key. Re-grade after a grader change with `harness.mjs grade` and the same options.

**Another runner.** The default runner is `pi -p --no-session --no-context-files --no-skills --no-extensions --no-mcp --tools read,bash,edit,write --model <m> --mode json [--skill <copy>]`. Add `--provider <name>` when the model id exists under several providers. A run that ends on a provider error (429, 5xx, overload) is retried once after 60 s; `timing.json` keeps the first error. For any other CLI pass `--runner-cmd` with `{model}`, `{skill_dir}` (empty without the skill) and `{prompt_file}`; it runs in the workspace. Token counts come only from pi's JSON output.

**Aggregate and view** with skill-creator, once per model folder:

```bash
cd <skill-creator folder>   # https://github.com/anthropics/skills/tree/main/skills/skill-creator
python -m scripts.aggregate_benchmark $W/<model> --skill-name qa-sweep
python eval-viewer/generate_review.py $W/<model> --skill-name qa-sweep --benchmark $W/<model>/benchmark.json --static $W/<model>/review.html
```

**Trigger evals:** `node grade/trigger.mjs --model <m> --out $W/trigger-<model>.json`. Each query runs in the sandbox from an empty folder with all tools; pass `--distractors <folder of skill folders>` to list other skills beside it (without it, qa-sweep is the only skill and the test only checks that unrelated queries leave it alone). A query counts as a trigger when the agent reads `qa-sweep/SKILL.md` within its first five tool calls.

## Compare two skill versions

Copy the old version out of git first (`git archive <sha> skills/qa-sweep | tar -x -C /tmp/old --strip-components=1`), then run both versions and the baseline in one batch, so they share the same load. A config `name=<folder>` loads that skill folder; `without_skill` loads none:

```bash
node harness.mjs run --iteration $W --model <m> --configs new_skill=../skills/qa-sweep,old_skill=/tmp/old/qa-sweep,without_skill
```

`aggregate_benchmark.py` sorts config names and computes the delta between the first two, so here it reads `new_skill - old_skill`; the baseline appears in the summary. Run each config at least twice (`--run 2`) before trusting a difference: local models vary a lot between runs.

## Grader self-test

After changing graders or the fixture, both controls must hold: the oracle scores 100% and a do-nothing run scores 0%.

```bash
node harness.mjs run --iteration /tmp/qa-oracle --model oracle --configs without_skill --no-sandbox --runner-cmd "node $PWD/grade/oracle.mjs"
node harness.mjs run --iteration /tmp/qa-noop --model noop --configs without_skill --runner-cmd true
```
