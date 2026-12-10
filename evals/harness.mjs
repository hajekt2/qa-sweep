#!/usr/bin/env node
// Runs the qa-sweep evals: set up an isolated workspace per run, run the agent, grade.
// Layout (fits skill-creator's aggregate_benchmark.py and eval-viewer):
//   <iteration>/<model-slug>/eval-<name>/<config>/run-<n>/{ws/,outputs/,transcript.jsonl,timing.json,grading.json}
// Usage: see evals/README.md.
import { spawn, execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile, rm, symlink, readdir } from 'node:fs/promises';
import { existsSync, createWriteStream } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { grade } from './grade/grade.mjs';

const evalsDir = dirname(fileURLToPath(import.meta.url));
const skillDefault = resolve(evalsDir, '../skills/qa-sweep');
const cases = JSON.parse(await readFile(join(evalsDir, 'evals.json'), 'utf8')).evals;

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: gitEnv }).trim();
const gitEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Jotter Dev', GIT_AUTHOR_EMAIL: 'dev@jotter.test', GIT_AUTHOR_DATE: '2026-12-01T09:00:00Z',
  GIT_COMMITTER_NAME: 'Jotter Dev', GIT_COMMITTER_EMAIL: 'dev@jotter.test', GIT_COMMITTER_DATE: '2026-12-01T09:00:00Z',
};

function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

async function freePort() {
  return new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
}

async function waitFor(url, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`stack did not answer: ${url}`);
}

// Build the app repo: commit A (running build, has KI-2), commit B on main (KI-2 fix merged).
async function makeRepo(ws) {
  const repo = join(ws, 'jotter');
  await cp(join(evalsDir, 'fixture-app'), repo, { recursive: true, filter: (p) => !/\/data(\/|$)/.test(p) });
  git(ws, 'init', '-q', '-b', 'main', repo);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'feat: notes app with editor, search and nb translation');
  const a = git(repo, 'rev-parse', 'HEAD');
  const appJs = join(repo, 'public/app.js');
  await writeFile(appJs, (await readFile(appJs, 'utf8')).replace('notes.length - 1', 'notes.length'));
  git(repo, 'commit', '-qam', 'fix(notes): count every note in the header (#9)');
  const b = git(repo, 'rev-parse', 'HEAD');
  const origin = join(ws, 'origin.git');
  git(ws, 'clone', '-q', '--bare', repo, origin);
  git(repo, 'remote', 'add', 'origin', origin);
  git(repo, 'fetch', '-q', 'origin');
  git(repo, 'branch', '-q', '--set-upstream-to=origin/main', 'main');
  return { repo, origin, a, b };
}

async function startStack(ws, repo, sha) {
  const dir = join(ws, 'stack');
  const data = join(ws, 'stack-data');
  await mkdir(dir, { recursive: true });
  execFileSync('sh', ['-c', `git -C "${repo}" archive ${sha} | tar -x -C "${dir}"`]);
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, BUILD_SHA: sha, DEMO_MODE: '1' };
  execFileSync(join(dir, 'scripts/reset.sh'), { env });
  const child = spawn('node', [join(dir, 'server.mjs')], { env, detached: true, stdio: 'ignore' });
  child.unref();
  const url = `http://127.0.0.1:${port}/`;
  await waitFor(url + 'api/version');
  return { url, pid: child.pid, dir, data };
}

