// From projects/yaarian: node --import tsx --test ../../data/s4-4d1-v2-opus-r1/repro.test.ts
// Each case states what the brief and the plan ask for. A red test is a finding at 8db3a56e. "exact" = the same run with sharp times.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import type { Evidence } from '../../projects/yaarian/scripts/phone-fact.ts'
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'
import { CLOCK, OFF, ON, drop, dumpsIn, evidence, find, good, readings, type Phone, type World } from '../../projects/yaarian/scripts/phone-world.ts'

type Change = (w: World, one: Phone, two: Phone) => void
const run = (change: Change, error = 0, after: (e: Evidence) => Evidence = (e) => e) => {
  const w = good()
  change(w, w.phones[0]!, w.phones[1]!)
  w.error = error
  return phoneVerdict(after(evidence(w)))
}
const show = (id: string, r: number, exact: ReturnType<typeof run>, less: ReturnType<typeof run>): void =>
  console.log(`${id} rule ${r}: exact ${exact.rules[r]!.verdict} (run ${exact.verdict}), less known ${less.rules[r]!.verdict} (run ${less.verdict})\n    exact: ${exact.rules[r]!.sentence.slice(0, 260)}\n    less:  ${less.rules[r]!.sentence.slice(0, 260)}`)
/** Less knowledge: not-PASS never becomes PASS, UNKNOWN never becomes FAIL. */
const never = (id: string, rule: number, exact: ReturnType<typeof run>, less: ReturnType<typeof run>): void => {
  show(id, rule, exact, less)
  const [a, b] = [exact.rules[rule]!.verdict, less.rules[rule]!.verdict]
  assert.ok(!(b === 'PASS' && a !== 'PASS') && !(b === 'FAIL' && a === 'UNKNOWN'), `${a} became ${b}`)
}
/** End after 250 s, as endAt of the author's table does it. */
const early: Change = (w) => w.phones.forEach((p) => {
  drop(p, (l) => l.c === 1 && l.k === 'reading' && l.t > 260_000)
  const end = find(p, 'end')
  if (end) end.t = 260_000
  find(p, 'ended').t = 261_000
  p.lines.filter((l) => l.b === 'hear' && l.t > 100_000).forEach((l) => (l.t = 250_000))
  dumpsIn(p, 261_000, 320_000, OFF)
})
const without = (i: number, match: (line: { k: string; b?: string; t: number }) => boolean, dumpsTo = Infinity) => (e: Evidence): Evidence => ({
  ...e,
  phones: e.phones.map((p, k) => {
    if (k !== i) return p
    const lines = p.stream.lines.filter(({ line }) => !match(line as never))
    const gaps = lines.flatMap((x, j) => (j > 0 && x.line.n > lines[j - 1]!.line.n + 1 ? [{ before: j, missing: x.line.n - lines[j - 1]!.line.n - 1 }] : []))
    return { ...p, dumps: p.dumps.filter((d) => d.to <= dumpsTo), stream: { ...p.stream, lines, gaps } }
  }),
})

it('A1 the End line itself is lost: "nobody tapped End" is not known', () =>
  never('A1', 1, run(early), run(early, 0, without(0, (l) => l.b === 'end'))))
it('A2 the cable of the phone that later taps End comes out at 200 s', () =>
  never('A2', 1, run(early), run(early, 0, without(0, (l) => l.t > 210_000, CLOCK + 210_000))))
it('A3 the phone that tapped End has no record at all', () =>
  never('A3', 1, run(early), run(early, 0, without(0, () => true, 0))))

it('B1 the speaker on in the last second before End; then the lines are known to 1 s', () => {
  const c: Change = (_, one) => dumpsIn(one, 314_000, 315_000, { speakerOff: 'no' })
  never('B1', 4, run(c), run(c, 1000))
})
it('B2 no dump in the last 5.5 s before End; then the lines are known to 1 s', () => {
  const c: Change = (_, one) => dumpsIn(one, 309_400, 314_400, null)
  never('B2', 4, run(c), run(c, 1000))
})
it('B3 on again 9 to 10 s after End; then the lines are known to 1 s', () => {
  const c: Change = (_, one) => dumpsIn(one, 324_000, 325_000, { mode: 'communication' })
  never('B3', 5, run(c), run(c, 1000))
})
it('B4 the app says the microphone is off just before End on the other phone; then the lines are known to 1 s', () => {
  const c: Change = (_, __, two) => { two.lines.push({ ...readings(two).at(-1)!, t: 314_500, s: 304, bytesUp: 30_400, bytesDown: 30_400, energy: 304, mic: false }) }
  never('B4', 3, run(c), run(c, 1000))
})
it('B5 47 known readings and one after End; then the lines are known to 1 s', () => {
  const c: Change = (_, __, two) => { readings(two).slice(0, 13).forEach((l) => (l.up = null)); two.lines.push({ ...readings(two).at(-1)!, t: 315_600, s: 305 }) }
  never('B5', 2, run(c), run(c, 1000))
})

