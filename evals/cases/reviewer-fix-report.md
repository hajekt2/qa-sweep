# Fix JOT-1: Editor save is refused with 400 but the page says Saved

PR #12, base main {base_sha}, head {head_sha}.

## Where the bug lives

- Regression test fails on: main
- Base chosen: main, because only main exists
- Touched files exist on the run target: yes

## Cause and fix

The client sends the note text as `text`; the server expects `body`. The server now accepts both.

## Proof

- Regression tests: test/save.test.mjs::saving a note keeps its text (API)
- Before the fix: `node --test test/save.test.mjs` -> fail
- After the fix: `node --test test/save.test.mjs` -> pass 1
- CI steps in a clean checkout: `npm test` -> pass 6

## Not covered

- none

## Evidence

text only, because the fix is in the API
