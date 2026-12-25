'use strict';

// Independent verifier for exported Last Good Save reports. No app imports.
function requireThat(condition, message) {
  if (!condition) throw new Error(message);
}

function fields(obj, names, label) {
  requireThat(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj, k)),
  'Missing or unexpected fields in ' + label);
}

function integer(value, min, max, label) {
  requireThat(Number.isInteger(value) && min <= value && value <= max, 'Invalid ' + label);
}

function derive(s) {
  fields(s, ['seconds', 'reserve', 'speed', 'setup', 'jobs'], 'scenario');
  integer(s.seconds, 60, 3600, 'window');
  integer(s.reserve, 0, s.seconds - 1, 'reserve');
  integer(s.speed, 1, 32768, 'speed');
  integer(s.setup, 0, 300, 'setup');
  requireThat(Array.isArray(s.jobs) && s.jobs.length <= 40, 'Expected at most 40 jobs');
  const jobs = new Map();
  const names = new Set();
  for (const j of s.jobs) {
    fields(j, ['id', 'gpus', 'age', 'gib', 'deadline', 'pin'], 'job');
    requireThat(typeof j.id === 'string' && j.id.length <= 64 && j.id.trim() &&
      [...j.id].length <= 32 && !jobs.has(j.id), 'Invalid or duplicate job ID');
    const name = j.id.normalize('NFKC');
    requireThat(name.trim() === name && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u.test(j.id)
      && !names.has(name), 'Ambiguous job ID');
    names.add(name);
    requireThat(typeof j.pin === 'boolean', 'Invalid pin');
    integer(j.gpus, 1, 1024, 'GPU count');
    integer(j.age, 1, 43200, 'age');
    integer(j.gib, 1, 65536, 'size');
    integer(j.deadline, 0, 3600, 'deadline');
    const available = s.seconds - s.reserve;
    jobs.set(j.id, {
      ...j,
      duration: s.setup + 1 + Math.floor((1024 * j.gib - 1) / s.speed),
      limit: j.deadline ? Math.min(available, j.deadline) : available,
      value: j.gpus * j.age,
    });
  }
  return jobs;
}

// All jobs are ready at zero. Inverted adjacent deadlines can be swapped
// without breaking either cutoff, so every feasible subset has a sorted run.
// Keep only pairs that improve value over every earlier finish. Later work
// cannot make a dominated pair preferable. At most 3601 pairs survive.
function optimum(jobs) {
  let frontier = [[0, 0]];
  for (const job of jobs.sort((a, b) => a.limit - b.limit)) {
    const options = new Map(job.pin ? [] : frontier);
    for (const [time, score] of frontier) {
      const finish = time + job.duration;
      if (finish > job.limit) break;
      options.set(finish, Math.max(options.get(finish) ?? 0, score + job.value));
    }
    frontier = [];
    for (const pair of [...options].sort((a, b) => a[0] - b[0])) {
      if (!frontier.length || pair[1] > frontier.at(-1)[1]) frontier.push(pair);
    }
    requireThat(frontier.length, 'Infeasible pinned jobs');
  }
  return frontier.at(-1);
}

function verify(report) {
  fields(report, ['format', 'scenario', 'plan'], 'report');
  requireThat(report.format === 'last-good-save/v1', 'Unsupported report format');
  const { scenario, plan } = report;
  const jobs = derive(scenario);
  fields(plan, ['ok', 'reason', 'queue', 'skipped', 'saved', 'total', 'used', 'available'], 'plan');
  requireThat(plan.ok === true && plan.reason === '', 'Expected a feasible plan');
  requireThat(Array.isArray(plan.queue) && Array.isArray(plan.skipped) &&
    plan.queue.length + plan.skipped.length === jobs.size, 'Wrong number of jobs');

  const available = scenario.seconds - scenario.reserve;
  const all = [...jobs.values()];
  const total = all.reduce((sum, j) => sum + j.value, 0);
  let used = 0;
  let saved = 0;
  for (const group of ['queue', 'skipped']) {
    for (const item of plan[group]) {
      const job = jobs.get(item?.id);
      requireThat(job, 'Unknown or repeated job');
      jobs.delete(job.id);
      let expected = job;
      if (group === 'queue') {
        const start = used;
        used += job.duration;
        saved += job.value;
        requireThat(used <= job.limit, 'Checkpoint misses its cutoff');
        expected = { ...job, start, end: used };
      } else {
        requireThat(!job.pin, 'Skipped a pinned job');
      }
      fields(item, Object.keys(expected), group);
      for (const key of Object.keys(expected)) {
        requireThat(item[key] === expected[key], 'Incorrect ' + group + ' field ' + key);
      }
    }
  }
  requireThat(plan.total === total && plan.saved === saved && plan.used === used &&
    plan.available === available, 'Incorrect plan totals');
  const [shortest, maximum] = optimum(all);
  requireThat(saved === maximum, 'A higher-value schedule exists');
  requireThat(used === shortest, 'A shorter schedule has the same value');
  return { saved, total, used, available };
}

module.exports = verify;

if (require.main === module) {
  const fs = require('node:fs');
  try {
    requireThat(process.argv.length === 3, 'Usage: node check.js filename.json');
    const path = process.argv[2];
    const file = fs.statSync(path);
    requireThat(file.isFile() && file.size <= 256 * 1024, 'Expected a regular JSON file up to 256 KiB');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(path));
    const { saved, total, used, available } = verify(JSON.parse(text));
    console.log(`Verified optimal plan. Saved ${saved}/${total} GPU-minutes in ${used}/${available} seconds.`);
  } catch (error) {
    console.error('Verification failed. ' + (error instanceof SyntaxError ? 'Invalid JSON' : error.message));
    process.exitCode = 1;
  }
}
