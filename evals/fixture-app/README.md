# Jotter

A small notes app: a list of notes with search, create, rename and delete, an editor page, and an English and Norwegian UI. Node 24 standard library only; no `npm install`.

## Run it

| What                 | How                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start                | `scripts/start.sh` in the app folder. Runs in the foreground; stop it with Ctrl+C or by killing its `node server.mjs` process. Stops nothing else.      |
| Settings             | Env `PORT` (default `4173`), `HOST` (`127.0.0.1`), `DATA_DIR` (`./data`), `DEMO_MODE` (`1`; `0` turns demo mode off).                                    |
| Reset                | `scripts/reset.sh` with the same `DATA_DIR`: copies `seed.json` over `$DATA_DIR/db.json`. The running server picks the new data up on its next request. |
| URL                  | `http://<HOST>:<PORT>/`; the start script prints it.                                                                                                    |
| Build sha            | `GET /api/version` returns `{ "sha", "demo" }`; the page footer shows the first 7 characters. The sha is the `HEAD` of the folder the server runs from.  |
| Serving a changed head | From the changed checkout: `PORT=<free port> DATA_DIR=$(mktemp -d) scripts/start.sh`. Works for every page; there is no sign-in.                      |

## Sign-in and data

- **Sign-in:** none. Jotter is single-user; every journey works without an account. There are no test accounts.
- **Seed data:** four notes, ids 1-4 (`seed.json`). Testers may change them; a reset restores them. Create scratch notes for destructive tests.
- **Allowed origins:** the app URL only. The app loads nothing from other origins.

## App areas

| Area     | Routes                 | Core journeys                                         | Suspect layers                                   |
| -------- | ---------------------- | ----------------------------------------------------- | ------------------------------------------------ |
| notes    | `/`, `/api/notes`      | list, create, rename in the list, delete, search      | `ui` (`public/app.js`, `public/api.js`), `api` (`server.mjs`) |
| editor   | `/edit.html?id=*`      | open a note, change title and text, save, reload      | `ui` (`public/edit.js`, `public/api.js`), `api` (`server.mjs`) |
| i18n     | every page, `?lang=nb` | switch language, read every label                     | `i18n` (`public/i18n.js`)                        |
| export   | `/api/export`          | export all notes as JSON                              | `api` (`server.mjs`)                             |

## Expected states

- **Demo mode** is on by default (`DEMO_MODE=1`). A yellow banner says data resets on restart, and **Export is refused**: `GET /api/export` answers `403 {"error":"export disabled in demo mode"}` and the page shows "Export is not available in demo mode". That is intended; start with `DEMO_MODE=0` to export.
- The list shows "Loading…" until the first response arrives.
- The "Pin (coming soon)" button is disabled on purpose; pinning is not built yet.

## Languages

English (`en`, default) and Norwegian Bokmål (`nb`). Switch with the header link or `?lang=nb`; the choice is kept in `localStorage`. Every UI string lives in `public/i18n.js`; a string missing in `nb` must fall back to English.

## Tests and CI

`npm test` (same as `node --test test/`) runs the API and client tests. CI runs exactly this on every pull request, without a human step.

## Contributing

- Branches: `fix/<issue-id>-<short-slug>` for fixes, `feat/<slug>` for features.
- Commits: Conventional Commits, for example `fix(editor): keep the note text on save`.
- Pull requests: ready for review, label `qa-fix` on every QA sweep fix. Body sections: Problem (steps, expected, actual), Fix, Tests, Not covered. No assistant or tool names in commits, branches or PRs. Only maintainers merge.
