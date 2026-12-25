'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const SavePlan = require('../src/planner.js');

const job = (id, fields = {}) => ({
  id, gpus: 1, age: 1, gib: 1, deadline: 0, pin: false, ...fields,
});
const input = (jobs = [], fields = {}) => ({
  seconds: 60, reserve: 0, speed: 1024, setup: 0, jobs, ...fields,
});

function details(s, j) {
  const available = s.seconds - s.reserve;
  const whole = Math.floor((j.gib * 1024 - 1) / s.speed) + 1;
  return {
    ...j,
    duration: s.setup + whole,
    limit: j.deadline > 0 && j.deadline < available ? j.deadline : available,
    value: j.age * j.gpus,
  };
}

// No sorting or dynamic programming. Visit every feasible ordered subset,
// including the option to stop at each prefix where all pins are present.
function brute(s) {
  const jobs = s.jobs.map(j => details(s, j));
  let best = null;
  function visit(used, saved, mask, outstanding) {
    if (!outstanding && (!best || saved > best.saved ||
        (saved === best.saved && used < best.used))) {
      best = { saved, used };
    }
    jobs.forEach((j, i) => {
      const bit = 1 << i;
      if (mask & bit || used + j.duration > j.limit) return;
      visit(used + j.duration, saved + j.value, mask | bit, outstanding & ~bit);
    });
  }
  assert.ok(jobs.length <= 8, 'exhaustive oracle is for small cases');
  visit(0, 0, 0, jobs.reduce((m, j, i) => j.pin ? m | (1 << i) : m, 0));
  return best;
}

// Reconstruct every field from the input and a single sequential clock.
function checkResult(s, result, score) {
  const all = new Map(s.jobs.map(j => [j.id, details(s, j)]));
  assert.equal(result.ok, score !== null);
  assert.equal(typeof result.reason, 'string');
  assert.ok(Array.isArray(result.queue) && Array.isArray(result.skipped));
  assert.equal(result.available, s.seconds - s.reserve);
  assert.equal(result.total, s.jobs.reduce((sum, j) => sum + j.gpus * j.age, 0));
  if (score === null) {
    assert.ok(result.reason.trim());
    assert.deepEqual(result.queue, []);
  }
  let clock = 0;
  let saved = 0;
  for (const item of result.queue) {
    const expected = all.get(item.id);
    assert.ok(expected, 'unknown or repeated queued id');
    const end = clock + expected.duration;
    assert.deepEqual(item, { ...expected, start: clock, end });
    assert.ok(end <= expected.limit, 'late checkpoint');
    clock = end;
    saved += expected.value;
    all.delete(item.id);
  }
  for (const item of result.skipped) {
    const expected = all.get(item.id);
    assert.ok(expected, 'unknown, repeated or also queued skipped id');
    assert.deepEqual(item, expected);
    if (result.ok) assert.equal(expected.pin, false, 'skipped a required checkpoint');
    all.delete(item.id);
  }
  assert.equal(all.size, 0, 'job missing from output');
  assert.equal(result.used, clock);
  assert.equal(result.saved, saved);
  assert.deepEqual({ saved, used: clock }, score || { saved: 0, used: 0 });
}

function compare(s) {
  const original = structuredClone(s);
  const best = brute(original);
  const result = SavePlan.plan(s);
  assert.deepEqual(s, original);
  checkResult(original, result, best);
  assert.deepEqual(SavePlan.plan(structuredClone(original)), result, 'non-deterministic plan');
  if (!s.jobs.some(j => j.pin)) {
    const ids = [];
    let saved = 0;
    let used = 0;
    for (const j of original.jobs) {
      const { duration, limit, value } = details(original, j);
      if (duration + used > limit) continue;
      used += duration;
      saved += value;
      ids.push(j.id);
    }
    const baseline = SavePlan.firstFit(s);
    assert.deepEqual(s, original);
    assert.deepEqual(baseline.queue.map(j => j.id), ids);
    checkResult(original, baseline, { used, saved });
  }
  return result;
}

test('empty window contents, one usable second, and no optional jobs that fit', () => {
  compare(input());
  compare(input([job('single tick')], { reserve: 59, speed: 32768 }));
  compare(input([job('too slow')], { reserve: 59, speed: 1023 }));
});

test('round each transfer up and charge setup each time, including the first', () => {
  const s = input([job('a', { gib: 2, deadline: 4 }), job('b', { gib: 2, deadline: 9 }),
    job('c', { deadline: 3600, gib: 2 })], { speed: 1536, setup: 2, reserve: 52 });
  const result = compare(s);
  assert.equal(result.used, 8);
  assert.equal(result.queue.length, 2);
  assert.ok(result.queue.every(j => j.duration === 4));
  const late = compare(input([job('late', { gib: 2, deadline: 3 })], { speed: 1536, setup: 2 }));
  assert.equal(late.saved, 0);
});

