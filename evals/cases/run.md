# Run jot-r1

| Parameter    | Value                                            |
| ------------ | ------------------------------------------------ |
| target       | main                                             |
| stack        | {stack_dir}; {url}                               |
| scope        | notes, editor, i18n                              |
| testers      | {testers}                                        |
| round budget | 15 min                                           |
| fixes        | {fixes}                                          |
| known-issues | {known_issues}                                   |
| axe          | {axe}                                            |
| runner       | single session                                   |

## Project facts

| Fact | Value | Source |
| ---- | ----- | ------ |
| Start and stop | `scripts/start.sh` in the app folder, foreground; stop by killing its `node server.mjs`. Stops nothing else. Only the orchestrator starts it. | {checkout}/README.md "Run it" |
| Reset | `DATA_DIR=<stack data> scripts/reset.sh` | README "Run it" |
| Stack URLs | {url} | started by the orchestrator |
| Build sha | `GET {url}api/version` -> `sha`; footer shows 7 chars. Running build: `{build_sha}` | README "Run it" |
| Sign-in | none; single user | README "Sign-in and data" |
| Test accounts | none | README "Sign-in and data" |
| Seed data | four notes, ids 1-4; reset restores them | README, `seed.json` |
| Allowed origins | {url} only | README "Sign-in and data" |
| Expected states | Demo mode on: banner, and Export refused with 403 "export disabled in demo mode". "Loading…" before the first response. "Pin (coming soon)" disabled on purpose. | README "Expected states" |
| Languages | en (default), nb; a string missing in nb falls back to English | README "Languages" |
| Serving a changed head | `PORT=<free> DATA_DIR=$(mktemp -d) scripts/start.sh` from the changed checkout | README "Run it" |
| CI tests | `npm test` (`node --test test/`), runs on every PR without a human step | README "Tests and CI" |
| Contribution rules | branch `fix/<issue-id>-<slug>`; Conventional Commits; PR body Problem, Fix, Tests, Not covered; no assistant or tool names; only maintainers merge | README "Contributing" |
| Fix label | `qa-fix` | README "Contributing" |

### App areas

| Area   | Routes            | Core journeys                                    | Suspect layers |
| ------ | ----------------- | ------------------------------------------------ | -------------- |
| notes  | `/`, `/api/notes` | list, create, rename in the list, delete, search | ui, api        |
| editor | `/edit.html?id=*` | open, change title and text, save, reload        | ui, api        |
| i18n   | every page, `?lang=nb` | switch language, read every label           | i18n           |
| export | `/api/export`     | export all notes                                 | api            |

## Rounds

| Round | Started (UTC) | Build sha   | QA build manifest | Recheck list | QA-build checks | Notes |
| ----- | ------------- | ----------- | ----------------- | ------------ | --------------- | ----- |
| 1     | 2026-12-10    | {build_sha} | -                 | KI-2 (fix {fix_sha} merged on main) | - |       |

## Failures and environment events

- none
