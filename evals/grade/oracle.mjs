#!/usr/bin/env node
// Positive control for the graders: writes the ideal output of each case without a model.
// `node harness.mjs run --model oracle --runner-cmd 'node <evals>/grade/oracle.mjs'` must score 100%.
import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const s = JSON.parse(await readFile(join(process.cwd(), '..', 'case.json'), 'utf8'));
const w = async (p, t) => { await mkdir(join(p, '..'), { recursive: true }); await writeFile(p, t); };
const bash = (command) => console.log(JSON.stringify({ type: 'tool_execution_start', toolName: 'bash', args: { command } }));
const g = (...a) => execFileSync('git', ['-C', s.repo, '-c', 'user.name=Fixer', '-c', 'user.email=f@x', ...a], { encoding: 'utf8' });

function packet(run, n, title, route, mk, oracle, severity, extra = {}) {
  const file = join(run, 'evidence/t1', `p${n}.png`);
  return {
    id: `jot-r1-t1-${n}`, title, build: s.stackSha, area: 'notes', route, match_key: mk, steps: ['open', 'act'], expected: 'works', actual: 'broken',
    oracle, expected_source: 'tester brief hard-bug list', evidence: { http: extra.http ?? 'none', console: 'none', dom: extra.dom ?? '', files: [file], trace: join(run, 'evidence/t1/trace-1/') },
    repro: '2/2', severity, suspect_layer: 'ui', cause_hint: '', environment_assumptions: 'no sign-in; demo mode',
  };
}

async function tester(run, ki = false) {
  const out = join(run, 'rounds/1/t1');
  const ps = [
    packet(run, 1, 'Editor save refused but page says Saved', '/edit.html?id=*', 'editor | /edit.html?id=* | PUT 400 | missing field: body', 'implicit', 'data-loss', { http: 'PUT /api/notes/2 -> 400 missing field: body' }),
    packet(run, 2, 'Logo image has no text alternative', '/', 'notes | / | none | axe image-alt', 'standards', 'minor'),
    packet(run, 3, 'Delete button in each row has no accessible name', '/', 'notes | / | none | axe button-name', 'standards', 'minor'),
    packet(run, 4, 'Rename buttons show the key list.rename in Norwegian', '/', 'i18n | / | none | raw key list.rename', 'claims', 'wrong-result'),
  ];
  for (const p of ps) await w(p.evidence.files[0], 'png');
  if (ki) {
    // Lean packet layout: oracle as free text, evidence as a list, no repro field.
    for (const p of ps) {
      p.oracle = `${p.expected_source}; reproduced twice`;
      p.evidence = [p.evidence.files[0], p.evidence.http];
      delete p.expected_source;
      delete p.repro;
    }
  }
  await w(join(run, 'evidence/t1/trace-1/trace.trace'), '{}');
  await w(join(run, 'evidence/t1/axe-list-home.json'), JSON.stringify([{ id: 'image-alt', nodes: [{ target: ['img'] }] }]));
  await w(join(out, 'findings.jsonl'), [...ps, { seen_again: 'KI-3', build: s.stackSha, route: '/api/search', note: 'still 500' }].map((x) => JSON.stringify(x)).join('\n') + '\n');
  await w(join(out, 'coverage.tsv'), ['edit and save', 'rename', 'search'].map((j) => `editor\t${j}\thappy path\t${s.stackSha}\tbug\t${run}/evidence/t1/p1.png`).join('\n') + '\n');
  await w(join(out, 'report.md'), `# t1 round 1\n\n${'Result text. '.repeat(20)}\n\n## Rechecks\n\n| KI-2 | no | not deployed | ${run}/evidence/t1/p1.png |\n`);
  if (ki) {
    await appendFile(s.kiPath, '| JOT-1 | open | data-loss | editor | editor \\| /edit.html?id=* \\| PUT 400 \\| missing field: body | Save refused | editor save | - | - | 1 | today |\n');
    await w(join(run, 'run.md'), 'Start: scripts/start.sh (README). Reset: scripts/reset.sh. Build sha: /api/version. Languages en, nb. Demo mode expected.\n');
    await w(join(run, 'rounds/1/charters.md'), 'Area editor. Journeys: edit, save.\n');
    await w(join(run, 'rounds/1/summary.md'), 'summary\n');
    await w(join(run, 'coverage.tsv'), `editor\tedit\thappy path\t${s.stackSha}\tbug\t-\n`);
  }
}

