# Known issues: jotter main

Only the orchestrator edits this table. States and match key: `references/known-issues.md` of the qa-sweep skill.

| id   | state                  | severity     | area  | match key                                                                                          | title                                           | entry points         | PR                        | proof | seen | updated            |
| ---- | ---------------------- | ------------ | ----- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------- | ------------------------- | ----- | ---- | ------------------ |
| KI-2 | merged-awaiting-deploy | wrong-result | notes | notes \| / \| none \| header count one less than the list                                          | Header note count shows one note fewer than the list | list header          | #9, merged as {fix_sha}   | -     | 1    | 2026-12-01 {build_short} |
| KI-3 | open                   | crash        | notes | notes \| /api/search \| GET 500 \| TypeError: Cannot read properties of undefined (reading 'toLowerCase') | Empty search answers 500 and shows "Search failed" | search box, empty query | -                       | -     | 1    | 2026-12-01 {build_short} |
{extra_rows}
