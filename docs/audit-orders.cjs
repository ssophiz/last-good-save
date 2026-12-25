// Run npm run build and then node docs/audit-orders.cjs from the repository root.
'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
process.chdir(path.resolve(__dirname, '..'))
const load = (p) => require(path.resolve(p))
const { plan, firstFit } = load('dist/planner.js')
const sample = load('sample.json')
assert.equal(sample.jobs.length, 7)
assert.ok(sample.jobs.every(j => !j.pin))
const windowSec = sample.seconds - sample.reserve
function replay(jobs) {
  let finish = 0, minutes = 0
  const ids = []
  for (const j of jobs) {
    const end = finish + sample.setup + Math.floor((1024*j.gib + sample.speed - 1) / sample.speed)
    if (end > windowSec || (j.deadline && end > j.deadline)) continue
    finish = end
    minutes += j.gpus * j.age
    ids.push(j.id)
  }
  return { finish, minutes, ids }
}
function* orders(todo, prefix=[]) {
  if (todo.length === 0) yield prefix
  for (const j of todo) yield* orders(todo.filter(k => k !== j), prefix.concat(j))
}
const saved = [], optimum = plan(sample), tieOrders = new Map()
const median = a => (a[a.length / 2 - 1] + a[a.length / 2]) / 2
const visits = 10000
const due = (a,b) => (a.deadline||windowSec)-(b.deadline||windowSec)
for (const jobs of orders(sample.jobs)) {
  const s = { ...sample, jobs }
  const fit = firstFit(s), rec = plan(s)
  assert.deepEqual(replay(jobs), { finish:fit.used, minutes:fit.saved, ids:fit.queue.map(j=>j.id) })
  assert.equal(rec.saved, optimum.saved)
  assert.equal(rec.used, optimum.used)
  assert.deepEqual(replay(rec.queue), { finish:rec.used, minutes:rec.saved, ids:rec.queue.map(j=>j.id) })
  saved.push(fit.saved / 60)
  const priority = jobs.slice().sort(due)
  const dueFit = firstFit({...s,jobs:priority})
  assert.equal(dueFit.saved,replay(priority).minutes)
  tieOrders.set(JSON.stringify(priority.map(j => j.id)),dueFit.saved/60)
}
assert.equal(saved.length, 5040)
saved.sort((a,b) => a-b)
assert.equal(saved.at(-1)*60, optimum.saved)
const histogram = {}
for (const hours of saved) histogram[hours] = (histogram[hours] || 0) + 1
const byDue = sample.jobs.slice().sort(due)
const tied = [...tieOrders.values()].sort((a,b)=>a-b)
assert.equal(tied.length,120)
const byValue = sample.jobs.slice().sort((a,b) => b.age*b.gpus - a.age*a.gpus)
const files = fs.readdirSync('dist').sort()
assert.deepEqual(files,['app.js','index.html','planner.js','style.css'])
const bytes = files.map(file => fs.statSync(path.join('dist',file)).size).reduce((a,b)=>a+b,0)
console.log(JSON.stringify({
  description: 'One simulated seven-job workload. Only the input order changes.',
  unit: 'GPU-hours', orders:saved.length, asListed:replay(sample.jobs).minutes/60,
  firstFit: { min:saved[0],median:median(saved),max:saved.at(-1),
    tiesWithPlanner: histogram[optimum.saved/60],histogram,
    earliestDeadlineFirst:replay(byDue).minutes/60,mostWorkFirst:replay(byValue).minutes/60 },
  planner:{min:optimum.saved/60,max:optimum.saved/60,finishSeconds:optimum.used},
  earliestDeadlineFirst:{distinctOrders:tied.length,min:tied[0],max:tied.at(-1),
    median:median(tied), optimal:tied.filter(h=>h*60 === optimum.saved).length},
  staticBuild:{files, bytes, visits, fileRequests:visits*files.length,
   uncompressedMBExcludingHeaders:bytes*visits/1e6}
}, null, 2))
