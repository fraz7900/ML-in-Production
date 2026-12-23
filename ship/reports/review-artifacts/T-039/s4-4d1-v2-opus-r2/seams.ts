// Seams of the repair at 636be6dd. From projects/yaarian: node --import tsx ../../data/s4-4d1-v2-opus-r2/seams.ts
import type { Evidence } from '../../projects/yaarian/scripts/phone-fact.ts'
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'
import { CLOCK, OFF, dumpsIn, evidence, find, good, readings, type Phone, type World } from '../../projects/yaarian/scripts/phone-world.ts'

type Change = (w: World, one: Phone, two: Phone) => void
const run = (change: Change, error = 0, after: (e: Evidence) => Evidence = (e) => e): ReturnType<typeof phoneVerdict> => {
  const w = good()
  change(w, w.phones[0]!, w.phones[1]!)
  w.error = error
  return phoneVerdict(after(evidence(w)))
}
const show = (id: string, got: ReturnType<typeof run>, ...rules: number[]): void => {
  console.log(`${id}: run ${got.verdict} [${got.rules.map((r) => r.verdict[0]).join('')}]`)
  for (const r of rules) console.log(`    ${r}: ${got.rules[r]!.sentence.slice(0, 330)}`)
}
const withoutLine = (i: number, match: (l: { k: string; b?: string; c: number | null }) => boolean) => (e: Evidence): Evidence => ({
  ...e,
  phones: e.phones.map((p, k) => {
    if (k !== i) return p
    const lines = p.stream.lines.filter(({ line }) => !match(line as never))
    const gaps = lines.flatMap((x, j) => (j > 0 && x.line.n > lines[j - 1]!.line.n + 1 ? [{ before: j, missing: x.line.n - lines[j - 1]!.line.n - 1 }] : []))
    return { ...p, stream: { ...p.stream, lines, gaps } }
  }),
})

// H: a healthy run whose last "I hear" tap is 3 s before End, with the closing reading the app writes after "ended".
const lateTap = (energy: number | null | undefined): Change => (_, one) => {
  one.lines.filter((l) => l.b === 'hear').at(-1)!.t = 312_000
  readings(one).at(-1)!.t = 310_000
  if (energy !== undefined) one.lines.push({ ...readings(one).at(-1)!, t: 316_050, up: null, down: null, bytesUp: null, bytesDown: null, mic: null, energy })
}
show('H1 tap 3 s before End, no closing reading', run(lateTap(undefined)), 3)
show('H2 the same, closing reading with energy unknown', run(lateTap(null)), 3)
show('H3 the same, closing reading with energy 0', run(lateTap(0)), 3)
show('H4 the same, closing reading with energy known', run(lateTap(306)), 3)

// L: the other phone ends as "lost"; the End line of the phone that tapped is missing or its record is.
const lost: Change = (_, __, two) => Object.assign(find(two, 'ended'), { why: 'lost', t: 315_500 })
show('L0 other phone lost 0.5 s after End', run(lost), 1, 5)
show('L1 the same, the End line lost', run(lost, 0, withoutLine(0, (l) => l.b === 'end')), 1)
show('L2 the same, no record of the phone that tapped', run(lost, 0, withoutLine(0, () => true)), 1)
show('L3 the same, lines known to 750 ms', run(lost, 750), 1, 5)
// The connection really breaks before End and the app only gives up after the tap.
const broke = (at: number): Change => (_, __, two) => {
  Object.assign(find(two, 'ended'), { why: 'lost', t: 318_000 })
  const keep = readings(two).filter((l) => l.t <= at).at(-1)!
  readings(two).filter((l) => l.t > at).forEach((l) => Object.assign(l, { bytesUp: keep.bytesUp, bytesDown: keep.bytesDown, energy: keep.energy }))
}
for (const at of [295_000, 300_000, 305_000]) show(`L4 connection dead from ${at / 1000} s, End at 315 s, "lost" at 318 s`, run(broke(at)), 1, 3)
const lostBlock: Change = (_, __, two) => Object.assign(find(two, 'ended', 2), { why: 'lost', t: 430_600 })
show('L5 other phone lost 0.6 s after Block', run(lostBlock), 6)

// F: a count that falls in the last, not certain, second before End on the other phone.
const falls: Change = (_, __, two) => { const l = readings(two); two.lines.push({ ...l.at(-1)!, t: 314_600, s: 304, bytesDown: 5, bytesUp: 40_000, energy: 304 }) }
show('F1 received bytes fall 0.4 s before End, sharp', run(falls), 3)
show('F1 the same, lines known to 750 ms', run(falls, 750), 3)

// U: dumps in which nothing was understood.
show('U1 three dumps with nothing understood', run((_, one) => dumpsIn(one, 100_000, 101_500, { recording: 'unknown', mode: 'unknown', speakerOff: 'unknown' })), 4)
show('U2 every dump not understood', run((_, one) => dumpsIn(one, 0, 315_000, { recording: 'unknown', mode: 'unknown', speakerOff: 'unknown' })), 4)

// R: the microphone released early, just before End, and seen in one dump only that ends after the tap at the latest.
show('R1 off in dumps from 2 s before End', run((_, one) => dumpsIn(one, 313_000, 316_500, OFF)), 4, 5)
show('R2 the same, lines known to 750 ms', run((_, one) => dumpsIn(one, 313_000, 316_500, OFF), 750), 4, 5)
show('R3 the same, lines known to 2 s', run((_, one) => dumpsIn(one, 313_000, 316_500, OFF), 2_000), 4, 5)
