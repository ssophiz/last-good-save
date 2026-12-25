'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const verify = require('../check.js');
const { plan, firstFit } = require('../src/planner.js');

function job(id, fields = {}) {
  return { id, gpus: 2, age: 7, gib: 3, deadline: 0, pin: false, ...fields };
}

function report(jobs, settings = {}, schedule = plan) {
  const scenario = { seconds: 60, reserve: 50, speed: 1536, setup: 1, jobs, ...settings };
  return { format: 'last-good-save/v1', scenario, plan: schedule(scenario) };
}

function sample() {
  return report([
    job('long', { gib: 9, age: 31 }),
    job('must', { deadline: 3, pin: true }),
    job('extra', { age: 30 }),
  ]);
}

test('verifies a complete export without modifying it, including a pinned exact cutoff', () => {
  const data = sample();
  const before = structuredClone(data);
  assert.deepEqual(verify(data), { used: 10, available: 10, saved: 76, total: 136 });
  assert.deepEqual(data, before);
  assert.deepEqual(verify(report([])), { used: 0, available: 10, saved: 0, total: 0 });
  verify(report([job('too large', { gib: 65536 })], { speed: 1, setup: 300 }));
});

test('accepts equally good alternatives, including different queue order', () => {
  const data = report([job('a'), job('b'), job('c')], { reserve: 54 });
  const [first, second] = data.plan.queue;
  const [other] = data.plan.skipped;
  [first.id, other.id, second.id] = [other.id, second.id, first.id];
  assert.equal(verify(data).saved, 28);
});

test('rejects feasible but suboptimal schedules, including a longer tie', () => {
  const greedy = report([job('large', { gib: 12 }), job('a'), job('b')], {}, firstFit);
  assert.throws(() => verify(greedy), /higher-value/);
  const tie = report([job('slow', { gib: 12 }), job('fast')], {}, firstFit);
  assert.throws(() => verify(tie), /shorter/);
});

test('checks infeasible pins, mandatory inclusion and missed cutoffs', () => {
  const bad = report([job('p', { pin: true, deadline: 1 })]);
  assert.throws(() => verify(bad), /feasible/);
  const skip = sample();
  skip.scenario.jobs[2].pin = skip.plan.skipped[0].pin = true;
  assert.throws(() => verify(skip), /pinned/);
  const late = sample();
  late.scenario.jobs[0].deadline = late.plan.queue[1].deadline = late.plan.queue[1].limit = 9;
  assert.throws(() => verify(late), /cutoff/);
});

test('detects corruption in either partition, job identity, timings and summary', () => {
  const { plan: good } = sample();
  for (const group of ['queue', 'skipped']) {
    for (const key of Object.keys(good[group][0])) {
      const data = sample();
      const row = data.plan[group][0];
      row[key] = typeof row[key] === 'number' ? row[key] + 1 : null;
      assert.throws(() => verify(data), undefined, group + '.' + key);
    }
  }
  for (const field of ['saved', 'total', 'used', 'available']) {
    const data = sample();
    data.plan[field]++;
    assert.throws(() => verify(data), /totals/);
  }
  const duplicate = sample();
  duplicate.plan.skipped[0].id = duplicate.plan.queue[0].id;
  assert.throws(() => verify(duplicate), /repeated/);
  const missing = sample();
  missing.plan.skipped.pop();
  assert.throws(() => verify(missing), /number/);
});

test('rejects malformed exports and invalid scenario fields before trusting a plan', () => {
  for (const mutate of [
    r => { r.format = 'last-good-save/v2'; },
    r => { r.plan.reason = true; },
    r => { r.plan.ok = 1; },
    r => { r.scenario.reserve = 60; },
    r => { r.scenario.seconds = 3601; },
    r => { r.scenario.speed = '1536'; },
    r => { r.scenario.setup = 0.5; },
    r => { r.scenario.jobs = Array(41).fill(null); },
    r => { r.scenario.jobs[0].gpus = 0; },
    r => { r.scenario.jobs[0].age = 43201; },
    r => { r.scenario.jobs[0].gib = Infinity; },
    r => { r.scenario.jobs[0].deadline = -1; },
    r => { r.scenario.jobs[0].pin = 0; },
    r => { r.scenario.jobs[0].id = 'must'; },
    r => { r.scenario.jobs[0].id = ' '; },
    r => { r.scenario.jobs[0].id = 'x'.repeat(33); },
    r => { r.plan.queue[0].unexpected = 42; },
  ]) {
    const data = sample();
    mutate(data);
    assert.throws(() => verify(data));
  }
  for (const malformed of [null, false, [], {}, '']) assert.throws(() => verify(malformed));
});

test('frontier agrees with planner for varied deadlines, pinned sets and capacities', () => {
  for (let mask = 0; mask < 64; mask++) {
    const jobs = Array.from({ length: 6 }, (_, i) => job('작업 ' + i, {
      pin: Boolean(mask & (1 << i)), age: 9 - i, gib: i + 1, deadline: [6, 0, 7, 10, 0, 16][i],
    }));
    for (const reserve of [38, 45, 54]) {
      const data = report(jobs, { reserve });
      if (data.plan.ok) verify(data);
      else assert.throws(() => verify(data));
    }
  }
  const many = Array.from({ length: 40 }, (_, i) => job(String(i), {
    age: 43200, gpus: 1024, gib: 3 ** (i % 10), pin: i === 0,
  }));
  verify(report(many, { seconds: 3600, speed: 32768, reserve: 0 }));
});

test('CLI exits nonzero for missing arguments and malformed JSON', () => {
  for (const args of [[], [__filename]]) {
    const child = spawnSync(process.execPath, [require.resolve('../check.js'), ...args], {
      encoding: 'utf8', timeout: 5000,
    });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /Verification failed/);
  }
});
