// A pair of phones with KNOWN true events. Lines in the order the app writes them (dev/harnessReport.ts at 81efe59c):
// calling/ringing, connecting, connected, readings, tap, ended, one last reading, blocked.
import type { AudioAnswers } from '../../projects/yaarian/scripts/phone-audio-dump.ts'
import type { Dump, Evidence, Span } from '../../projects/yaarian/scripts/phone-fact.ts'
import { readPhoneStream } from '../../projects/yaarian/scripts/phone-line.ts'

export type Rnd = () => number
export const rng = (seed: number): Rnd => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
export const between = (r: Rnd, a: number, b: number): number => a + r() * (b - a)
export const pick = <T>(r: Rnd, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!

export const S = 1000
export const BASE = 1_000_000
const TCP = { proto: 'tcp', port: 17_881 }
export interface RawLine { at: number; k: string; c: number | null; lost?: boolean; [key: string]: unknown }
export interface Stall { from: number; to: number }
/** Times are true times in ms from BASE. */
export interface Plan {
  connect: [number, number][]; // per call: phone 0, phone 1
  tapAt: number[]; // per call
  tapper: number[]; // per call
  endedAfter: [number, number][]; // per call: after the tap, per phone
  releaseAfter: [number, number][];
  hear: [number[], number[]];
  stalls: { phone: number; field: 'bytesUp' | 'bytesDown' | 'energy'; from: number; to: number }[];
  wrong: { phone: number; from: number; to: number; audio: Partial<AudioAnswers> }[];
  timerLate: number; dumpMin: number; dumpMax: number; pause: number; err: number
}
export interface Phone { lines: RawLine[]; dumps: Dump[]; calls: { main: number; block: number }; offset: number; cutAt?: number }
export interface World { phones: Phone[]; server: Evidence['server']; plan: Plan; span: (r: Rnd, at: number) => Span }

export const ON: AudioAnswers = { recording: 'yes', mode: 'communication', speakerOff: 'yes' }
export const OFF: AudioAnswers = { recording: 'no', mode: 'normal', speakerOff: 'unknown' }

export function healthyPlan(r: Rnd): Plan {
  const first = 20 * S, talk = between(r, 301.8 * S, 340 * S)
  const c0: [number, number] = [first, first + between(r, 0, 1500)]
  const end = Math.max(...c0) + talk
  const second = end + between(r, 20 * S, 60 * S)
  const c1: [number, number] = [second + between(r, 0, 1500), second]
  const block = Math.max(...c1) + between(r, 12 * S, 60 * S)
  const hear = (): number[] => [first + 1500 + between(r, 1 * S, 55 * S), end - between(r, 1 * S, 55 * S)]
  // The phone that taps writes ended in the same moment (CallController.retire); the other one after the server.
  const tapper = [pick(r, [0, 1]), pick(r, [0, 1])]
  const after = (k: number): [number, number] => [0, 1].map((i) => (tapper[k] === i ? between(r, 0, 20) : between(r, 30, 1200))) as [number, number]
  return {
    connect: [c0, c1], tapAt: [end, block], tapper,
    endedAfter: [after(0), after(1)],
    releaseAfter: [[between(r, 100, 1500), between(r, 100, 1500)], [between(r, 100, 1500), between(r, 100, 1500)]],
    hear: [hear(), hear()], stalls: [], wrong: [], timerLate: 300, dumpMin: 400, dumpMax: 1500, pause: 500, err: 200,
  }
}

export function audioAt(plan: Plan, phone: number, t: number): AudioAnswers {
  let a = OFF
  plan.connect.forEach((c, k) => { if (t >= c[phone]! - 800 && t < plan.tapAt[k]! + plan.releaseAfter[k]![phone]!) a = ON })
  for (const w of plan.wrong) if (w.phone === phone && t >= w.from && t < w.to) a = { ...a, ...w.audio }
  return a
}

/** What had arrived or been sent at the true time t: 100 per second, less the stalls. */
export function amount(plan: Plan, phone: number, field: 'bytesUp' | 'bytesDown' | 'energy', from: number, t: number): number {
  let held = 0
  for (const s of plan.stalls) if (s.phone === phone && s.field === field) held += Math.max(0, Math.min(t, s.to) - Math.max(from, s.from))
  const ms = t - from - held
  return field === 'energy' ? ms / 100_000 : Math.floor(ms / 10)
}

export function build(plan: Plan, r: Rnd): World {
  const phones = [0, 1].map((i): Phone => {
    const lines: RawLine[] = []
    const phase = (at: number, p: string, c: number, why: string | null = null): void => void lines.push({ at, k: 'phase', p, c, why })
    plan.connect.forEach((con, k) => {
      const c = k + 1, start = con[i]!, tap = plan.tapAt[k]!, ended = tap + plan.endedAfter[k]![i]!
      phase(start - 4000, i === 0 ? 'calling' : 'ringing', c)
      phase(start - 900, 'connecting', c)
      phase(start, 'connected', c)
      const read = (at: number, s: number, mic: boolean): void => void lines.push({
        at, k: 'reading', c, s, up: TCP, down: TCP, bytesUp: amount(plan, i, 'bytesUp', start, at), bytesDown: amount(plan, i, 'bytesDown', start, at), energy: amount(plan, i, 'energy', start, at), mic,
      })
      for (let s = 5; start + s * S < ended; s += 5) {
        const at = start + s * S + between(r, 5, plan.timerLate)
        if (at < ended) read(at, s, true)
      }
      if (plan.tapper[k] === i) lines.push({ at: tap, k: 'tap', b: k === 0 ? 'end' : 'block', c })
      phase(ended, 'ended', c, plan.tapper[k] === i ? 'local' : 'remote')
      // The last reading, when the connection is being closed: nothing is known any more.
      lines.push({ at: ended + between(r, 5, 100), k: 'reading', c, s: Math.floor((ended - start) / S), up: null, down: null, bytesUp: null, bytesDown: null, energy: null, mic: r() < 0.5 ? null : false })
      if (k === 1 && plan.tapper[k] === i) phase(ended + 400, 'blocked', c)
    })
    for (const at of plan.hear[i]!) lines.push({ at, k: 'tap', b: 'hear', c: 1 })
    lines.sort((a, b) => a.at - b.at)
    const dumps: Dump[] = []
    const last = plan.tapAt[1]! + 25 * S
    for (let t = between(r, 0, 1000); t < last;) {
      const to = t + between(r, plan.dumpMin, plan.dumpMax)
      dumps.push({ from: BASE + t, to: BASE + to, audio: audioAt(plan, i, between(r, t, to)) })
      t = to + plan.pause
    }
    return { lines, dumps, calls: { main: 1, block: 2 }, offset: Math.round(between(r, 5, 900) * S) }
  })
  return { phones, plan, server: { mainEnded: true, blockEnded: true, newCallRefused: true }, span: (q, at) => ({ from: BASE + at - q() * plan.err, to: BASE + at + q() * plan.err }) }
}

export function evidenceOf(w: World, r: Rnd): Evidence {
  return {
    server: w.server,
    phones: w.phones.map((p) => {
      const all = [...p.lines].sort((a, b) => a.at - b.at)
      const texts = all.flatMap(({ at, lost, ...line }, k) => lost || (p.cutAt !== undefined && at > p.cutAt) ? [] : [{ at: w.span(r, at), text: `YHARNESS1 ${JSON.stringify({ v: 1, n: k + 1, t: Math.round(at) + p.offset, ...line })}` }])
      return { calls: p.calls, dumps: p.cutAt === undefined ? p.dumps : p.dumps.filter((d) => d.to <= BASE + p.cutAt!), stream: readPhoneStream<Span>(texts) }
    }),
  }
}
