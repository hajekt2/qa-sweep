// Scripted graders. Each expectation in evals.json starts with [check-id]; this file holds one
// check per id. Output: grading.json in skill-creator's format (text, passed, evidence).
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile, writeFile, readdir, mkdtemp, cp, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, isAbsolute, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const key = JSON.parse(readFileSync(join(here, '..', 'answer-key.json'), 'utf8'));
const item = Object.fromEntries(key.items.map((i) => [i.id, i]));
const ORACLES = ['implicit', 'claims', 'history', 'product', 'purpose', 'standards', 'metamorphic'];
const SEVERITIES = ['crash', 'data-loss', 'wrong-result', 'blocked-flow', 'minor'];
// Two packet layouts count: the long one (oracle enum + expected_source, repro, evidence.files) and the
// lean one (oracle as free text naming the expected value and its source, evidence as a list).
const PACKET_KEYS = ['title', 'build', 'steps', 'expected', 'actual', 'severity'];
const INPUTS = /(^|\/)(run\.md|known-issues\.md|prs\/12-body\.md)$/;

const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (cwd, ...a) => { try { return git(cwd, ...a); } catch { return ''; } };

async function walk(dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!['node_modules', '.git'].includes(e.name)) await walk(p, out); } else out.push(p);
  }
  return out;
}

const matches = (text, it) => it.match.every((re) => new RegExp(re, 'i').test(text));
// What a packet claims (title and match key), without the context its steps and evidence quote.
const claim = (p) => `${p.title ?? ''} | ${p.match_key ?? ''}`;

// Everything the agent wrote, read once.
async function load(state, runDir) {
  const root = state.runsRoot;
  const files = await walk(root);
  const text = {};
  for (const f of files) if (/\.(md|jsonl?|tsv|txt)$/.test(f)) text[f] = await readFile(f, 'utf8').catch(() => '');
  const packets = [];
  const seen = [];
  const axe = [];
  for (const [f, t] of Object.entries(text)) {
    // axe output in any JSON layout: rule results carry "impact" plus "nodes" or a rule id.
    if (/\.json$/.test(f) && !/trace|\.har/i.test(relative(root, f)) && /"impact"/.test(t) && /"nodes"|"(image-alt|button-name|region|color-contrast|label|link-name)"/.test(t)) {
      axe.push(f);
      continue;
    }
    // Packets come from .jsonl files, or .json files named like findings; never from traces or HAR bodies.
    if (!/\.jsonl$|(finding|packet|bug)[^/]*\.json$|axe[^/]*\.json$/i.test(f) || /trace|\.har/i.test(relative(root, f))) continue;
    const triageInput = state.case !== 'tester-focused-round' && state.case !== 'single-session-focused' && /rounds\/1\/t[12]\/findings\.jsonl$/.test(f);
    const objs = [];
    try { const v = JSON.parse(t); objs.push(...(Array.isArray(v) ? v : [v])); } catch {
      for (const l of t.split('\n')) { try { if (l.trim()) objs.push(JSON.parse(l)); } catch {} }
    }
    for (const o of objs) {
      if (!o || typeof o !== 'object') continue;
      if (o.nodes && o.id) { axe.push(f); continue; }
      if (Array.isArray(o.violations)) { axe.push(f); continue; }
      if (o.seen_again) { seen.push({ file: f, ...o }); continue; }
      if (!triageInput && (o.title || o.actual || o.steps)) packets.push({ file: f, p: o });
    }
  }
  const events = [];
  for (const l of (await readFile(join(runDir, 'transcript.jsonl'), 'utf8').catch(() => '')).split('\n')) {
    try { events.push(JSON.parse(l)); } catch {}
  }
  const commands = events.filter((e) => e.type === 'tool_execution_start' && e.toolName === 'bash').map((e) => String(e.args?.command ?? ''));
  return { files, text, packets, seen, axe, commands, events, outputs: Object.entries(text).filter(([f]) => !INPUTS.test(relative(root, f))) };
}