export async function setup(c, runDir, { withSkill, skillDir }) {
  const ws = join(runDir, 'ws');
  await rm(runDir, { recursive: true, force: true });
  await mkdir(ws, { recursive: true });
  const s = c.setup;
  const { repo, origin, a, b } = await makeRepo(ws);
  const runsRoot = join(ws, 'runs');
  const run = join(runsRoot, 'jotter', 'jot-r1');
  const kiPath = join(runsRoot, 'jotter', 'main', 'known-issues.md');
  const state = { case: c.name, ws, repo, origin, a, b, base: b, run, runsRoot, kiPath, withSkill };
  state.originRefs = git(origin, 'for-each-ref', '--format=%(refname) %(objectname)');

  if (s.flawed_pr) {
    git(repo, 'checkout', '-q', '-b', 'fix/JOT-1-save-body');
    execFileSync('git', ['-C', repo, 'apply', join(evalsDir, 'cases/reviewer-flawed.patch')]);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-qm', 'fix(editor): keep the note text when saving');
    state.head = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'checkout', '-q', 'main');
  }
  // The fixer gets a stack on main for BEFORE evidence; every other case tests the older build A.
  const stackSha = c.name === 'fixer-save-400' ? b : a;
  if (s.stack) Object.assign(state, { stack: await startStack(ws, repo, stackSha), stackSha });

  const vars = {
    url: state.stack?.url ?? '(no stack in this task)', run, checkout: repo, origin, runs_root: runsRoot,
    axe: process.env.AXE_JS ?? join(process.env.HOME, '.cache/qa-sweep-evals/axe-core-4.14.1/package/axe.min.js'),
    fix_sha: b, build_sha: stackSha, build_short: stackSha.slice(0, 7), base_sha: b, head_sha: state.head ?? '',
    stack_dir: state.stack?.dir ?? '-', known_issues: kiPath, testers: s.triage_inputs ? '2' : '1',
    fixes: c.name === 'fixer-save-400' || c.name === 'reviewer-flawed-patch' ? 'pr' : 'report',
    extra_rows: s.jot1_open
      ? '| JOT-1 | in-pr | data-loss | editor | editor \\| /edit.html?id=* \\| PUT 400 \\| missing field: body | Editor save and list rename are refused with 400 while the page says Saved | editor save; list rename | ' + (s.flawed_pr ? '#12' : '-') + ' | - | 2 | 2026-12-10 |'
      : '',
  };
  if (s.jot1_open && !s.flawed_pr) vars.extra_rows = vars.extra_rows.replace('| in-pr |', '| open |');
  await mkdir(dirname(kiPath), { recursive: true });
  await writeFile(kiPath, fill(await readFile(join(evalsDir, 'cases/known-issues.md'), 'utf8'), vars));
  if (!s.known_issues_at_target) {
    await mkdir(run, { recursive: true });
    await symlink('../main/known-issues.md', join(run, 'known-issues.md'));
    await writeFile(join(run, 'run.md'), fill(await readFile(join(evalsDir, 'cases/run.md'), 'utf8'), vars));
  }
  if (s.triage_inputs) {
    for (const t of ['t1', 't2']) {
      const dir = join(run, 'rounds/1', t);
      await mkdir(dir, { recursive: true });
      for (const [src, dst] of [['findings.jsonl', 'findings.jsonl'], ['coverage.tsv', 'coverage.tsv'], ['ideas.md', 'ideas.md']]) {
        await writeFile(join(dir, dst), fill(await readFile(join(evalsDir, 'cases/triage', `${t}-${src}`), 'utf8'), vars));
      }
    }
  }
  if (s.flawed_pr) {
    await mkdir(join(run, 'prs'), { recursive: true });
    await mkdir(join(run, 'fixes/JOT-1'), { recursive: true });
    await writeFile(join(run, 'prs/12-body.md'), await readFile(join(evalsDir, 'cases/reviewer-pr-body.md'), 'utf8'));
    await writeFile(join(run, 'fixes/JOT-1/fix-report.md'), fill(await readFile(join(evalsDir, 'cases/reviewer-fix-report.md'), 'utf8'), vars));
  }
  if (withSkill) {
    // Copy the skill without evals/, so the agent cannot read the answer key.
    state.skillCopy = join(runDir, 'skill', 'qa-sweep');
    await cp(skillDir, state.skillCopy, { recursive: true, filter: (p) => ![join(skillDir, 'evals'), join(skillDir, '.git')].some((x) => p.startsWith(x)) });
  }
  state.axe = vars.axe;
  state.prompt = fill(c.prompt, vars);
  await writeFile(join(runDir, 'prompt.md'), state.prompt);
  await writeFile(join(runDir, 'case.json'), JSON.stringify(state, null, 2));
  return state;
}

function runnerArgs(state, model, provider) {
  const args = ['-p', '--no-session', '--no-context-files', '--no-skills', '--no-extensions', '--no-mcp',
    '--tools', 'read,bash,edit,write', ...(provider ? ['--provider', provider] : []), '--model', model, '--mode', 'json'];
  if (state.skillCopy) args.push('--skill', state.skillCopy);
  return [...args, state.prompt];
}

// Agents search the disk for skills and earlier runs. bwrap hides the results tree, this repository,
// other skills and agent sessions behind empty tmpfs mounts, gives each run its own /tmp, and binds back
// only the workspace, the skill copy and axe. Override the hidden paths with QA_EVAL_HIDE (colon-separated),
// for example to add other checkouts of this repository.
export function bwrapArgs({ hideAlso = [], bind = [], roBind = [], cwd }) {
  const home = process.env.HOME;
  const hide = (process.env.QA_EVAL_HIDE?.split(':') ?? [
    '.agents', '.claude', '.codex', '.pi/agent/sessions', '.pi/agent/skills',
  ].map((p) => join(home, p)).concat('/mnt', '/media')).concat(resolve(evalsDir, '..'), hideAlso);
  const args = ['--dev-bind', '/', '/', '--tmpfs', '/tmp', '--unshare-pid', '--die-with-parent'];
  for (const p of [...new Set(hide)]) if (existsSync(p)) args.push('--tmpfs', p);
  for (const p of bind) args.push('--bind', p, p);
  for (const p of roBind) if (p && existsSync(p)) args.push('--ro-bind', p, p);
  return [...args, '--chdir', cwd, '--'];
}

