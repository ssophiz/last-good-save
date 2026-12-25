/* Last Good Save — one non-preemptive write lane, all jobs ready at time zero. */
(function (root) {
  "use strict";

  function integer(value, low, high, label) {
    if (!Number.isInteger(value) || value < low || value > high) {
      throw new Error(label + " must be an integer from " + low + " to " + high + ".");
    }
    return value;
  }

  function prepare(s) {
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      throw new Error("Provide a settings object with a jobs array.");
    }
    const seconds = integer(s.seconds, 60, 3600, "Window (seconds)");
    const reserve = integer(s.reserve, 0, seconds - 1, "Reserve (seconds)");
    const speed = integer(s.speed, 1, 32768, "Write speed (MiB/s)");
    const setup = integer(s.setup, 0, 300, "Setup per job (seconds)");
    const available = seconds - reserve;
    if (!Array.isArray(s.jobs) || s.jobs.length > 40) {
      throw new Error("Jobs must be an array of at most 40 entries.");
    }

    const ids = new Set();
    const jobs = [];
    let total = 0;
    for (const job of s.jobs) {
      const label = "Job " + (jobs.length + 1);
      if (!job || typeof job !== "object" || Array.isArray(job)) {
        throw new Error(label + " must be an object.");
      }
      const { id, pin } = job;
      if (typeof id !== "string" || !id.trim() || [...id].length > 32) {
        throw new Error(label + " needs a nonblank ID of 1 to 32 characters.");
      }
      const key = id.normalize("NFKC");
      if (key.trim() !== key || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u.test(id)) {
        throw new Error(label + " needs a single-line ID without hidden controls or outer spaces.");
      }
      if (ids.has(key)) throw new Error(label + " has a duplicate ID. Use a unique ID for each job.");
      ids.add(key);
      if (typeof pin !== "boolean") throw new Error(label + " pin must be true or false.");
      const gpus = integer(job.gpus, 1, 1024, label + " GPU count");
      const age = integer(job.age, 1, 43200, label + " age (minutes)");
      const gib = integer(job.gib, 1, 65536, label + " size (GiB)");
      const deadline = integer(job.deadline, 0, 3600, label + " deadline (seconds)");
      const duration = setup + Math.ceil(1024 * gib / speed);
      const limit = Math.min(available, deadline || available);
      const value = gpus * age;
      jobs.push({ ...job, duration, limit, value });
      total += value;
    }
    return { jobs, total, available };
  }

  function report({ jobs, total, available }, selected, reason = "") {
    let used = 0;
    let saved = 0;
    const queue = selected.map(job => {
      const start = used;
      used += job.duration;
      saved += job.value;
      return { ...job, start, end: used };
    });
    const chosen = new Set(selected);
    const skipped = jobs.filter(job => !chosen.has(job));
    return { ok: !reason, reason, queue, skipped, saved, total, used, available };
  }

  function firstFit(s) {
    const input = prepare(s);
    if (input.jobs.some(job => job.pin)) {
      throw new Error("First fit requires unpinned jobs. Use plan() to honor pins.");
    }
    const selected = [];
    let used = 0;
    for (const job of input.jobs) {
      if (used + job.duration <= job.limit) {
        selected.push(job);
        used += job.duration;
      }
    }
    return report(input, selected);
  }

  function plan(s) {
    const input = prepare(s);
    // In a feasible queue, swapping adjacent jobs whose deadlines are out of
    // order preserves feasibility. Stable sorting keeps input order on ties.
    const ordered = input.jobs.slice().sort((a, b) => a.limit - b.limit);
    let forced = 0;
    for (const job of ordered) {
      if (!job.pin) continue;
      forced += job.duration;
      if (forced > job.limit) {
        return report(input, [],
          "Pinned jobs due by " + job.limit + " s require at least " + forced +
          " s. Unpin a job or increase the time available before that cutoff.");
      }
    }

    // best[t] is the maximum value of a feasible subset of the processed
    // prefix finishing at exactly t, including every pin. -1 means unreachable.
    // One byte per (job, finish) records the chosen transition for replay.
    const width = input.available + 1;
    let best = new Float64Array(width).fill(-1);
    best[0] = 0;
    const taken = [];
    for (const job of ordered) {
      const next = job.pin ? new Float64Array(width).fill(-1) : best.slice();
      const take = new Uint8Array(width);
      for (let end = job.duration; end <= job.limit; end++) {
        const before = best[end - job.duration];
        if (before >= 0 && before + job.value > next[end]) {
          next[end] = before + job.value;
          take[end] = 1;
        }
      }
      taken.push(take);
      best = next;
    }

    // Ascending finish times and strict improvement select the shortest tie.
    let finish = 0;
    for (let t = 1; t < width; t++) {
      if (best[t] > best[finish]) finish = t;
    }
    const selected = [];
    for (let i = ordered.length - 1; i >= 0; i--) {
      if (taken[i][finish]) {
        selected.push(ordered[i]);
        finish -= ordered[i].duration;
      }
    }
    return report(input, selected.reverse());
  }

  root.SavePlan = Object.freeze({ plan, firstFit });
  if (typeof module === "object" && module && module.exports) module.exports = root.SavePlan;
})(globalThis);
