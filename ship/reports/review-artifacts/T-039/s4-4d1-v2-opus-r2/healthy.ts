// Healthy runs only: which ones are not PASS, and where was their last "I hear" tap?
// node --import tsx ../../data/s4-4d1-v2-opus-r2/healthy.ts <closing: null | value>
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'
import { BASE, amount, build, evidenceOf, healthyPlan, rng } from './sim.ts'

const RUNS = 300
const known = process.argv[2] === 'value'
for (const half of [200, 500, 750, 1000, 1500]) {
  let pass = 0, tapNearEnd = 0, other = 0
  const rules: Record<string, number> = {}
  for (let seed = 1; seed <= RUNS; seed++) {
    const r = rng(seed * 104_729), plan = healthyPlan(r), w = build(plan, r)
    if (known) w.phones.forEach((p, i) => p.lines.forEach((l, k) => {
      if (l.k === 'reading' && l.energy === null) p.lines[k] = { ...l, energy: amount(plan, i, 'energy', plan.connect[(l.c ?? 1) - 1]![i]!, l.at) }
    }))
    w.span = (q, at) => { const e = (q() * 2 - 1) * half; return { from: BASE + at + e - half, to: BASE + at + e + half } }
    const got = phoneVerdict(evidenceOf(w, r))
    if (got.verdict === 'PASS') { pass++; continue }
    got.rules.filter((x) => x.verdict !== 'PASS').forEach((x) => { rules[`${x.rule} ${x.verdict}`] = (rules[`${x.rule} ${x.verdict}`] ?? 0) + 1 })
    // No reading of the call itself between the tap and "ended".
    const late = w.phones.some((p, i) => {
      const end = plan.tapAt[0]! + plan.endedAfter[0]![i]!
      return !p.lines.some((l) => l.k === 'reading' && l.c === 1 && l.at >= plan.hear[i]![1]! && l.at < end)
    })
    if (late) tapNearEnd++; else other++
  }
  console.log(`+-${half} ms: ${pass} of ${RUNS} PASS; not PASS: last tap after the last reading of the call ${tapNearEnd}, other ${other} ${JSON.stringify(rules)}`)
}
