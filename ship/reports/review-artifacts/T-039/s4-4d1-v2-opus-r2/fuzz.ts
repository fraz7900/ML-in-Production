// node --import tsx ../../data/s4-4d1-v2-opus-r1/fuzz.ts <seed> <runs>     (from projects/yaarian)
import type { Evidence } from '../../projects/yaarian/scripts/phone-fact.ts'
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'
import { judgeModel, type L, type W } from './model.ts'
import { build, evidenceOf, healthyPlan, pick, rng } from './sim.ts'

const toModel = (e: Evidence): W => ({
  server: { mainEnded: e.server.mainEnded ?? null, blockEnded: e.server.blockEnded ?? null, refused: e.server.newCallRefused ?? null },
  phones: [e.phones[0], e.phones[1]].map((p) => p && {
    main: p.calls.main, block: p.calls.block, restarted: p.stream.restarted, disorder: p.stream.disordered,
    lines: p.stream.lines.map(({ at, line }) => ({ ...line, at }) as unknown as L),
    dumps: p.dumps.map((d) => ({ from: d.from, to: d.to, rec: d.audio.recording, mode: d.audio.mode === 'communication' ? 'comm' : d.audio.mode, spk: d.audio.speakerOff === 'yes' ? 'off' : d.audio.speakerOff === 'no' ? 'on' : 'unknown' })),
  }),
})

import { planOps, worldOps, type Op, type WOp } from './ops.ts'
const [seed0, runs] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 3000)]
const seen = new Map<string, { count: number; seed: number; ops: string; says: string }>()
const note = (key: string, seed: number, ops: string, says: string): void => { const x = seen.get(key); if (x) x.count++; else seen.set(key, { count: 1, seed, ops, says }) }
let healthyBad = 0, healthy = 0
const tally: Record<string, number> = {}
for (let k = 0; k < runs; k++) {
  const seed = seed0 * 1_000_003 + k, r = rng(seed)
  const plan = healthyPlan(r), ops: string[] = []
  const many = k % 5 === 0 ? 0 : 1 + Math.floor(r() * 3)
  const chosen = Array.from({ length: many }, () => pick(r, [...planOps.map((o) => ({ o, w: false })), ...worldOps.map((o) => ({ o, w: true }))]))
  for (const c of chosen) if (!c.w) { ops.push(c.o[0]); (c.o as Op)[1](r, plan) }
  const w = build(plan, r)
  for (const c of chosen) if (c.w && w.phones.length === 2) { ops.push(c.o[0]); (c.o as WOp)[1](r, w) }
  const e = evidenceOf(w, r), got = phoneVerdict(e), m = judgeModel(toModel(e))
  if (many === 0) { healthy++; if (got.verdict !== 'PASS') { healthyBad++; for (const x of got.rules) if (x.verdict !== 'PASS') note(`HEALTHY rule ${x.rule} ${x.verdict} ${x.sentence.replace(/[\d.]+/g, '#').slice(0, 110)}`, seed, '', x.sentence) } }
  for (const x of got.rules) {
    tally[`${x.rule} ${x.verdict}`] = (tally[`${x.rule} ${x.verdict}`] ?? 0) + 1
    const no = m.noPass[x.rule]!, bad = m.fail[x.rule]!
    const word = (s: string): string => s.replace(/p[01]/g, 'p').replace(/-?[\d.]+/g, '#')
    if (x.verdict === 'PASS' && no.length > 0) note(`rule ${x.rule} code PASS, model: ${word(no[0]!)}`, seed, ops.join('+'), `${x.sentence} || ${no.slice(0, 3).join('; ')}`)
    if (x.verdict === 'FAIL' && bad.length === 0) note(`rule ${x.rule} code FAIL, model has no breach: ${word(x.sentence).slice(0, 90)}`, seed, ops.join('+'), `${x.sentence} || ${no.slice(0, 3).join('; ')}`)
    if (x.verdict !== 'FAIL' && bad.length > 0) note(`rule ${x.rule} code ${x.verdict}, model FAIL: ${word(bad[0]!)}`, seed, ops.join('+'), `${x.sentence} || ${bad.slice(0, 3).join('; ')}`)
    if (x.verdict === 'UNKNOWN' && no.length === 0) note(`rule ${x.rule} code UNKNOWN, model PASS: ${word(x.sentence).slice(0, 90)}`, seed, ops.join('+'), x.sentence)
  }
}
console.log(`runs ${runs}, healthy ${healthy}, healthy not PASS ${healthyBad}`)
console.log(JSON.stringify(tally))
for (const [key, x] of [...seen].sort((a, b) => b[1].count - a[1].count)) console.log(`${x.count}\t${key}\n\t\tseed ${x.seed} [${x.ops}] ${x.says.slice(0, 420)}`)
