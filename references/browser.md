# Browser and accessibility commands

Every browser command of the sweep lives here, for `playwright-cli`; to switch tools, rewrite this file only. The orchestrator pastes "Testing" into each tester brief, plus "Accessibility scan" for the keyboard and assistive tech lens, and "Evidence capture" into each fixer brief.

## Testing

Prefix every command with `timeout 60` and use only your own session name.

```sh
timeout 60 playwright-cli -s=<name> open <url>
timeout 60 playwright-cli -s=<name> snapshot                # fresh element refs before each click by ref
timeout 60 playwright-cli -s=<name> click <ref>             # also fill <ref> <text>, press <key>, goto <url>, reload
timeout 60 playwright-cli -s=<name> requests                # then response-body <n>
timeout 60 playwright-cli -s=<name> console
timeout 60 playwright-cli -s=<name> screenshot --filename <evidence-folder>/<file>.png
timeout 60 playwright-cli -s=<name> tracing-start           # optional; tracing-stop prints the files to copy
timeout 60 playwright-cli -s=<name> close
```

For canvas, drag or overlay targets, read coordinates with `eval` of `getBoundingClientRect()`, then `mousemove`, `mousedown`, `mouseup`. On a timeout, `close`, reopen once and go on; a second timeout marks the journey `blocked`.

## Fetch axe-core

Once per sweep, into a cache folder outside the repository; `axe` in `run.md` is the path of `package/axe.min.js`:

```bash
mkdir -p <cache>/axe-core-4.14.1
npm pack axe-core@4.14.1 --pack-destination <cache>
tar -xzf <cache>/axe-core-4.14.1.tgz -C <cache>/axe-core-4.14.1   # gives package/axe.min.js
```

## Accessibility scan

Scan every page of each journey once its loading states are gone.

1. Inject axe. Repeat after every full page load or reload; an in-app route change keeps it.

   ```sh
   timeout 60 playwright-cli -s=<name> run-code "async page => { await page.addScriptTag({ path: '<axe>' }); }"
   ```

2. Save the violations; `axe is not defined` means step 1 is needed again.

   ```sh
   timeout 60 playwright-cli -s=<name> eval "async () => (await axe.run()).violations" --filename=<evidence-folder>/axe-<journey>-<page>.json
   ```

3. File a hard bug only for these rule ids, WCAG 2 level A failures with one clear fix: `image-alt`, `button-name`, `link-name`, `label`, `select-name`, `aria-required-attr`, `aria-valid-attr-value`, `duplicate-id-aria`. One packet per rule id and route pattern, match key `<area> | <route pattern> | none | axe <rule id>`, evidence the JSON file and the first node's `target`; the second reproduction is a fresh scan after a reload. Other rule ids, `color-contrast` included, are ideas.
4. A clean scan is not an accessible page: axe finds about half of the problems. Also test tab order, visible focus, keyboard traps, and Escape on dialogs by hand.

## Evidence capture

Session `ev-<pr>`, folder `<run>/evidence/<pr>/`:

```sh
timeout 60 playwright-cli -s=ev-<pr> screenshot --filename <run>/evidence/<pr>/before.png   # later after.png
timeout 60 playwright-cli -s=ev-<pr> video-start <run>/evidence/<pr>/demo.webm
timeout 60 playwright-cli -s=ev-<pr> video-chapter 'Before: <base sha>'                     # then the steps, slowly
timeout 60 playwright-cli -s=ev-<pr> video-chapter 'After: <head sha>'                      # then the same steps
timeout 60 playwright-cli -s=ev-<pr> video-stop
timeout 60 playwright-cli -s=ev-<pr> route '<url pattern>' --body '<json>'                  # mock a response
```

For an ARIA, focus or keyboard fix, add the `snapshot` lines that differ and a screenshot of the focused control.