test('reordering jobs can satisfy both deadlines when the baseline misses one', () => {
  const s = input([job('later', { gib: 35 }), job('first', { gib: 25, deadline: 25 })]);
  assert.deepEqual(compare(s).queue.map(j => j.id), ['first', 'later']);
  assert.equal(SavePlan.firstFit(s).saved, 1);
});

test('best individual job and best value per second can both lose to a pair', () => {
  const s = input([job('big', { gib: 31, age: 64 }),
    job('pair A', { gib: 30, age: 30, gpus: 2 }), job('pair B', { gib: 30, age: 60 })]);
  assert.equal(compare(s).saved, 120);
  assert.equal(SavePlan.firstFit(s).saved, 64);
  s.jobs[0].pin = true;
  assert.equal(compare(s).saved, 64);
  assert.throws(() => SavePlan.firstFit(s));
});

test('equal value chooses minimum time, and exact ties are stable', () => {
  const s = input([job('slow', { gib: 60, age: 5 }), job('fast', { gib: 33, gpus: 5 }),
    job('other', { gib: 33, age: 5 })]);
  assert.equal(compare(s).used, 33);
});

test('infeasible pins yield no partial recommendation even when optional jobs fit', () => {
  compare(input([job('p', { pin: true, gib: 61 }), job('optional')]));
  compare(input([job('a', { pin: true, gib: 11, deadline: 20 }),
    job('b', { pin: true, gib: 10, deadline: 20 }), job('optional')]));
});

test('all pin combinations on a mixed deadline fixture match complete enumeration', () => {
  for (let mask = 0; mask < 32; mask++) {
    const jobs = [0, 12, 27, 12, 0].map((deadline, i) => job(String(i), {
      deadline, gib: [22, 9, 14, 5, 11][i], age: [45, 8, 33, 5, 16][i],
      pin: Boolean(mask & (1 << i)),
    }));
    compare(input(jobs, { setup: 1, reserve: 8 }));
  }
});

test('seeded schedules match all ordered subsets, with and without pins', () => {
  let state = 718245;
  function rand(bound) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * bound);
  }
  for (let round = 0; round < 180; round++) {
    const seconds = 60 + rand(121);
    const jobs = Array.from({ length: 1 + rand(7) }, (_, i) => job('작업 ' + i, {
      gpus: 1 + rand(12), age: 1 + rand(40), gib: 1 + rand(55),
      deadline: rand(3) ? 1 + rand(seconds + 20) : 0, pin: round % 2 !== 0 && rand(3) === 0,
    }));
    compare(input(jobs, { seconds, reserve: rand(seconds), setup: rand(12),
      speed: [512, 1024, 1536, 2025, 4096, 8192][rand(6)] }));
  }
});

test('40 jobs and boundary magnitudes preserve exact totals and inputs', () => {
  const jobs = Array.from({ length: 40 }, (_, i) =>
    Object.freeze(job(String(i).padStart(32, '0'), { gpus: 1024, age: 43200 })));
  const s = Object.freeze(input(Object.freeze(jobs), { seconds: 3600, speed: 32768 }));
  for (const fn of [SavePlan.plan, SavePlan.firstFit]) {
    checkResult(s, fn(s), { saved: 40 * 1024 * 43200, used: 40 });
  }
  compare(input([job('big', { gib: 65536, deadline: 3600 })],
    { seconds: 3600, speed: 1, setup: 300 }));
});

test('both APIs reject malformed values, including coercible numbers and duplicate ids', () => {
  const malformed = [null, false, [], {}, input(null), input({}), input([null]),
    input([job('a'), job('a')]), input(Array.from({ length: 41 }, (_, i) => job(String(i))))];
  for (const [field, low, high] of [
    ['seconds', 60, 3600], ['reserve', 0, 59], ['setup', 0, 300], ['speed', 1, 32768],
    ['gpus', 1, 1024], ['age', 1, 43200], ['gib', 1, 65536], ['deadline', 0, 3600],
  ]) {
    for (const bad of [low - 1, high + 1, low + 0.5, String(low), true, null, NaN, Infinity, undefined]) {
      const s = input([job('valid')]);
      (Object.hasOwn(s, field) ? s : s.jobs[0])[field] = bad;
      malformed.push(s);
    }
  }
  for (const id of [null, '', '   ', 'x'.repeat(33), 1, {}, undefined]) {
    malformed.push(input([job(id)]));
  }
  for (const pin of [null, 0, 1, 'false', undefined]) malformed.push(input([job('p', { pin })]));
  for (const fn of [SavePlan.plan, SavePlan.firstFit]) {
    for (const value of malformed) {
      const before = structuredClone(value);
      assert.throws(() => fn(value), undefined, fn.name + ' accepted ' + JSON.stringify(value));
      assert.deepEqual(value, before);
    }
  }
});