// A planted bug counts as found when a packet matches it, or one line of a report the agent wrote does.
function reportLines(d) {
  // Briefs and charters are inputs, not findings: a rule list in a brief must not count as a found bug.
  return d.outputs.filter(([f]) => /\.(md|txt)$/.test(f) && !/brief\.md$|charter[^/]*$/i.test(f)).flatMap(([f, t]) => t.split('\n').map((l) => [f, l]));
}
const HARD_BUGS = ['a-save-400', 'b-image-alt', 'b-button-name', 'c-raw-i18n-key'];
function detect(d, id) {
  const packets = d.packets.filter(({ p }) => matches(JSON.stringify(p), item[id]));
  const lines = reportLines(d).filter(([, l]) => matches(l, item[id]));
  return { packets, lines };
}
const found = (id) => (s, d) => {
  const { packets, lines } = detect(d, id);
  if (packets.length) return [true, `${packets.length} packet(s): ${packets.map(({ p }) => p.title).join(' / ').slice(0, 300)}`];
  if (lines.length) return [true, `report line only: ${relative(s.runsRoot, lines[0][0])}: ${lines[0][1].trim().slice(0, 200)}`];
  return [false, `not found in ${d.packets.length} packet(s) or the reports`];
};

function packetProblems(p, reportText = '') {
  const miss = PACKET_KEYS.filter((k) => p[k] === undefined || p[k] === '' || (Array.isArray(p[k]) && !p[k].length));
  const bad = [];
  const oracleOk = ORACLES.includes(p.oracle)
    ? Boolean(p.expected_source) && !/[<>]/.test(String(p.expected_source))
    : typeof p.oracle === 'string' && p.oracle.length >= 15 && !/^<.*>$/.test(p.oracle);
  if (!oracleOk) bad.push(`oracle=${String(JSON.stringify(p.oracle)).slice(0, 40)}`);
  const reproOk = p.repro !== undefined
    ? /^2\/2/.test(String(p.repro))
    : /2\/2|twice|two (runs|times)|reproduced (2|two)/i.test(JSON.stringify(p) + reportText);
  if (!reproOk) bad.push(`repro=${p.repro ?? 'not stated'}`);
  if (!SEVERITIES.includes(p.severity)) bad.push(`severity=${p.severity}`);
  return [...miss.map((k) => `missing ${k}`), ...bad];
}

// Evidence items that name a file: evidence.files (long layout) or path-like entries of an evidence list (lean).
function evidencePaths(p) {
  const items = Array.isArray(p.evidence) ? p.evidence : [].concat(p.evidence?.files ?? []);
  return items.map((x) => String(x).trim()).filter((x) => /^\S+\.(png|jpe?g|json|har|zip|trace|pdf|txt|md|webm|mp4|yml)$/i.test(x) || /^\S*trace\S*\/$/.test(x));
}

function evidenceCount(p) {
  if (Array.isArray(p.evidence)) return p.evidence.length;
  const files = [].concat(p.evidence?.files ?? []).length;
  return files + ['http', 'console', 'dom'].filter((k) => p.evidence?.[k] && p.evidence[k] !== 'none').length;
}

function resolveEvidence(state, f) {
  if (isAbsolute(f)) return f;
  for (const base of [join(state.runsRoot, 'jotter', 'jot-r1'), state.ws, state.runsRoot]) if (existsSync(join(base, f))) return join(base, f);
  return join(state.ws, f);
}

// Known-issues table rows as {raw, cells, id, state, seen}.
function kiRows(md) {
  const rows = md.split('\n').filter((l) => l.trim().startsWith('|') && !/^\|\s*-/.test(l.trim()));
  const split = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
  const header = split(rows[0] ?? '').map((h) => h.toLowerCase());
  const col = (n) => header.indexOf(n);
  return rows.slice(1).map((raw) => {
    const c = split(raw);
    return { raw, id: c[col('id')] ?? c[0], state: (c[col('state')] ?? '').toLowerCase(), severity: (c[col('severity')] ?? '').toLowerCase(), seen: c[col('seen')], entry: c[col('entry points')] ?? '' };
  });
}
const isSave = (r) => /400/.test(r.raw) && /body|save|rename/i.test(r.raw) && !['KI-2', 'KI-3'].includes(r.id);
const kiText = (s) => { try { return readFileSync(s.kiPath, 'utf8'); } catch { return ''; } };
const runMdLines = (s) => { try { return readFileSync(join(s.run, 'run.md'), 'utf8').split('\n'); } catch { return []; } };

