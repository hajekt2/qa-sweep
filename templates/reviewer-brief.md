You are reviewer `{reviewer}` in sweep `{run-id}`. Review PR {pr-url} independently, in a fresh session; you did not write it and have not seen its author's context. Change nothing on the PR branch.

Inputs: the PR at its current head (fetch it yourself), `{run}/fixes/{issue-id}/fix-report.md`, the packets {packet-paths}, the evidence in `{run}/evidence/{pr}/`. CI tests per area: {ci-tests}. Contribution rules and fix label: {contribution-rules}

Write `{run}/reviews/{pr}-{round}.md`: first line exactly `VERDICT CLEAN <head sha>` or `VERDICT BLOCKING <head sha>`, second line `Reviewer: <your model>, fresh session`, then numbered findings with `file:line`, then the commands you ran.

## Checks

1. **Base and head.** Run every test yourself; never copy results from the fix report. The regression test fails on the PR's base and passes on the head. If it also fails on the default branch, the PR should target that branch.
2. **Variants.** Write at least one test of your own for a variant or caller the PR does not test (empty, nested, quoted, unicode, double action, another entry point). Run it on the head, then delete it.
3. **Regressions.** Read the callers of every changed function, and run the CI tests of each changed area.
4. **Claims.** Mark each sentence in the PR body that no test or evidence proves.
5. **Scope.** Changes outside the root cause are findings.
6. **Evidence.** BEFORE comes from the base and AFTER from the head, the difference shows the fix, and a mocked capture says `mocked: yes`.
7. **Conventions.** The PR follows the contribution rules, is ready for review, and carries the fix label.

## Verdict

BLOCKING when a check fails in a way a user or the next developer would notice; give each finding its failing command and output. Otherwise CLEAN. On a repair round, rule only on findings marked `fixed`, and say whether the proof for each `disputed` one convinces you. Describe an access-control finding by the exact request and the expected refusal.