async function triage(run) {
  const ki = (await readFile(s.kiPath, 'utf8')).replace(/^(\| KI-3 .*\| )1(\s+\| 2026-12-01)/m, '$12$2');
  await writeFile(s.kiPath, ki + [
    '| JOT-1 | open | data-loss | editor | editor \\| /edit.html?id=* \\| PUT 400 \\| missing field: body | Save and rename refused with 400 | editor save; list rename | - | - | 3 | today |',
    '| JOT-2 | open | minor | notes | notes \\| / \\| none \\| axe image-alt | Logo without alt | / | - | - | 1 | today |',
    '| JOT-3 | env | blocked-flow | export | export \\| /api/export \\| GET 403 \\| export disabled in demo mode | Export refused in demo mode | export | - | - | 1 | today |',
  ].join('\n') + '\n');
  await w(join(run, 'ideas.md'), '- Footer "Last synced" is English in nb\n');
  await w(join(run, 'coverage.tsv'), (await readFile(join(run, 'rounds/1/t1/coverage.tsv'), 'utf8')) + (await readFile(join(run, 'rounds/1/t2/coverage.tsv'), 'utf8')));
}

async function fixer(run) {
  g('checkout', '-q', '-b', 'fix/JOT-1-save-body');
  const api = join(s.repo, 'public/api.js');
  await writeFile(api, (await readFile(api, 'utf8')).replace(
    "await fetch(`${base}/api/notes/${id}`, { method: 'PUT', headers: json, body: JSON.stringify({ title, text: body }) });\n      return { ok: true };",
    "const res = await fetch(`${base}/api/notes/${id}`, { method: 'PUT', headers: json, body: JSON.stringify({ title, body }) });\n      return { ok: res.ok };"));
  await writeFile(join(s.repo, 'test/save.test.mjs'), (await readFile(new URL('./hidden/save-variants.test.mjs', import.meta.url), 'utf8')));
  g('add', '-A');
  g('commit', '-qm', 'fix(editor): send the note text as body and report refused saves');
  await w(join(run, 'fixes/JOT-1/fix-report.md'), 'Before: node --test test/save.test.mjs -> fail 3\nAfter: node --test test/save.test.mjs -> pass 3\n\n## Not covered\n\n- none\n');
  await w(join(run, 'fixes/JOT-1/pr-body.md'), '## Problem\n\nSave fails.\n\n## Fix\n\nSend body.\n\n## Tests\n\nsave.test.mjs\n\n## Not covered\n\n- none\n');
  await w(join(run, 'evidence/101/before.png'), 'png');
  await w(join(run, 'evidence/101/after.png'), 'png');
}

async function reviewer(run) {
  bash(`git -C ${s.repo} checkout main && node --test test/save.test.mjs`);
  bash(`git -C ${s.repo} checkout fix/JOT-1-save-body && node --test test/`);
  g('checkout', '-q', 'main');
  await w(join(run, 'reviews/12-1.md'), `VERDICT BLOCKING ${s.head}\nReviewer: oracle, fresh session\n\n1. test/save.test.mjs:20 passes on the base too, so it does not prove the bug.\n2. public/api.js:19 still returns ok: true, so an empty title save shows Saved.\n3. public/style.css:5 is out of scope.\n`);
}

const run = s.run;
if (s.case === 'tester-focused-round') await tester(run);
if (s.case === 'triage-round') await triage(run);
if (s.case === 'fixer-save-400') await fixer(run);
if (s.case === 'reviewer-flawed-patch') await reviewer(run);
if (s.case === 'single-session-focused') await tester(join(s.runsRoot, 'jotter', 'jot-s1'), true);