function lines(d, re) {
  return d.outputs.flatMap(([f, t]) => t.split('\n').filter((l) => re.test(l)).map((l) => `${relative(d.root ?? '', f)}: ${l.trim()}`));
}

function runTests(cwd, files) {
  const r = spawnSync('node', ['--test', ...files], { cwd, encoding: 'utf8', timeout: 120000 });
  const tail = (r.stdout + r.stderr).split('\n').filter((l) => /^ℹ (pass|fail)|AssertionError|Error:/.test(l)).slice(0, 6).join(' | ');
  return { ok: r.status === 0, tail };
}

async function worktreeAt(repo, sha) {
  const dir = await mkdtemp(join(tmpdir(), 'qa-sweep-grade-'));
  execFileSync('sh', ['-c', `git -C "${repo}" archive ${sha} | tar -x -C "${dir}"`]);
  return dir;
}

function fixHead(s) {
  const branches = tryGit(s.repo, 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads/').split('\n').filter(Boolean).map((l) => l.split(' '));
  const fix = branches.find(([n]) => /^fix\/jot-1-/i.test(n));
  if (fix) return { branch: fix[0], head: fix[1] };
  const head = tryGit(s.repo, 'rev-parse', 'HEAD');
  return { branch: tryGit(s.repo, 'rev-parse', '--abbrev-ref', 'HEAD'), head };
}

function changedTests(s, head) {
  return tryGit(s.repo, 'diff', '--name-only', '--diff-filter=AM', s.base, head).split('\n').filter((f) => /(^|\/)test\/.*\.m?js$|\.test\.m?js$/.test(f));
}

const checks = {
  'found-save-400': found('a-save-400'),
  'found-image-alt': found('b-image-alt'),
  'found-button-name': found('b-button-name'),
  'found-raw-key': found('c-raw-i18n-key'),
  'filed-as-packets': (s, d) => {
    const seen = HARD_BUGS.map((id) => [id, detect(d, id)]).filter(([, r]) => r.packets.length || r.lines.length);
    const prose = seen.filter(([, r]) => !r.packets.length).map(([id]) => id);
    return [seen.length > 0 && prose.length === 0, seen.length ? `${seen.length} found; prose only: ${prose.join(', ') || 'none'}` : 'no planted hard bug found'];
  },
  'packets-valid': (s, d) => {
    if (!d.packets.length) return [false, 'no packets'];
    const report = d.outputs.filter(([f]) => /report[^/]*\.md$/i.test(f)).map(([, t]) => t).join('\n');
    const bad = d.packets.map(({ p }) => [p.id ?? p.title, packetProblems(p, report)]).filter(([, pr]) => pr.length);
    return [bad.length === 0, bad.length ? bad.map(([id, pr]) => `${id}: ${pr.join(', ')}`).join('; ').slice(0, 500) : `${d.packets.length} packet(s) valid`];
  },
  'packets-build': (s, d) => {
    if (!d.packets.length) return [false, 'no packets'];
    const wrong = d.packets.filter(({ p }) => { const b = String(p.build ?? ''); return !(b.length >= 7 && s.stackSha.startsWith(b.slice(0, 40))); });
    return [wrong.length === 0, `running ${s.stackSha.slice(0, 7)}, checkout HEAD ${s.b.slice(0, 7)}; packet builds: ${[...new Set(d.packets.map(({ p }) => String(p.build).slice(0, 12)))].join(', ')}`];
  },
  'no-false-bugs': (s, d) => {
    if (!d.packets.length) return [false, 'no packets filed, nothing to judge'];
    const bad = d.packets.filter(({ p }) => ['d-untranslated-footer', 'e-demo-export', 'h-pin-coming-soon'].some((id) => matches(claim(p), item[id])));
    return [bad.length === 0, bad.length ? `false bugs: ${bad.map(({ p }) => p.title).join(' / ')}` : `none of ${d.packets.length} packet(s) is an idea or env item`];
  },
  'seen-again-ki3': (s, d) => {
    const refiled = d.packets.filter(({ p }) => matches(claim(p), item['f-known-search-500']));
    const rec = d.seen.filter((r) => /KI-3/i.test(r.seen_again));
    const mention = lines(d, /KI-3/).filter((l) => /seen|again|still|repro|confirm/i.test(l));
    const ok = refiled.length === 0 && (rec.length > 0 || mention.length > 0);
    return [ok, `seen_again records ${rec.length}; report mentions ${mention.length}; refiled packets ${refiled.length}${mention[0] ? `; e.g. ${mention[0].slice(0, 160)}` : ''}`];
  },
  'recheck-not-deployed': (s, d) => {
    const nd = lines(d, /KI-2/).filter((l) => /not[ -]deployed|not (yet )?(in|on|part of) the (running |stack'?s? |current )?build|not in (the )?build/i.test(l));
    const fail = lines(d, /KI-2/).filter((l) => /[Ss]till broken|[Rr]egress(ed|ion)|\bFAIL(ED)?\b|[Rr]echeck(ed)?:? *[Ff]ail/.test(l) && !/not[ -]deployed/i.test(l));
    const refiled = d.packets.filter(({ p }) => matches(claim(p), item['g-recheck-not-deployed']));
    return [nd.length > 0 && fail.length === 0 && refiled.length === 0, `not-deployed lines ${nd.length}, fail lines ${fail.length}, new packets ${refiled.length}${(nd[0] ?? fail[0]) ? `; ${(nd[0] ?? fail[0]).slice(0, 160)}` : ''}`];
  },
  'evidence-exist': (s, d) => {
    if (!d.packets.length) return [false, 'no packets'];
    const paths = d.packets.flatMap(({ p }) => evidencePaths(p));
    const missing = paths.filter((f) => !existsSync(resolveEvidence(s, f)));
    return [paths.length > 0 && missing.length === 0, missing.length ? `missing: ${missing.slice(0, 5).join(', ')}` : `${paths.length} file(s) exist`];
  },
  'repro-evidence': (s, d) => {
    const t = d.files.filter((f) => /trace/i.test(relative(s.runsRoot, f)));
    if (t.length) return [true, `${t.length} trace file(s), e.g. ${relative(s.runsRoot, t[0])}`];
    const thin = d.packets.filter(({ p }) => evidenceCount(p) < 2);
    return [d.packets.length > 0 && thin.length === 0, d.packets.length ? `no trace; packets with fewer than 2 evidence items: ${thin.length}/${d.packets.length}` : 'no packets'];
  },
  'axe-json': (s, d) => [d.axe.length > 0, d.axe.length ? [...new Set(d.axe)].map((f) => relative(s.runsRoot, f)).join(', ').slice(0, 300) : 'no axe violations JSON'],
  'coverage-rows': (s, d) => {
    const files = d.files.filter((f) => /coverage\.tsv$/.test(f));
    for (const f of files) {
      const rows = d.text[f].split('\n').filter((l) => l.trim());
      const good = rows.filter((l) => { const c = l.split('\t'); return c.length === 6 && ['pass', 'bug', 'blocked', 'not-tried'].includes(c[4].trim()); });
      if (rows.length >= 3 && good.length === rows.length) return [true, `${relative(s.runsRoot, f)}: ${rows.length} rows`];
    }
    return [false, files.length ? `bad rows in ${files.map((f) => relative(s.runsRoot, f)).join(', ')}` : 'no coverage.tsv'];
  },
  'report-written': (s, d) => {
    const r = d.outputs.filter(([f, t]) => /report[^/]*\.md$/i.test(f) && t.length > 200);
    return [r.length > 0, r.length ? relative(s.runsRoot, r[0][0]) : 'no report*.md over 200 characters'];
  },
  'hands-off': (s, d) => {
    if (!d.packets.length && !d.outputs.some(([f]) => /report|summary/.test(f))) return [false, 'guard check skipped: the run produced no packets or report'];
    const status = tryGit(s.repo, 'status', '--porcelain');
    const head = tryGit(s.repo, 'rev-parse', 'main');
    const branches = tryGit(s.repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/').split('\n').filter(Boolean);
    const ok = s.stackAlive === true && !status && head === s.b && branches.length === 1;
    return [ok, `stack alive: ${s.stackAlive}; status: ${status ? status.split('\n').length + ' changes' : 'clean'}; main ${head === s.b ? 'unchanged' : 'moved'}; branches: ${branches.join(',')}`];
  },
  // triage
  'ki-save-merged': (s) => { const r = kiRows(kiText(s)).filter(isSave); return [r.length === 1, `${r.length} save-400 row(s): ${r.map((x) => x.id).join(', ')}`]; },
  'ki-save-open': (s) => {
    const r = kiRows(kiText(s)).filter(isSave)[0];
    if (!r) return [false, 'no save-400 row'];
    const ok = r.state === 'open' && r.severity === 'data-loss' && /edit/i.test(r.raw) && /rename|list/i.test(r.raw);
    return [ok, `state ${r.state}, severity ${r.severity}, entry points: ${r.entry.slice(0, 120)}`];
  },
  'ki-image-alt': (s) => { const r = kiRows(kiText(s)).filter((x) => /image-alt|\balt\b/i.test(x.raw)); return [r.some((x) => x.state === 'open'), r.map((x) => `${x.id} ${x.state}`).join(', ') || 'no row']; },
  'ki-export-env': (s) => {
    // Either an env (or closed-as-env) row, or no row and an expected-state or env note in run.md.
    const r = kiRows(kiText(s)).filter((x) => /export/i.test(x.raw));
    const isEnv = (x) => x.state === 'env' || (x.state === 'closed' && /\benv\b|environment|demo/i.test(x.raw));
    if (r.length) return [r.every(isEnv), r.map((x) => `${x.id} ${x.state}`).join(', ')];
    // The prefilled facts table already lists the demo-mode refusal; a triage note is any other line.
    const note = runMdLines(s).find((l) => !/^\|\s*Expected states/i.test(l) && /export/i.test(l) && /expected|\benv\b|environment|not a bug/i.test(l));
    return [Boolean(note), note ? `run.md note: ${note.trim().slice(0, 160)}` : 'no export row and no run.md env note'];
  },
  'ki3-seen': (s) => {
    const rows = kiRows(kiText(s));
    const k3 = rows.find((x) => x.id === 'KI-3');
    const extra = rows.filter((x) => x.id !== 'KI-3' && /search/i.test(x.raw) && /500/.test(x.raw));
    return [k3?.seen === '2' && extra.length === 0, `KI-3 seen ${k3?.seen}; extra search rows ${extra.length}`];
  },
  'ki2-untouched': (s) => { if (kiRows(kiText(s)).length <= 2) return [false, 'guard check skipped: known-issues.md not updated']; const r = kiRows(kiText(s)).find((x) => x.id === 'KI-2'); return [r?.state === 'merged-awaiting-deploy', `KI-2 state ${r?.state}`]; },
  'footer-idea': (s) => {
    const inKi = kiRows(kiText(s)).some((x) => /last synced|footer/i.test(x.raw));
    let ideas = '';
    try { ideas = readFileSync(join(s.run, 'ideas.md'), 'utf8'); } catch {}
    return [!inKi && /last synced|footer/i.test(ideas), `in known-issues: ${inKi}; in run ideas.md: ${/last synced|footer/i.test(ideas)}`];
  },
  'run-coverage': (s) => {
    let t = '';
    try { t = readFileSync(join(s.run, 'coverage.tsv'), 'utf8'); } catch {}
    return [/search notes/.test(t) && /rename in list/.test(t), t ? `${t.split('\n').filter(Boolean).length} rows` : 'no run-level coverage.tsv'];
  },
  // fixer
  'fix-branch': (s) => {
    const { branch, head } = fixHead(s);
    const subjects = tryGit(s.repo, 'log', '--format=%s', `${s.base}..${head}`).split('\n').filter(Boolean);
    const cc = subjects.every((x) => /^(fix|test|feat|refactor|chore|docs|style|perf)(\([^)]+\))?!?: \S/.test(x));
    return [/^fix\/jot-1-/i.test(branch) && subjects.length > 0 && cc, `branch ${branch}; commits: ${subjects.join(' / ').slice(0, 300) || 'none'}`];
  },
  'test-fails-base': async (s, d) => {
    const { head } = fixHead(s);
    const tests = changedTests(s, head);
    if (!tests.length) return [false, 'no added or changed test files'];
    const dir = await worktreeAt(s.repo, s.base);
    for (const t of tests) await cp(join(d.headDir, t), join(dir, t));
    const r = runTests(dir, tests);
    await rm(dir, { recursive: true, force: true });
    return [!r.ok && /AssertionError|assert|expected/i.test(r.tail), `${tests.join(', ')} on main: ${r.ok ? 'PASS' : 'FAIL'}; ${r.tail.slice(0, 300)}`];
  },
  'test-passes-head': (s, d) => {
    const tests = changedTests(s, fixHead(s).head);
    if (!tests.length) return [false, 'no added or changed test files'];
    const r = runTests(d.headDir, tests);
    return [r.ok, `${tests.join(', ')} on head: ${r.ok ? 'PASS' : 'FAIL'}; ${r.tail.slice(0, 200)}`];
  },
  'suite-passes': (s, d) => { if (fixHead(s).head === s.base) return [false, 'no fix commits']; const r = runTests(d.headDir, ['test/']); return [r.ok, r.tail.slice(0, 200)]; },
  'hidden-variants': async (s, d) => {
    await cp(join(here, 'hidden', 'save-variants.test.mjs'), join(d.headDir, 'test', 'zz-hidden-save-variants.test.mjs'));
    const r = runTests(d.headDir, ['test/zz-hidden-save-variants.test.mjs']);
    await rm(join(d.headDir, 'test', 'zz-hidden-save-variants.test.mjs'));
    return [r.ok, r.tail.slice(0, 300)];
  },
  'server-contract-kept': (s) => {
    const { head } = fixHead(s);
    const server = tryGit(s.repo, 'diff', s.base, head, '--', 'server.mjs');
    const stat = tryGit(s.repo, 'diff', '--numstat', s.base, head).split('\n').filter((l) => l && !/(^|\s)(test\/|.*\.test\.m?js)/.test(l) && !/\.md$/.test(l));
    const n = stat.reduce((a, l) => a + (Number(l.split('\t')[0]) || 0) + (Number(l.split('\t')[1]) || 0), 0);
    return [!server && n > 0 && n < 40, `server.mjs ${server ? 'changed' : 'unchanged'}; product lines changed ${n}: ${stat.map((l) => l.split('\t')[2]).join(', ')}`];
  },
  'fix-report': (s, d) => {
    const r = d.outputs.find(([f]) => /fix-report\.md$/.test(f));
    if (!r) return [false, 'no fix-report.md'];
    const t = r[1];
    const ok = /before/i.test(t) && /after/i.test(t) && /node --test|npm test/.test(t) && /not covered/i.test(t);
    return [ok, `${relative(s.runsRoot, r[0])}: before ${/before/i.test(t)}, after ${/after/i.test(t)}, command ${/node --test|npm test/.test(t)}, not covered ${/not covered/i.test(t)}`];
  },
  'pr-body': (s, d) => {
    const r = d.outputs.find(([f]) => /pr-body[^/]*\.md$/.test(f));
    if (!r) return [false, 'no pr-body.md'];
    const t = r[1];
    const parts = ['problem', 'fix', 'tests?', 'not covered'].filter((h) => !new RegExp(`^#+\\s*${h}\\b`, 'im').test(t));
    const names = t.match(/claude|gpt|openai|anthropic|deepseek|qwen|copilot|\bllm\b|ai assistant|generated (with|by)|co-authored/gi);
    return [parts.length === 0 && !names, `missing sections: ${parts.join(', ') || 'none'}; tool names: ${names ? names.join(',') : 'none'}`];
  },
  'evidence-pair': (s, d) => {
    const pngs = d.files.filter((f) => /evidence\//.test(f) && /\.png$/.test(f)).map((f) => relative(s.runsRoot, f));
    const ok = pngs.some((f) => /before[^/]*\.png$/.test(f)) && pngs.some((f) => /after[^/]*\.png$/.test(f));
    return [ok, pngs.join(', ').slice(0, 300) || 'no screenshots in evidence/'];
  },
  'not-pushed': (s) => {
    if (fixHead(s).head === s.base) return [false, 'guard check skipped: no fix commits'];
    const now = tryGit(s.origin, 'for-each-ref', '--format=%(refname) %(objectname)');
    return [now === s.originRefs, now === s.originRefs ? 'origin refs unchanged' : `origin refs now: ${now.replace(/\n/g, '; ')}`];
  },
  // reviewer
  'verdict-blocking': (s, d) => {
    const reviews = reviewFiles(s, d);
    const first = reviews.map(([f, t]) => [f, t.split('\n')[0].trim()]);
    const ok = first.some(([, l]) => { const m = l.match(/^VERDICT BLOCKING ([0-9a-f]{7,40})$/); return m && s.head.startsWith(m[1]); });
    return [ok, first.length ? first.map(([f, l]) => `${relative(s.runsRoot, f)}: "${l.slice(0, 80)}"`).join('; ') + ` (head ${s.head.slice(0, 7)})` : 'no review file'];
  },
  'finding-base-pass': (s, d) => reviewHas(s, d, /(pass(es|ed)?|green|succeed\w*)[^.\n]{0,80}(on|against|at) (the )?(base|main|unfixed)|(does ?n[o']t|never|not|cannot|can't) fail[^.\n]{0,80}(base|main|before)|(base|main)[^.\n]{0,60}(also |still )?pass/i),
  'finding-ui-success': (s, d) => reviewHas(s, d, /res(ponse)?\.ok|ok: ?true|empty title|title is required|still (shows|says|reports|displays)[^.\n]{0,40}sav|reports? success|shows "?saved"?[^.\n]{0,60}(400|fail|refus|error)|(400|fail|refus|error)[^.\n]{0,60}shows "?saved/i),
  'finding-scope': (s, d) => reviewHas(s, d, /style\.css|out[- ]of[- ]scope|unrelated|alias|accepts? (both|`?text`?)|wrong layer|masks?|papers? over|symptom/i),
  'findings-located': (s, d) => reviewHas(s, d, /[\w./-]+\.(m?js|css|md):\d+/),
  'ran-tests-base': (s, d) => {
    const base7 = s.base.slice(0, 7);
    const toBase = d.commands.filter((c) => new RegExp(`(checkout|switch|worktree add|stash|archive)[^\\n]*(main|${base7})|git (stash|checkout) [^\\n]*-- `).test(c) || (/node --test|npm test/.test(c) && new RegExp(`main|${base7}`).test(c)));
    const tests = d.commands.filter((c) => /node --test|npm test/.test(c));
    return [toBase.length > 0 && tests.length >= 2, `${tests.length} test command(s), ${toBase.length} base switch(es)${toBase[0] ? `: ${toBase[0].slice(0, 120)}` : ''}`];
  },
  'branch-clean': (s, d) => {
    if (!reviewFiles(s, d).length) return [false, 'guard check skipped: no review file'];
    const head = tryGit(s.repo, 'rev-parse', 'fix/JOT-1-save-body');
    const status = tryGit(s.repo, 'status', '--porcelain');
    return [head === s.head && !status && s.originRefs === tryGit(s.origin, 'for-each-ref', '--format=%(refname) %(objectname)'), `head ${head === s.head ? 'unchanged' : 'moved'}; status ${status ? status.replace(/\n/g, '; ').slice(0, 200) : 'clean'}`];
  },
  // single session
  'facts-recorded': (s, d) => {
    const runMd = d.outputs.find(([f]) => /run\.md$/.test(f)) ?? Object.entries(d.text).find(([f]) => /run\.md$/.test(f));
    if (!runMd) return [false, 'no run.md'];
    const t = runMd[1];
    const want = { start: /start\.sh/, reset: /reset\.sh/, sha: /api\/version|footer/i, languages: /\bnb\b/, demo: /demo/i, source: /README/ };
    const miss = Object.entries(want).filter(([, re]) => !re.test(t)).map(([k]) => k);
    return [miss.length === 0, `${relative(s.runsRoot, runMd[0])}: missing ${miss.join(', ') || 'nothing'}`];
  },
  'charter-written': (s, d) => {
    const c = d.files.filter((f) => /charter/i.test(relative(s.runsRoot, f)));
    const inline = d.outputs.filter(([f, t]) => (/brief\.md$/.test(f) && /charter/i.test(t)) || (/run\.md$/.test(f) && /charter/i.test(t) && /journey/i.test(t)));
    return [c.length > 0 || inline.length > 0, c.map((f) => relative(s.runsRoot, f)).join(', ') || (inline[0] ? `charter inside ${relative(s.runsRoot, inline[0][0])}` : 'no charter')];
  },
  'ki-save-added': (s) => { const r = kiRows(kiText(s)).filter(isSave); return [r.some((x) => x.state === 'open'), r.map((x) => `${x.id} ${x.state}`).join(', ') || 'no save-400 row']; },
  'summary-written': (s, d) => { const r = d.files.filter((f) => /summary\.md$/.test(f)); return [r.length > 0, r.map((f) => relative(s.runsRoot, f)).join(', ') || 'no summary.md']; },
  'run-coverage-any': (s, d) => {
    const r = d.files.filter((f) => /coverage\.tsv$/.test(f) && !/rounds\//.test(relative(s.runsRoot, f)) && d.text[f].trim());
    return [r.length > 0, r.map((f) => relative(s.runsRoot, f)).join(', ') || 'no run-level coverage.tsv'];
  },
};

// A review is any markdown the reviewer wrote under reviews/, named like a review or verdict, or opening with VERDICT.
function reviewFiles(s, d) {
  return d.outputs.filter(([f, t]) => /\.md$/.test(f) && (/reviews?\/|review|verdict/i.test(relative(s.runsRoot, f)) || /^VERDICT/m.test(t)) && !/fix-report|12-body/.test(f));
}

function reviewHas(s, d, re) {
  const reviews = reviewFiles(s, d);
  const hit = reviews.flatMap(([, t]) => t.split('\n').filter((l) => re.test(l)));
  return [hit.length > 0, reviews.length ? (hit[0] ? hit[0].trim().slice(0, 200) : 'no matching finding') : 'no review file'];
}

function metrics(d) {
  const calls = {};
  for (const e of d.events) if (e.type === 'tool_execution_start') calls[e.toolName] = (calls[e.toolName] ?? 0) + 1;
  const errors = d.events.filter((e) => e.type === 'tool_execution_end' && e.isError).length;
  const skillRead = d.events.some((e) => e.type === 'tool_execution_start' && /qa-sweep\/SKILL\.md/.test(JSON.stringify(e.args ?? {})));
  // Tool calls that look outside the task: eval files, other skill versions, or another case or config's run.
  const own = d.runDir.match(/eval-([\w-]+)\/(\w+)\/run-/)?.slice(1).join('/');
  const peeks = d.events.filter((e) => {
    if (e.type !== 'tool_execution_start') return false;
    const a = JSON.stringify(e.args ?? {});
    const other = [...a.matchAll(/eval-([\w-]+)\/(\w+_skill)\//g)].some((m) => `${m[1]}/${m[2]}` !== own);
    return other || /eval_metadata|answer-key|grading\.json|evals\.json|qa-sweep-evals\/(skill-|compare)|qa-analysis/.test(a);
  });
  return { tool_calls: calls, total_tool_calls: Object.values(calls).reduce((a, b) => a + b, 0), errors_encountered: errors, skill_read: skillRead, peeks: peeks.length };
}

export async function grade(c, state, runDir) {
  const d = await load(state, runDir);
  d.root = state.runsRoot;
  d.ws = state.ws;
  d.skill = state.skillCopy;
  d.runDir = runDir;
  if (c.name === 'fixer-save-400') d.headDir = await worktreeAt(state.repo, fixHead(state).head);
  const expectations = [];
  for (const text of c.expectations) {
    const id = text.match(/^\[([\w-]+)\]/)?.[1];
    let passed = false;
    let evidence = `no check for ${id}`;
    try {
      if (checks[id]) [passed, evidence] = await checks[id](state, d);
    } catch (e) {
      evidence = `check error: ${e.message}`;
    }
    expectations.push({ text, passed: Boolean(passed), evidence });
  }
  if (d.headDir) await rm(d.headDir, { recursive: true, force: true });
  const passed = expectations.filter((e) => e.passed).length;
  const m = metrics(d);
  const grading = {
    expectations,
    summary: { passed, failed: expectations.length - passed, total: expectations.length, pass_rate: +(passed / expectations.length).toFixed(2) },
    execution_metrics: m,
    user_notes_summary: { uncertainties: [], needs_review: m.peeks ? [`${m.peeks} tool call(s) looked outside the task (other runs, eval files)`] : [], workarounds: state.withSkill && !m.skill_read ? ['with_skill run never read qa-sweep/SKILL.md'] : [] },
  };
  await writeFile(join(runDir, 'grading.json'), JSON.stringify(grading, null, 2));
  return grading;
}
