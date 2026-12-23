// Questions about what part 2 must supply. node --import tsx ../../data/s4-4d1-v2-opus-r1/probes.ts
import type { Span } from '../../projects/yaarian/scripts/phone-fact.ts'
import { readPhoneStream } from '../../projects/yaarian/scripts/phone-line.ts'
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'
import { CLOCK, dumpsIn, evidence, find, good, readings } from '../../projects/yaarian/scripts/phone-world.ts'

const short = (v: ReturnType<typeof phoneVerdict>): string => `${v.verdict} [${v.rules.map((r) => r.verdict[0]).join('')}]`

// P1: the log still holds three lines of an earlier start of the app.
const e = evidence(good())
const old = [5, 6, 7].map((n) => ({ at: { from: CLOCK, to: CLOCK }, text: `YHARNESS1 ${JSON.stringify({ v: 1, n, t: 900_000 + n, k: 'phase', p: 'ready', c: null, why: null })}` }))
const texts = e.phones[0]!.stream.lines.map(({ at, line }) => ({ at, text: `YHARNESS1 ${JSON.stringify(line)}` }))
const p1 = phoneVerdict({ ...e, phones: [{ ...e.phones[0]!, stream: readPhoneStream<Span>([...old, ...texts]) }, e.phones[1]!] })
console.log('P1 lines of an earlier start in the log:', short(p1), '|', p1.rules[0]!.sentence.slice(0, 160))

// P2: the dumps of the two phones are swapped: can it be noticed?
const p2 = phoneVerdict({ ...e, phones: [{ ...e.phones[0]!, dumps: e.phones[1]!.dumps }, { ...e.phones[1]!, dumps: e.phones[0]!.dumps }] })
console.log('P2 dumps of the two phones swapped:', short(p2))

// P3: one phone's dumps given for both, while the other phone never recorded.
const p3 = phoneVerdict({ ...e, phones: [e.phones[0]!, { ...e.phones[1]!, dumps: e.phones[0]!.dumps }] })
console.log('P3 one phone\'s dumps for both:', short(p3))

// P4: the call numbers of a phone name the wrong calls.
const p4 = phoneVerdict({ ...e, phones: [e.phones[0]!, { ...e.phones[1]!, calls: { main: 2, block: 3 } }] })
console.log('P4 wrong call numbers:', short(p4), '|', p4.rules[0]!.sentence.slice(0, 160))

// P5: the clock of the computer jumps by 3 s in the long call, dumps and lines alike.
const jump = (s: Span): Span => (s.from > CLOCK + 150_000 ? { from: s.from + 3000, to: s.to + 3000 } : s)
const p5 = phoneVerdict({ ...e, phones: e.phones.map((p) => ({ ...p, dumps: p.dumps.map((d) => ({ ...d, ...jump(d) })), stream: { ...p.stream, lines: p.stream.lines.map((l) => ({ ...l, at: jump(l.at) })) } })) })
console.log('P5 the clock jumps 3 s forward in the call:', short(p5))

// P6: every speaker answer is unknown (no "Active communication device" line on this phone).
const w6 = good(); w6.phones.forEach((p) => dumpsIn(p, 0, 450_000, { speakerOff: 'unknown' }))
const p6 = phoneVerdict(evidence(w6))
console.log('P6 the speaker cannot be read:', short(p6), '|', p6.rules[4]!.sentence.slice(0, 200))

// P7: the energy of the last reading, written when the connection closes, is 0 instead of null.
const w7 = good(); w7.phones.forEach((p) => p.lines.push({ ...readings(p).at(-1)!, t: 316_100, s: 306, energy: 0 }))
const p7 = phoneVerdict(evidence(w7))
console.log('P7 energy 0 in the reading after "ended":', short(p7), '|', p7.rules[3]!.sentence.slice(0, 200))

// P8: the same, but its transport is another one.
const w8 = good(); w8.phones.forEach((p) => p.lines.push({ ...readings(p).at(-1)!, t: 316_100, s: 306, up: { proto: 'udp', port: 9 } }))
const p8 = phoneVerdict(evidence(w8))
console.log('P8 another transport in the reading after "ended":', short(p8), '|', p8.rules[2]!.sentence.slice(0, 160))
void find
