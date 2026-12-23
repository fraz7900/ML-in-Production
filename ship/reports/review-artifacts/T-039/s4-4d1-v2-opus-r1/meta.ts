// Less is known about the SAME run: no rule may go from not-PASS to PASS, nor from UNKNOWN to FAIL.
// node --import tsx ../../data/s4-4d1-v2-opus-r1/meta.ts <seed> <runs>
import type { Dump, Evidence, PhoneEvidence } from '../../projects/yaarian/scripts/phone-fact.ts'
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'
import { S, BASE, between, build, evidenceOf, healthyPlan, pick, rng, type Plan, type Rnd, type World } from './sim.ts'
import { planOps, worldOps } from './ops.ts'

type Phones = PhoneEvidence[]
const edit = (e: Evidence, i: number, f: (p: PhoneEvidence) => PhoneEvidence): Evidence => ({ ...e, phones: e.phones.map((p, k) => (k === i ? f(p) : p)) as Phones })
const lines = (p: PhoneEvidence, f: (x: PhoneEvidence['stream']['lines'][number], k: number) => PhoneEvidence['stream']['lines'][number]): PhoneEvidence => ({ ...p, stream: { ...p.stream, lines: p.stream.lines.map(f) } })
const dumps = (p: PhoneEvidence, f: (d: Dump, k: number) => Dump[]): PhoneEvidence => ({ ...p, dumps: p.dumps.flatMap(f) })
const near = (r: Rnd, plan: Plan): number => pick(r, [plan.tapAt[0]!, plan.tapAt[1]!, plan.connect[0]![0], plan.tapAt[0]! - between(r, 0, 300) * S]) + between(r, -12, 12) * S

const LESS: [string, (r: Rnd, e: Evidence, plan: Plan) => Evidence][] = [
  ['all line spans of a phone wider', (r, e) => { const a = between(r, 0, 3000), b = between(r, 0, 3000); return edit(e, pick(r, [0, 1]), (p) => lines(p, (x) => ({ ...x, at: { from: x.at.from - a, to: x.at.to + b } }))) }],
  ['stop tap spans wider', (r, e) => { const a = between(r, 0, 2000), b = between(r, 0, 2000); return [0, 1].reduce((x, i) => edit(x, i, (p) => lines(p, (l) => (l.line.k === 'tap' && l.line.b !== 'hear' ? { ...l, at: { from: l.at.from - a, to: l.at.to + b } } : l))), e) }],
  ['one dump longer', (r, e, plan) => { const t = BASE + near(r, plan), a = between(r, 0, 1500), b = between(r, 0, 1500), i = pick(r, [0, 1]); const k = e.phones[i]?.dumps.findIndex((d) => d.from >= t) ?? -1; return edit(e, i, (p) => dumps(p, (d, j) => [j === k ? { ...d, from: d.from - a, to: d.to + b } : d])) }],
  ['one reading value null', (r, e, plan) => { const t = near(r, plan), i = pick(r, [0, 1]), f = pick(r, ['bytesUp', 'bytesDown', 'energy', 'mic', 'up', 'down']); let done = false; return edit(e, i, (p) => lines(p, (x) => { if (done || x.line.k !== 'reading' || x.at.from < BASE + t) return x; done = true; return { ...x, line: { ...x.line, [f]: null } } })) }],
  ['reading values null for a while', (r, e, plan) => { const t = BASE + near(r, plan), to = t + between(r, 5, 80) * S, i = pick(r, [0, 1]), f = pick(r, ['bytesUp', 'bytesDown', 'energy', 'mic', 'up', 'down']); return edit(e, i, (p) => lines(p, (x) => (x.line.k === 'reading' && x.at.from >= t && x.at.from < to ? { ...x, line: { ...x.line, [f]: null } } : x))) }],
  ['dump answers unknown', (r, e, plan) => { const t = BASE + near(r, plan), to = t + between(r, 0.5, 6) * S, f = pick(r, ['recording', 'mode', 'speakerOff']); return edit(e, pick(r, [0, 1]), (p) => dumps(p, (d) => [d.from >= t && d.from < to ? { ...d, audio: { ...d.audio, [f]: 'unknown' } } : d])) }],
  ['dumps taken away', (r, e, plan) => { const t = BASE + near(r, plan), to = t + between(r, 0.5, 6) * S; return edit(e, pick(r, [0, 1]), (p) => dumps(p, (d) => (d.from >= t && d.from < to ? [] : [d]))) }],
  ['1 to 3 lines lost', (r, e, plan) => {
    const t = BASE + near(r, plan), n = 1 + Math.floor(r() * 3)
    return edit(e, pick(r, [0, 1]), (p) => {
      const all = p.stream.lines, k = pick(r, [all.findIndex((x) => x.at.from >= t), all.findIndex((x) => x.line.k === 'tap' && x.line.b === 'end')])
      if (k <= 0) return p
      const kept = all.filter((_, j) => j < k || j >= k + n), gaps = kept.flatMap((x, j) => (j > 0 && x.line.n > kept[j - 1]!.line.n + 1 ? [{ before: j, missing: x.line.n - kept[j - 1]!.line.n - 1 }] : []))
      return { ...p, stream: { ...p.stream, lines: kept, gaps } }
    })
  }],
  ['the cable out from a moment on', (r, e, plan) => { const t = BASE + between(r, 60 * S, plan.tapAt[1]! + 10 * S); return edit(e, pick(r, [0, 1]), (p) => ({ ...p, dumps: p.dumps.filter((d) => d.to <= t), stream: { ...p.stream, lines: p.stream.lines.filter((x) => x.at.to <= t), gaps: p.stream.gaps.filter((g) => g.before < p.stream.lines.filter((x) => x.at.to <= t).length) } })) }],
  ['a phone has no record', (r, e) => { const i = pick(r, [0, 1]); return edit(e, i, (p) => ({ ...p, dumps: [], stream: { ...p.stream, lines: [], gaps: [] } })) }],
  ['the server not heard', (_, e) => ({ ...e, server: {} })],
]

