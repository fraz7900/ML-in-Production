// How uncertain may part 2 be before healthy runs are no longer PASS? One thing is changed at a time.
// node --import tsx ../../data/s4-4d1-v2-opus-r1/width.ts
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'
import { BASE, S, build, evidenceOf, healthyPlan, rng, type Plan } from './sim.ts'

const RUNS = 60
function share(change: (p: Plan) => void, half: number): string {
  const ok = Array.from({ length: 9 }, () => 0)
  for (let seed = 1; seed <= RUNS; seed++) {
    const r = rng(seed * 7919), plan = healthyPlan(r)
    change(plan)
    const w = build(plan, r)
    // The span is always 2 * half wide; the true time lies anywhere in it.
    w.span = (q, at) => { const e = (q() * 2 - 1) * half; return { from: BASE + at + e - half, to: BASE + at + e + half } }
    const got = phoneVerdict(evidenceOf(w, r))
    got.rules.forEach((x, i) => { if (x.verdict === 'PASS') ok[i]!++; })
    if (got.verdict === 'PASS') ok[8]!++
  }
  return ok.map((n) => String(Math.round((100 * n) / RUNS)).padStart(4)).join(' ')
}
console.log('percent PASS by rule'.padEnd(46) + '   0    1    2    3    4    5    6    7  run')
for (const half of [0, 200, 500, 750, 1000, 1250, 1500, 1750, 2000, 2250, 2500, 3000, 5000, 20_000]) console.log(`line known to +-${half} ms`.padEnd(46) + share(() => undefined, half))
for (const max of [1500, 2000, 2250, 2500, 3000, 4000]) console.log(`dumps 0.4 to ${max / S} s, 0.5 s pause, lines +-200 ms`.padEnd(46) + share((p) => { p.dumpMax = max }, 200))
for (const pause of [500, 1000, 1500, 2000, 3000]) console.log(`pause ${pause / S} s, dumps 0.4 to 1.5 s, +-200 ms`.padEnd(46) + share((p) => { p.pause = pause }, 200))
for (const late of [300, 1000, 2000, 4000]) console.log(`readings up to ${late / S} s late, +-200 ms`.padEnd(46) + share((p) => { p.timerLate = late }, 200))
for (const rel of [1500, 2500, 3000, 3500, 4000, 4500]) console.log(`released ${rel / S} s after the tap, +-200 ms`.padEnd(46) + share((p) => { p.releaseAfter = [[rel, rel], [rel, rel]] }, 200))