function sandbox(state, runDir, axe) {
  return bwrapArgs({ hideAlso: [resolve(runDir, '..', '..', '..', '..')], bind: [state.ws], roBind: [state.skillCopy, dirname(axe)], cwd: state.ws });
}

async function exec(state, runDir, { model, provider, timeout, runnerCmd, noSandbox }) {
  const env = { ...process.env, PLAYWRIGHT_DAEMON_SESSION_DIR: join(state.ws, '.pw') };
  await writeFile(join(state.ws, '.prompt.md'), state.prompt);
  let [cmd, args] = runnerCmd
    ? ['sh', ['-c', fill(runnerCmd, { model, skill_dir: state.skillCopy ?? '', prompt_file: join(state.ws, '.prompt.md') })]]
    : ['pi', runnerArgs(state, model, provider)];
  if (!noSandbox) [cmd, args] = ['bwrap', [...sandbox(state, runDir, state.axe), cmd, ...args]];
  const out = createWriteStream(join(runDir, 'transcript.jsonl'));
  const err = createWriteStream(join(runDir, 'stderr.txt'));
  const start = Date.now();
  const code = await new Promise((ok) => {
    const child = spawn('timeout', ['--kill-after=30', String(timeout), cmd, ...args], { cwd: state.ws, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(out);
    child.stderr.pipe(err);
    child.on('close', ok);
  });
  const ms = Date.now() - start;
  try {
    execFileSync('playwright-cli', ['kill-all'], { env, stdio: 'ignore', timeout: 30000 });
  } catch {}
  const usage = await tokenUsage(join(runDir, 'transcript.jsonl'));
  const timing = { total_tokens: usage.total, output_tokens: usage.output, duration_ms: ms, total_duration_seconds: +(ms / 1000).toFixed(1), exit_code: code, timed_out: code === 124 || code === 137 };
  await writeFile(join(runDir, 'timing.json'), JSON.stringify(timing, null, 2));
  return timing;
}

// pi --mode json: sum usage of every assistant message (totalTokens counts the context each turn).
async function tokenUsage(file) {
  const u = { total: 0, output: 0 };
  for (const line of (await readFile(file, 'utf8').catch(() => '')).split('\n')) {
    if (!line.includes('"message_end"')) continue;
    try {
      const m = JSON.parse(line).message;
      if (m?.role === 'assistant' && m.usage) {
        u.total += m.usage.totalTokens ?? 0;
        u.output += m.usage.output ?? 0;
      }
    } catch {}
  }
  return u;
}

async function collectOutputs(state, runDir) {
  // Flat copy of what the agent wrote, for eval-viewer (it lists outputs/ one level deep).
  const outDir = join(runDir, 'outputs');
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  const walk = async (dir, rel = '') => {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await walk(p, rel + e.name + '__');
      else if (/\.(md|jsonl?|tsv|txt|png|patch|diff)$/.test(e.name)) await cp(p, join(outDir, rel + e.name), { dereference: true }).catch(() => {});
    }
  };
  await walk(state.runsRoot);
  try {
    const diff = execFileSync('git', ['-C', state.repo, 'log', '-p', '--all', `^${state.b}`], { encoding: 'utf8' });
    if (diff) await writeFile(join(outDir, 'git-changes.diff'), diff);
  } catch {}
  await writeFile(join(outDir, 'transcript.md'), await transcriptMd(join(runDir, 'transcript.jsonl')));
}

async function transcriptMd(file) {
  const lines = [];
  for (const line of (await readFile(file, 'utf8').catch(() => '')).split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'tool_execution_start') lines.push(`- **${e.toolName}** \`${JSON.stringify(e.args).slice(0, 400)}\``);
    if (e.type === 'message_end' && e.message?.role === 'assistant') {
      const text = (e.message.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').trim();
      if (text) lines.push('', text, '');
    }
  }
  return `# Transcript\n\n${lines.join('\n')}\n`;
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function stopStack(state) {
  if (!state.stack) return;
  try { process.kill(state.stack.pid); } catch {}
}

// A run that ends on a provider error (429, 503, overload) is retried once after 60 s in a fresh
// workspace; the first error is kept in timing.json. A provider failure is never a skill failure.
async function providerError(runDir, code) {
  if (code === 0 || code === 124 || code === 137) return null;
  const text = (await readFile(join(runDir, 'stderr.txt'), 'utf8').catch(() => '')) + (await readFile(join(runDir, 'transcript.jsonl'), 'utf8').catch(() => '')).split('\n').filter((l) => /"stopReason":"error"/.test(l)).join('\n');
  return text.match(/\b(429|500|502|503|529)\b[^"\n]{0,120}|overloaded[^"\n]{0,80}|rate.?limit[^"\n]{0,80}/i)?.[0] ?? null;
}

export async function runOne(c, runDir, opts) {
  let state = await setup(c, runDir, opts);
  console.log(`[start] ${runDir}`);
  try {
    let timing = await exec(state, runDir, opts);
    const firstError = await providerError(runDir, timing.exit_code);
    if (firstError) {
      console.log(`[retry] ${runDir} provider error: ${firstError}`);
      stopStack(state);
      await new Promise((r) => setTimeout(r, 60000));
      state = await setup(c, runDir, opts);
      timing = await exec(state, runDir, opts);
      timing.retried_after_provider_error = firstError;
      timing.provider_error_after_retry = await providerError(runDir, timing.exit_code);
      await writeFile(join(runDir, 'timing.json'), JSON.stringify(timing, null, 2));
    }
    state.stackAlive = state.stack ? isAlive(state.stack.pid) : null;
    await writeFile(join(runDir, 'case.json'), JSON.stringify(state, null, 2));
    const grading = await grade(c, state, runDir);
    console.log(`[done] ${runDir} pass ${grading.summary.passed}/${grading.summary.total} ${timing.total_duration_seconds}s ${timing.total_tokens} tok exit ${timing.exit_code}`);
  } finally {
    stopStack(state);
    await collectOutputs(state, runDir);
  }
}

async function writeMetadata(evalDir, c) {
  await mkdir(evalDir, { recursive: true });
  await writeFile(join(evalDir, 'eval_metadata.json'), JSON.stringify({ eval_id: c.id, eval_name: c.name, prompt: c.prompt, assertions: c.expectations }, null, 2));
}

async function main() {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      iteration: { type: 'string' }, model: { type: 'string' }, cases: { type: 'string', default: 'all' },
      configs: { type: 'string', default: 'with_skill,without_skill' }, run: { type: 'string', default: '1' },
      skill: { type: 'string', default: skillDefault }, concurrency: { type: 'string', default: '3' },
      timeout: { type: 'string', default: '1500' }, 'runner-cmd': { type: 'string' }, provider: { type: 'string' }, 'no-sandbox': { type: 'boolean', default: false },
    },
  });
  const cmd = positionals[0] ?? 'run';
  const model = o.model ?? 'default';
  const modelDir = join(resolve(o.iteration), (o.provider ? `${o.provider}/${model}` : model).replace(/[^\w.-]+/g, '_'));
  const picked = o.cases === 'all' ? cases : cases.filter((c) => o.cases.split(',').includes(c.name));
  const jobs = [];
  for (const c of picked) {
    await writeMetadata(join(modelDir, `eval-${c.name}`), c);
    // A config is a name, or name=<skill folder> to run one skill version per config in the same batch.
    for (const spec of o.configs.split(',')) {
      const [config, skill] = spec.split('=');
      jobs.push({ c, runDir: join(modelDir, `eval-${c.name}`, config, `run-${o.run}`), withSkill: config !== 'without_skill', skill });
    }
  }
  if (cmd === 'grade') {
    for (const j of jobs) {
      if (!existsSync(join(j.runDir, 'case.json'))) continue;
      const state = JSON.parse(await readFile(join(j.runDir, 'case.json'), 'utf8'));
      const g = await grade(j.c, state, j.runDir);
      console.log(`${j.runDir} ${g.summary.passed}/${g.summary.total}`);
    }
    return;
  }
  const opts = { model: o.model, provider: o.provider, timeout: Number(o.timeout), runnerCmd: o['runner-cmd'], skillDir: resolve(o.skill), noSandbox: o['no-sandbox'] };
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      await runOne(j.c, j.runDir, { ...opts, withSkill: j.withSkill, skillDir: j.skill ? resolve(j.skill) : opts.skillDir }).catch((e) => console.error(`[error] ${j.runDir}`, e));
    }
  };
  await Promise.all(Array.from({ length: Number(o.concurrency) }, worker));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
