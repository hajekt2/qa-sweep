# qa-sweep

An Agent Skill for exploratory QA of a running web app: agents test it in the browser the way a customer uses it, file only bugs they can prove, fix each root cause in one small PR, and get every PR reviewed in a fresh session that runs the tests.

It works with any web app and any agent runner: one plain session, or an orchestrator with sub-agents. All shared state is plain files in one run folder outside the repository, so a sweep can be resumed or handed over.

## Install

```bash
npx skills add hajekt2/qa-sweep -g
```

As a Claude Code plugin:

```bash
claude plugin marketplace add hajekt2/qa-sweep
claude plugin install qa-sweep@qa-sweep
```

As a Gemini CLI extension: `gemini extensions install https://github.com/hajekt2/qa-sweep`.

Then ask your agent, for example:

```text
Run a focused QA sweep of the editor on http://<host>:<port>/. Report only, no fix PRs.
```

```text
Run a broad QA sweep of the staging stack, target branch main, with fix PRs.
```

## Why it exists

It comes from a two-week QA campaign with local models as testers: 161 tester sessions, 284 findings, 166 fix PRs and 336 reviews. The problems it fixes are the ones that campaign hit:

- browser commands without timeouts that hung for hours;
- findings already on file that got filed again;
- rechecks that said "still broken" for fixes not deployed yet;
- fixes aimed at a branch where the code no longer existed;
- one fix per screen while the shared cause stayed open;
- reviews that read the diff but never ran the tests.

## What it does

| Role         | Gets                    | Writes                                                                           |
| ------------ | ----------------------- | -------------------------------------------------------------------------------- |
| Orchestrator | `SKILL.md` (the skill)  | `run.md` (parameters, project facts, rounds), `known-issues.md`, round summaries |
| Tester       | a filled tester brief   | findings with two reproductions and hard evidence, coverage rows, a report       |
| Fixer        | a filled fixer brief    | a failing test first, the smallest fix, before/after evidence, one PR            |
| Reviewer     | a filled reviewer brief | `VERDICT CLEAN` or `VERDICT BLOCKING`, after running the tests on base and head  |

Main rules:

- **Project facts come from the app's own docs.** Before round 1 the orchestrator looks up start and reset commands, sign-in, seed data, app areas and expected states, each with its source. A fact it cannot find is a docs gap and becomes a question for the human.
- **Hard bugs and ideas are separate.** A hard bug is broken existing behaviour, reproduced twice, with a stated expected value and where that value comes from. Missing features, confusing flows and untranslated text are ideas. Behaviour caused only by the test environment is noted, not filed.
- **One known-issues list per target branch** with 7 states, a match key and a "seen again" counter, so the same bug is not filed twice and a merged but undeployed fix is not reported as broken.
- **Fix PRs only when asked.** The default is report only. With fix PRs on, each root cause gets one PR of at most about 300 changed lines, and the review is capped at three BLOCKING rounds before a human decides.
- **Accessibility** via axe-core 4.14.1, fetched with `npm pack` into a cache folder, not added to the project. A fixed list of WCAG level A rules counts as hard bugs; a clean scan is not called accessible.
- **Optional QA build:** between rounds, the target plus every review-clean fix PR, rebuilt from scratch, so testers see fixes before humans merge them.

## Files

| Path                                     | Contents                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| `skills/qa-sweep/SKILL.md`               | run parameters, project facts, run folder, known issues, charters, round procedure |
| `skills/qa-sweep/templates/`             | tester, fixer and reviewer briefs, self-contained once filled                      |
| `skills/qa-sweep/references/browser.md`  | every browser and axe command, so the browser tool changes in one file             |
| `skills/qa-sweep/references/qa-build.md` | the optional QA build and a rebuild script outline                                 |
| `evals/`                                 | evals, see below; not part of the installed skill                                  |

Requirements: [`playwright-cli`](https://github.com/microsoft/playwright-cli) for the browser, Node.js and npm for axe-core, `git`, and `gh` when fixers open PRs.

## Evals

`evals/` holds evals in the format of Anthropic's [skill-creator](https://github.com/anthropics/skills/tree/main/skills/skill-creator). They use Jotter, a small notes app with 8 planted issues and an answer key. Some must be filed as bugs, some as ideas, one as environment behaviour, one as "seen again" and one as "not deployed". There are 5 cases (tester round, triage, fixer, reviewer, single session) with 51 scripted checks, and 18 trigger queries. Each run is sandboxed with `bwrap`. See [`evals/README.md`](evals/README.md) to run them with any model.

Results from one run per cell, share of checks passed over all 5 cases:

| Model                       | This skill | An earlier version twice as long | No skill |
| --------------------------- | ---------- | -------------------------------- | -------- |
| DeepSeek V4.1 Flash, local  | 96%        | 93%                              | 55%      |
| DeepSeek V4.1 Flash, hosted | 98%        | 100%                             | 61%      |
| Qwen 3.8 Flash, local       | 92%        | 89%                              | 63%      |

Without the skill, the models still find the bugs and write a working fix. The skill adds the filing format, separating ideas and environment behaviour from bugs, the seen-again and not-deployed handling, the evidence and the review verdict.

## License

MIT
