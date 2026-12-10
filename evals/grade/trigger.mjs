#!/usr/bin/env node
// Trigger eval for the skill description with pi (skill-creator's run_eval.py needs `claude -p`).
// Each query runs in the eval sandbox, in an empty folder, with every tool and qa-sweep listed among the
// skills in --distractors (a folder of skill folders; none by default). It triggers when the agent reads qa-sweep/SKILL.md within its first
// --calls tool calls; the run stops there. Output has run_eval.py's JSON shape.
// node grade/trigger.mjs --model <m> [--provider <p>] --out <file> [--skill <dir>] [--distractors <dir>] [--runs 1] [--concurrency 3]
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdtemp, cp, mkdir, readdir } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { bwrapArgs } from '../harness.mjs';

const evalsDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: o } = parseArgs({
  options: {
    model: { type: 'string' }, provider: { type: 'string' }, out: { type: 'string' }, skill: { type: 'string', default: resolve(evalsDir, '../skills/qa-sweep') },
    runs: { type: 'string', default: '1' }, concurrency: { type: 'string', default: '3' }, timeout: { type: 'string', default: '300' },
    calls: { type: 'string', default: '5' }, distractors: { type: 'string' }, threshold: { type: 'string', default: '0.5' },
  },
});
const set = JSON.parse(await readFile(join(evalsDir, 'trigger-evals.json'), 'utf8'));
// Skills live outside /tmp, which the sandbox replaces with an empty tmpfs.
const work = await mkdtemp(join(process.env.HOME, '.cache', 'qa-sweep-trigger-'));
await cp(o.skill, join(work, 'skills', 'qa-sweep'), { recursive: true, filter: (p) => ![join(o.skill, 'evals'), join(o.skill, '.git')].some((x) => p.startsWith(x)) });
const distractors = o.distractors ? (await readdir(o.distractors)).filter((n) => n !== 'qa-sweep' && !n.includes('.')) : [];
for (const n of distractors) await cp(join(o.distractors, n), join(work, 'skills', n), { recursive: true });
const description = (await readFile(join(work, 'skills/qa-sweep/SKILL.md'), 'utf8')).match(/^description: (.*)$/m)?.[1];
const hit = /"toolName":"read"[^\n]*qa-sweep\/SKILL\.md/;

async function once(query, n) {
  const cwd = join(work, `cwd-${n}`);
  await mkdir(cwd);
  const skills = ['qa-sweep', ...distractors].flatMap((s) => ['--skill', join(work, 'skills', s)]);
  const pi = ['pi', '-p', '--no-session', '--no-context-files', '--no-skills', '--no-extensions', '--no-mcp', '--tools', 'read,bash,edit,write',
    ...(o.provider ? ['--provider', o.provider] : []), '--model', o.model, '--mode', 'json', ...skills, query];
  const args = [...bwrapArgs({ bind: [work], cwd }), ...pi];
  return new Promise((ok) => {
    let out = '';
    const child = spawn('timeout', [o.timeout, 'bwrap', ...args], { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', (b) => {
      out += b;
      if (hit.test(out) || (out.match(/"type":"tool_execution_start"/g) ?? []).length > Number(o.calls)) child.kill();
    });
    child.on('close', () => ok(hit.test(out.split('\n').filter((l) => l.includes('tool_execution_start')).slice(0, Number(o.calls)).join('\n'))));
  });
}

const jobs = set.flatMap((item, i) => Array.from({ length: Number(o.runs) }, () => i));
const hits = set.map(() => []);
let next = 0;
await Promise.all(Array.from({ length: Number(o.concurrency) }, async () => {
  while (next < jobs.length) {
    const n = next++;
    const i = jobs[n];
    hits[i].push(await once(set[i].query, n));
    process.stderr.write(`${hits[i].at(-1) ? 'T' : '.'}`);
  }
}));
const results = set.map((item, i) => {
  const rate = hits[i].filter(Boolean).length / hits[i].length;
  return { query: item.query, should_trigger: item.should_trigger, trigger_rate: rate, triggers: hits[i].filter(Boolean).length, runs: hits[i].length, pass: item.should_trigger ? rate >= Number(o.threshold) : rate < Number(o.threshold) };
});
const passed = results.filter((r) => r.pass).length;
const report = { skill_name: 'qa-sweep', model: o.provider ? `${o.provider}/${o.model}` : o.model, description, distractors, results, summary: { total: results.length, passed, failed: results.length - passed } };
await writeFile(o.out, JSON.stringify(report, null, 2));
console.log(`\n${report.model}: ${passed}/${results.length} pass`);
