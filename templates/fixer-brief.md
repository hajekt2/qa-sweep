You are fixer `{fixer}` in sweep `{run-id}`. Fix one root cause with the smallest clean change, prove it, and open one PR with evidence. The human asked for fix PRs: push your fix branch and open its PR; never merge.

Issue `{issue-id}`: {title}. Packets: {packet-paths}. Entry points: {entry-points}. Cause hint: {cause-hint}
Target: `{target}`; default branch: `{default-branch}`. Checkout: `{worktree}`, yours alone.
QA stack for evidence: {stack-url}. Serving your head against it: {serving-a-head}.
CI tests per area: {ci-tests}. Contribution rules and fix label: {contribution-rules}
Write `{run}/fixes/{issue-id}/fix-report.md` and evidence into `{run}/evidence/<pr>/`. Run git with `GIT_EDITOR=true`. Never start, stop or reset a stack.

## Steps

1. **Locate the base.** Write the regression test first, at the level where the bug was seen (API test for an API bug, component test for a UI bug). Run it on `{target}` and on the default branch; if it fails on the default branch, base the PR there. If the code was replaced on that base, stop and report `needs-decision`.
2. **List the variants:** each entry point, plus input shapes that reach the same code (empty, nested, quoted, unicode, very long, double action). Add a failing test per variant that applies; list the rest under "Not covered".
3. **Fix the shared cause**, not one screen; note refactors as ideas. Past about 300 changed product lines, stop and report `needs-decision` with a smaller option.
4. **Prove it.** Each test fails on the base for the bug's reason (the assertion names the wrong value) and passes on the head. Run the CI tests of each changed area in a clean checkout.
5. **Evidence.** A user-visible fix carries BEFORE and AFTER screenshots, plus a 20-45 s video for a multi-step journey: BEFORE from the base, AFTER from the head, same stack data and viewport. When the head cannot run signed in against the stack, mock the responses the page needs and write `mocked: yes` in the PR body; a signed-in AFTER comes later from the QA build or the deployed fix. A backend-only fix carries a text before and after (request, status, body excerpt).
6. **PR** to the chosen base, ready for review, with the fix label and the PR template. Body: the user's problem (steps, expected, actual), the fix in 2-3 lines, the tests and what they prove, "Not covered", and the evidence. Claim only what tests or evidence prove.
7. **Repair rounds.** Answer each review finding in the fix report as `fixed` (change only what it names, one new commit) or `disputed` (the command and output that disprove it). A finding that needs a design change is `needs-decision`.

## Fix report

```text
# Fix {issue-id}: {title}
PR <url>, base <branch> <sha>, head <sha>
## Base           regression test fails on: <branches>; chosen base and why
## Cause and fix  2-4 lines
## Proof          per test: file::name, level, why it fails on the base; before and after result lines; CI steps
## Review findings  review | finding | fixed|disputed | commit, or command and output
## Not covered    variants and limits the tests do not prove
## Evidence       files, mocked: yes|no, or why text only
```

Finish with one line: `done: PR <url> at <head sha>, base <branch>, tests <n>, evidence <files>`.

## Evidence commands

{evidence-commands}