const [seed0, runs] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 2000)]
const seen = new Map<string, { count: number; overall: number; seed: string; was: string; is: string }>()
let tried = 0
for (let k = 0; k < runs; k++) {
  const seed = seed0 * 2_000_003 + k, r = rng(seed), plan = healthyPlan(r), ops: string[] = []
  const chosen = Array.from({ length: 1 + Math.floor(r() * 2) }, () => { const all = [...planOps.map((o) => [o, false] as const), ...worldOps.map((o) => [o, true] as const)]; return pick(r, all) })
  for (const [o, isWorld] of chosen) if (!isWorld) { ops.push(o[0]); (o[1] as (r: Rnd, p: Plan) => void)(r, plan) }
  const w: World = build(plan, r)
  for (const [o, isWorld] of chosen) if (isWorld && w.phones.length === 2) { ops.push(o[0]); (o[1] as (r: Rnd, w: World) => void)(r, w) }
  const e = evidenceOf(w, r), was = phoneVerdict(e)
  for (const [name, less] of LESS) {
    tried++
    const is = phoneVerdict(less(r, e, plan))
    is.rules.forEach((x, i) => {
      const before = was.rules[i]!
      const worse = x.verdict === 'PASS' && before.verdict !== 'PASS' ? `${before.verdict} -> PASS` : x.verdict === 'FAIL' && before.verdict === 'UNKNOWN' ? 'UNKNOWN -> FAIL' : null
      if (worse === null) return
      const cause = (x.verdict === 'FAIL' ? x.sentence : before.sentence).replace(/phone \d/g, 'phone').replace(/-?[\d.]+/g, '#').split(';')[0]!.slice(0, 100)
      const key = `rule ${i} ${worse} by "${name}": ${cause}`
      const overall = is.verdict === 'PASS' ? 1 : 0
      const y = seen.get(key)
      if (y) { y.count++; y.overall += overall } else seen.set(key, { count: 1, overall, seed: `${seed} [${ops.join('+')}]`, was: before.sentence, is: x.sentence })
    })
  }
}
console.log(`runs ${runs}, comparisons ${tried}`)
for (const [key, x] of [...seen].sort((a, b) => b[1].count - a[1].count)) console.log(`${x.count} (whole run PASS then: ${x.overall})\t${key}\n\t\tseed ${x.seed}\n\t\twas ${x.was.slice(0, 230)}\n\t\tis  ${x.is.slice(0, 230)}`)
