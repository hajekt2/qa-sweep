---
name: qa-sweep
description: Run an exploratory QA sweep of a running web app in the browser, then triage, fix and review what it finds. Use for a broad or focused sweep, for one tester, fixer or reviewer role inside a sweep, or to resume a sweep from its run folder.
---

# QA sweep

A **sweep** tests a running web app the way a customer uses it, files only hard bugs with proof, fixes each root cause in one small PR, and has every PR reviewed in a fresh session that runs the tests. All shared state lives in a **run folder** of plain files outside the repository, so one session or an orchestrator with workers can start, resume or hand over a sweep.

## Roles

The **orchestrator** follows this file. It alone writes `run.md` and `known-issues.md`, and alone starts, restarts or reseeds the QA stack. **Testers**, **fixers** and **reviewers** each get a brief from `templates/` with every `{placeholder}` filled from `run.md`, `known-issues.md` and the [browser commands](references/browser.md); a filled brief is their whole task.

## Run parameters

- `target`: branch the tested build comes from; default branch by default.
- `stack`: the QA stack's checkout and URLs; ask.
- `scope`: `broad` (default), or app areas.
- `testers` per round: `1` (default) is single-session mode.
- `round budget` per charter: 60 min by default.
- `fixes`: `report` (default, no git writes) or `pr` (fixers push branches and open PRs), only when the human asked for fix PRs: that request is their consent.
- `run folder`: `<runs-root>/<project>/<run-id>/`, outside the repository; ask.

## Project facts

A **project fact** is a value only the app under test can supply. Before round 1, find each in the target branch's docs and, where they stop, its code (start scripts, router, config, seed folders, CI workflows), and record it with its **source**. Facts marked _pr_ matter only with `fixes: pr`.

- **Start, stop, reset** commands, and what else they stop or wipe on the host.
- **URLs**, and how to read the commit the stack runs, uncommitted changes included.
- **Sign-in:** modes, test accounts and roles, credentials without pasted secrets, journeys that need real sign-in.
- **Seed data**, and which items are read-only.
- **Allowed origins**, sign-in redirects included.
- **App areas:** routes, core journeys and suspect layers, from this target's router and docs.
- **Expected states** that look like bugs (loading, banners, locks, mocks); supported languages.
- _pr_ **Serving a changed head** against the stack for evidence, and in which sign-in modes it works.
- _pr_ **CI tests** per area, and whether CI runs on a PR without a human step.
- _pr_ **Contribution rules** and the fix label every sweep PR carries.

A fact you cannot find is a **docs gap**: write `gap`, list where you searched in the round summary, and ask the human; recommend adding the answer to the repository's docs. Start, reset and sign-in commands come only from the docs or the human: a wrong one can stop other people's stacks or wipe data.

## Run folder

```text
<runs-root>/<project>/<target>/known-issues.md   one list per target, shared by every run
<run>/
  run.md                       parameters, facts, areas, rounds, events
  ideas.md                     no fixer without a human yes
  coverage.tsv                 all testers' rows
  rounds/<n>/summary.md
  rounds/<n>/<tester>/         brief.md, findings.jsonl, coverage.tsv, report.md
  fixes/<issue-id>/            brief.md, fix-report.md
  reviews/<pr>-<round>.md
  evidence/<tester>/  evidence/<pr>/
  qa-build/<timestamp>.txt     only with a QA build
```

`run.md` also holds the paths of `known-issues.md` and axe, one row per round (build sha, recheck list, QA-build checks), and dated events. Each worker writes only its own folders; a new session resumes from `run.md`, `known-issues.md` and the newest round.

## Known issues

`known-issues.md` is one table: `id | state | severity | match key | title | entry points | PR | proof | seen`. States:

- `open`: confirmed hard bug, no PR yet.
- `held`: needs a human decision (UX, wording, security, feature-sized, review cap reached).
- `in-pr`: fix PR open, not yet CLEAN.
- `in-qa-build`: PR CLEAN and in the current QA build, not merged. A pass there is provisional and keeps this state; a fail returns the issue to `in-pr`.
- `merged-awaiting-deploy`: merged; recheck once a build's base contains the merge, then `verified` or `open`.
- `verified`: seen fixed on a recorded build whose base contains the merge.
- `closed`: `wontfix` (human decision) or `env` (caused only by the QA environment).

Every state change writes `<result> <build sha> <evidence path>` into `proof`.

The **match key** is `area | route pattern | HTTP status or none | error code or first console line`, with ids, numbers, timestamps and paths as `*`. Each seen-again report adds 1 to `seen`, which ranks issues in the summary. Merge packets into one issue only when they share a code path or error contract, listing each entry point; similar wording alone never merges.

## Charters

A **charter** is one tester's mission for a round: 3-8 journeys in one area, each from a customer's goal, plus lenses, data, rechecks, issues not to refile, and a budget. For a broad sweep, weigh areas by recent changes and the code that depends on them, open and held issues, and time since `coverage.tsv` last covered them. A focused sweep splits its areas into journey groups and rotates lenses until a full rotation finds no new hard bug. A high-risk charter (changed core journeys, open data loss, the most complex logic) goes to two testers on two different models.

**Lenses:** happy path; bad and boundary input; interruption (reload, back, network loss); stale state in two tabs; roles and data isolation (real sign-in); keyboard and assistive tech (axe); small screen and zoom; locale; scale; API versus docs; first-time use; time and expiry; consistency (round trip, UI versus API, save twice, undo).

## Procedure

Before round 1, create the run folder, collect the project facts (done when each has a value and a source, or is a docs gap with a question), and fetch axe-core per [browser commands](references/browser.md#fetch-axe-core). Then each round:

1. **Set up.** Check that the stack answers and record its sha. Put each `merged-awaiting-deploy` issue whose merge is in the build's base on the recheck list, and each `in-qa-build` issue on the QA-build checks; the first charter carries both.
2. **Test.** Pick one charter per tester and run the [tester brief](templates/tester-brief.md). Done when each tester wrote `report.md` or its failure is in `run.md`.
3. **Triage.** Map each packet and seen-again entry to exactly one issue; new issues start `open`, `held` or `closed`. A packet that is really an idea (such as text left in the fallback language) or env goes there, not into the issues. Move ideas to `ideas.md`, env notes to `run.md`, coverage rows to the run's `coverage.tsv`.
4. **Fix** (only with `fixes: pr`): one [fixer](templates/fixer-brief.md) and one PR per `open` root cause.
5. **Review** each PR with the [reviewer brief](templates/reviewer-brief.md) in a fresh session. Repairs go to the same fixer; you rule on disputed findings. After the third BLOCKING verdict, set the issue to `held`. Done when the review is CLEAN at the current head sha.
6. **Refresh.** Deploy merged fixes, or rebuild the optional [QA build](references/qa-build.md), and reseed.
7. **Close** in `rounds/<n>/summary.md`: issues by state, PRs, docs gaps, and held items as numbered questions with a recommendation. Done when the human can answer every question from the summary alone.

**Single session:** `testers: 1`, a small focused scope, the same files and order, at most three fixes. A human or a fresh session reviews each PR, never its author.

**With an orchestrator:** the tool must **start** a worker whose whole task is a filled brief, **wait** and read the result from the run folder, and **steer** with one message. A fixer gets its own checkout; testers and reviewers share a read-only one, with one browser session each. Move a brief to another model, noted in `run.md`, when its worker prints tool calls as text, after three provider errors in a row, or after two stalls.
