// How long may the microphone be off before End, and the whole run still be PASS? node --import tsx ../../data/s4-4d1-v2-opus-r2/edge.ts
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'
import { BASE, build, evidenceOf, healthyPlan, rng } from './sim.ts'

const RUNS = 100
for (const half of [0, 200, 500, 750]) {
  const shown: string[] = []
  for (const early of [0, 500, 1000, 1500, 2000, 3000]) {
    let pass = 0
    for (let seed = 1; seed <= RUNS; seed++) {
      const r = rng(seed * 7919), plan = healthyPlan(r)
      // Not the closing-reading case: the last tap is well inside the call.
      plan.hear.forEach((h) => { h[1] = plan.tapAt[0]! - 20_000 })
      plan.wrong.push({ phone: 1 - plan.tapper[0]!, from: plan.tapAt[0]! - early, to: plan.tapAt[0]! + 15_000, audio: { recording: 'no', mode: 'normal' } })
      const w = build(plan, r)
      w.span = (q, at) => { const e = (q() * 2 - 1) * half; return { from: BASE + at + e - half, to: BASE + at + e + half } }
      if (phoneVerdict(evidenceOf(w, r)).verdict === 'PASS') pass++
    }
    shown.push(`${early} ms early: ${pass}`)
  }
  console.log(`lines +-${half} ms, whole run PASS of ${RUNS}: ${shown.join(', ')}`)
}
