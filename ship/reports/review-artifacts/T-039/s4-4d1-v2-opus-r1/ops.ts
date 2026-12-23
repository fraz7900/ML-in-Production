import { BASE, S, between, pick, type Plan, type Rnd, type World } from './sim.ts'

export type Op = [string, (r: Rnd, plan: Plan) => void]
const inTalk = (r: Rnd, p: Plan): number => between(r, p.connect[0]![0] - 3 * S, p.tapAt[0]! + 3 * S)
export const planOps: Op[] = [
  ['short', (r, p) => { const d = between(r, 0.3, 60) * S; const over = p.tapAt[0]! - Math.max(...p.connect[0]!) - 300 * S; const cut = d + over; p.tapAt[0]! -= cut; p.connect[1]![0] -= cut; p.connect[1]![1] -= cut; p.tapAt[1]! -= cut; p.hear.forEach((h) => (h[1]! -= cut)) }],
  ['release late', (r, p) => { p.releaseAfter[pick(r, [0, 1])]![pick(r, [0, 1])] = between(r, 2, 14) * S }],
  ['ended late', (r, p) => { p.endedAfter[pick(r, [0, 1])]![pick(r, [0, 1])] = between(r, 2, 9) * S }],
  ['stall', (r, p) => { const from = inTalk(r, p); p.stalls.push({ phone: pick(r, [0, 1]), field: pick(r, ['bytesUp', 'bytesDown'] as const), from, to: from + between(r, 6, 30) * S }) }],
  ['no sound from', (r, p) => { p.stalls.push({ phone: pick(r, [0, 1]), field: 'energy', from: inTalk(r, p), to: 1e9 }) }],
  ['no sound until', (r, p) => { p.stalls.push({ phone: pick(r, [0, 1]), field: 'energy', from: 0, to: inTalk(r, p) }) }],
  ['wrong audio', (r, p) => { const from = r() < 0.5 ? inTalk(r, p) : p.tapAt[pick(r, [0, 1])]! + between(r, -8, 14) * S; p.wrong.push({ phone: pick(r, [0, 1]), from, to: from + between(r, 0.3, 12) * S, audio: pick(r, [{ recording: 'no' }, { speakerOff: 'no' }, { mode: 'normal' }, { mode: 'other' }, { recording: 'yes', mode: 'communication' }, { recording: 'no', mode: 'normal' }] as const) }) }],
  ['hear moved', (r, p) => { p.hear[pick(r, [0, 1])]![pick(r, [0, 1])] = inTalk(r, p) }],
  ['next call soon', (r, p) => { const by = p.connect[1]![1] - p.tapAt[0]! - between(r, 4.5, 16) * S; p.connect[1]![0] -= by; p.connect[1]![1] -= by; p.tapAt[1]! -= by }],
  ['wide spans', (r, p) => { p.err = between(r, 200, 6000) }],
  ['slow dumps', (r, p) => { p.dumpMax = between(r, 1500, 4000) }],
]
export type WOp = [string, (r: Rnd, w: World) => void]
export const worldOps: WOp[] = [
  ['nulls', (r, w) => { const p = pick(r, w.phones), f = pick(r, [['bytesUp', 'up'], ['bytesDown', 'down'], ['energy'], ['mic'], ['bytesUp', 'bytesDown', 'up', 'down', 'energy']]), share = r() < 0.5 ? r() * 0.3 : 0, from = inTalk(r, w.plan), len = between(r, 0, 80) * S; for (const l of p.lines) if (l.k === 'reading' && (r() < share || (l.at >= from && l.at < from + len))) for (const x of f) l[x] = null }],
  ['lines lost', (r, w) => { const p = pick(r, w.phones); const at = Math.floor(r() * p.lines.length), k = 1 + Math.floor(r() * 5); p.lines.slice(at, at + k).forEach((l) => (l.lost = true)) }],
  ['a stop tap line lost', (r, w) => { const b = pick(r, ['end', 'block']); for (const p of w.phones) for (const l of p.lines) if (l.b === b) l.lost = true }],
  ['cable out', (r, w) => { pick(r, w.phones).cutAt = between(r, 0, w.plan.tapAt[1]! + 20 * S) }],
  ['phone missing', (r, w) => { if (r() < 0.5) w.phones.pop(); else w.phones.shift() }],
  ['dumps missing', (r, w) => { const p = pick(r, w.phones), from = BASE + (r() < 0.5 ? inTalk(r, w.plan) : w.plan.tapAt[pick(r, [0, 1])]! + between(r, -8, 14) * S), to = from + between(r, 0.5, 9) * S; p.dumps = p.dumps.filter((d) => d.from < from || d.from >= to) }],
  ['dumps unread', (r, w) => { const p = pick(r, w.phones), x = pick(r, ['recording', 'mode', 'speakerOff'] as const), from = BASE + (r() < 0.5 ? inTalk(r, w.plan) : w.plan.tapAt[pick(r, [0, 1])]! + between(r, -8, 14) * S), to = from + between(r, 0.5, 6) * S; p.dumps = p.dumps.map((d) => d.from < from || d.from >= to ? d : { ...d, audio: { ...d.audio, [x]: 'unknown' } }) }],
  ['both tap', (r, w) => { const k = pick(r, [0, 1]), o = 1 - w.plan.tapper[k]!; w.phones[o]?.lines.push({ at: w.plan.tapAt[k]! + between(r, 0, 1.5) * S, k: 'tap', b: k === 0 ? 'end' : 'block', c: k + 1 }) }],
  ['other word', (r, w) => { const e = pick(r, pick(r, w.phones).lines.filter((l) => l.p === 'ended')); if (e) e.why = pick(r, ['local', 'remote', 'lost', 'missed']) }],
  ['transport', (r, w) => { const e = pick(r, pick(r, w.phones).lines.filter((l) => l.k === 'reading' && l.up !== null)); if (e) e.up = pick(r, [{ proto: 'udp', port: 17_881 }, { proto: 'tcp', port: 443 }]) }],
  ['mic false', (r, w) => { const e = pick(r, pick(r, w.phones).lines.filter((l) => l.k === 'reading' && l.mic !== null)); if (e) e.mic = false }],
  ['server', (r, w) => { w.server = { ...w.server, [pick(r, ['mainEnded', 'blockEnded', 'newCallRefused'])]: pick(r, [null, false]) } }],
  ['stopped', (r, w) => { const p = pick(r, w.phones); p.lines.push({ at: inTalk(r, w.plan), k: 'phase', p: 'stopped', c: 1, why: 'no_connection' }) }],
]