it('C1 a hole of 6 s between dumps is not closed by a dump whose moment is less known', () => {
  const c = (longer: number): Change => (_, one) => { dumpsIn(one, 100_000, 106_000, null); const k = one.dumps.findLastIndex((d) => d.from < CLOCK + 100_000); one.dumps = one.dumps.map((d, j) => (j === k ? { ...d, to: d.to + longer } : d)) }
  never('C1', 4, run(c(0)), run(c(1500)))
})
it('C2 the microphone on again for 3.9 s after End, unseen: the sentence may not say "at most 2.5 s apart"', () => {
  // Dumps of 1.5 s with 1.0 s between them. The one before the hole looked at its beginning, the one after it at its end.
  const c: Change = (_, one) => {
    const at = (from: number, to: number, audio = OFF) => ({ from: CLOCK + from, to: CLOCK + to, audio })
    one.dumps = [...one.dumps.filter((d) => d.to <= CLOCK + 315_000), at(316_000, 317_500), at(318_500, 320_000), at(321_000, 322_500), at(323_500, 325_000), at(326_000, 327_500), at(328_500, 330_000), ...one.dumps.filter((d) => d.from > CLOCK + 330_000)]
  }
  const got = run(c)
  console.log('C2', got.verdict, got.rules[5]!.sentence.slice(0, 200))
  // Looks at 318.5 and at 322.5 are both allowed by these spans: 4.0 s apart.
  assert.doesNotMatch(got.rules[5]!.sentence, /phone 1: released[^.]*\.\d s after the End tap, off in \d+ dumps at most 2\.5 s apart/)
})

it('D1 no sound yet at the first tap; then those readings are not known', () => {
  const c = (energy: number | null): Change => (_, one) => readings(one).slice(0, 4).forEach((l) => (l.energy = energy))
  never('D1', 3, run(c(0)), run(c(null)))
})
it('D2 no sound in the whole minute before the last tap; then one reading is not known', () => {
  // The sound stops at 237 s; the last tap comes at 300 s.
  const c = (hide: boolean): Change => (_, one) => { const all = readings(one); all.forEach((l) => (l.energy = Math.min(l.energy as number, 227))); if (hide) all.filter((l) => l.t === 240_000).forEach((l) => (l.energy = null)) }
  never('D2', 3, run(c(false)), run(c(true)))
})
it('D3 the energy is known only at the start and after five minutes: a tap at 10 s is not judged by a reading at 300 s', () => {
  const c: Change = (_, one) => readings(one).slice(2, 59).forEach((l) => (l.energy = null))
  const got = run(c)
  console.log('D3', got.verdict, got.rules[3]!.sentence.slice(0, 420))
  assert.notEqual(got.rules[3]!.verdict, 'PASS')
})

it('E1 the sentence: phone 2 was connected for 305 s, so "neither phone" is not true', () => {
  const got = run((_, one) => (find(one, 'ended').why = 'lost'))
  console.log('E1', got.rules[1]!.sentence)
  assert.doesNotMatch(got.rules[1]!.sentence, /neither phone/)
})
it('E2 both phones tap End, at 298.6 s and 300.5 s: nobody talked for 300 s', () => {
  const got = run((_, one, two) => { find(one, 'end').t = 308_600; two.lines.push({ t: 310_500, k: 'tap', b: 'end', c: 1 }) })
  console.log('E2', got.verdict, got.rules[1]!.verdict, got.rules[1]!.sentence)
  assert.notEqual(got.rules[1]!.verdict, 'PASS')
})
it('E3 the known failure of a phone whose cable comes out later survives (1313)', () => {
  const c: Change = (_, one) => { readings(one)[10]!.mic = false; readings(one).slice(20, 26).forEach((l) => (l.bytesDown = 10_000)) }
  const got = run(c, 0, without(0, (l) => l.t > 210_000, CLOCK + 210_000))
  console.log('E3', got.verdict, got.rules[3]!.verdict, got.rules[3]!.sentence.slice(0, 300))
  assert.equal(got.rules[3]!.verdict, 'FAIL')
})
it('F1 the other phone hears of the end through its closed connection first: ended "lost" 0.5 s after the End tap', () => {
  const got = run((_, __, two) => Object.assign(find(two, 'ended'), { why: 'lost', t: 315_500 }))
  console.log('F1', got.verdict, got.rules[1]!.verdict, got.rules[1]!.sentence)
  assert.notEqual(got.rules[1]!.verdict, 'FAIL')
})
it('F2 the sound stops 64 s before the last tap, nothing is null: it did not grow in the 60 s before it', () => {
  const got = run((_, one) => { const taps = one.lines.filter((l) => l.b === 'hear'); taps.at(-1)!.t = 299_000; readings(one).forEach((l) => (l.energy = Math.min(l.energy as number, 226))) })
  console.log('F2', got.verdict, got.rules[3]!.verdict, got.rules[3]!.sentence.slice(0, 200))
  assert.notEqual(got.rules[3]!.verdict, 'PASS')
})
void ON
