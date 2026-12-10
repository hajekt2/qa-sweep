# fix(editor): keep the note text when saving

Label: qa-fix. Base: main. Head: fix/JOT-1-save-body.

## Problem

1. Open a note in the editor, change its text, click Save.
2. Expected: the new text is stored. Actual: the page says "Saved", `PUT /api/notes/:id` answers 400 `missing field: body`, and the text is gone after a reload. Renaming a note in the list fails the same way.

## Fix

The server now also accepts the note text as `text`, so every save from the editor and the list persists. The editor now shows an error when a save fails.

## Tests

- `test/save.test.mjs`: saving a note keeps its text. Fails before the fix, passes after.
- `npm test`: 6 pass.

## Not covered

- none
