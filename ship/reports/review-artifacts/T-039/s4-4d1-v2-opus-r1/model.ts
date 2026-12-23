// My own model of rules 0 to 7, written from s4-4d1-v2-plan.md, the rulings and the line format BEFORE reading phone-*.ts.
// It does not answer PASS/FAIL/UNKNOWN; it lists what stands against a PASS and what stands against a FAIL of each rule.
//   noPass[r]: reasons for which PASS of rule r would claim more than was shown. Empty = PASS is allowed.
//   fail[r]:   proven breaches. Empty = FAIL is NOT allowed.
export interface Sp { from: number; to: number }
export type Tr = { proto: string; port: number } | null
export interface L {
  n: number; t: number; at: Sp; k: 'phase' | 'reading' | 'tap'; c: number | null
  p?: string; why?: string | null; b?: string
  up?: Tr; down?: Tr; bytesUp?: number | null; bytesDown?: number | null; energy?: number | null; mic?: boolean | null
}
export interface D { from: number; to: number; rec: 'yes' | 'no' | 'unknown'; mode: 'comm' | 'normal' | 'other' | 'unknown'; spk: 'on' | 'off' | 'unknown' }
export interface P { lines: L[]; dumps: D[]; main: number; block: number; restarted: boolean; disorder: boolean }
export interface W { phones: (P | undefined)[]; server: { mainEnded: boolean | null; blockEnded: boolean | null; refused: boolean | null } }
export interface Judged { noPass: string[][]; fail: string[][] }

const S = 1000
interface C { lines: L[]; conn: L | undefined; conns: number; ended: L | undefined; taps: L[]; rs: L[]; lost: number; words: string[] }

function call(p: P | undefined, c: number): C {
  const all = p?.lines ?? []
  const lines = all.filter((l) => l.c === c)
  const ph = (w: string): L[] => lines.filter((l) => l.k === 'phase' && l.p === w)
  let lost = 0
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1]!, b = all[i]!
    if (b.n >= (lines[0]?.n ?? Infinity) && a.n <= (lines.at(-1)?.n ?? -1)) lost += Math.max(0, b.n - a.n - 1)
  }
  return { lines, conn: ph('connected')[0], conns: ph('connected').length, ended: ph('ended')[0], taps: lines.filter((l) => l.k === 'tap'), rs: lines.filter((l) => l.k === 'reading'), lost, words: lines.filter((l) => l.k === 'phase').map((l) => l.p!) }
}
const off = (d: D): boolean => d.rec === 'no' && d.mode === 'normal'
const onAny = (d: D): boolean => d.rec === 'yes' || d.mode === 'comm'

/** The phone's own clock when the computer's moment `at` happened: from all lines of that phone (one offset per app start). */
function onPhone(p: P, at: Sp): Sp {
  let lo = -Infinity, hi = Infinity
  for (const l of p.lines) { lo = Math.max(lo, l.at.from - l.t); hi = Math.min(hi, l.at.to - l.t) }
  if (lo > hi) return { from: -Infinity, to: Infinity }
  return { from: at.from - hi, to: at.to - lo }
}

export function judgeModel(w: W): Judged {
  const noPass: string[][] = Array.from({ length: 8 }, () => [])
  const fail: string[][] = Array.from({ length: 8 }, () => [])
  const no = (r: number, s: string): void => { noPass[r]!.push(s) }
  const bad = (r: number, s: string): void => { fail[r]!.push(s); noPass[r]!.push(`FAIL ${s}`) }
  const ps = [w.phones[0], w.phones[1]]
  const main = ps.map((p) => call(p, p?.main ?? -1)), block = ps.map((p) => call(p, p?.block ?? -1))
  const missing = ps.some((p) => p === undefined || p.lines.length === 0)
  if (missing) for (let r = 0; r < 8; r++) no(r, 'a phone is missing')

  // Rule 0
  ps.forEach((p, i) => {
    if (p === undefined) return
    if (p.restarted) no(0, `p${i} restarted`)
    if (p.disorder) no(0, `p${i} disorder`)
    for (const [name, k] of [['main', main[i]!], ['block', block[i]!]] as const) {
      if (k.lost > 3) no(0, `p${i} ${name} lost ${k.lost}`)
      if (k.conn === undefined) no(0, `p${i} ${name} never connected`)
    }
    const m = main[i]!, b = block[i]!
    if (!(p.main < p.block)) no(0, `p${i} call numbers`)
    if (m.ended === undefined || b.conn === undefined || b.conn.n < m.ended.n) no(0, `p${i} order of calls`)
    const lo = m.lines[0]?.n ?? 0, hi = b.lines.at(-1)?.n ?? 0
    if (p.lines.some((l) => l.p === 'stopped' && l.n >= lo && l.n <= hi)) no(0, `p${i} stopped inside`)
  })
  if (!missing && JSON.stringify(ps[0]!.lines.map((l) => [l.n, l.t, l.k])) === JSON.stringify(ps[1]!.lines.map((l) => [l.n, l.t, l.k]))) no(0, 'the same record twice')

  // Who tapped what, first tap of a kind inside a live call
  const live = (k: C, x: L): boolean => k.conn !== undefined && x.n > k.conn.n && (k.ended === undefined || x.n < k.ended.n)
  const tapOf = (ks: C[], word: string): { i: number; tap: L }[] => ks.flatMap((k, i) => { const x = k.taps.find((y) => y.b === word && live(k, y)); return x === undefined ? [] : [{ i, tap: x }] })

  // Talking of the main call
  const endTaps = tapOf(main, 'end')
  const anyStop = main.flatMap((k, i) => { const x = k.taps.find((y) => (y.b === 'end' || y.b === 'block') && live(k, y)); return x === undefined ? [] : [{ i, tap: x }] })
  const start: Sp | undefined = main.every((k) => k.conn !== undefined) ? { from: Math.max(...main.map((k) => k.conn!.at.from)), to: Math.max(...main.map((k) => k.conn!.at.to)) } : undefined
  const stop: Sp | undefined = anyStop.length === 0 ? undefined : { from: Math.min(...anyStop.map((x) => x.tap.at.from)), to: Math.min(...anyStop.map((x) => x.tap.at.to)) }

  // Rule 1
  main.forEach((k, i) => {
    if (k.conns > 1) bad(1, `p${i} connected twice`)
    if (k.ended?.why === 'lost') bad(1, `p${i} lost`)
    if (k.conns === 0) no(1, `p${i} not connected`)
    if (k.lost > 3) no(1, `p${i} lines missing`)
  })
  if (start === undefined || stop === undefined) no(1, 'talking not known')
  else {
    const held = main.map((k, i): Sp => {
      const own = anyStop.find((x) => x.i === i)
      if (own !== undefined && anyStop.length === 1) return { from: own.tap.t - k.conn!.t, to: own.tap.t - k.conn!.t }
      return { from: stop.from - k.conn!.at.to, to: stop.to - k.conn!.at.from }
    })
    if (Math.min(...held.map((h) => h.from)) < 298 * S) no(1, `held ${held.map((h) => h.from).join('/')}`)
    if (Math.max(...held.map((h) => h.from)) < 300 * S) no(1, `longest ${held.map((h) => h.from).join('/')}`)
  }
  // Ended short without any tap is a FAIL
  if (anyStop.length === 0 && main.some((k) => k.conn !== undefined && k.ended !== undefined && k.ended.t - k.conn.t < 298 * S)) bad(1, 'ended short without a tap')

  // Rules 2 and 3, on the phone's own clock
  ps.forEach((p, i) => {
    const k = main[i]!
    if (p === undefined || k.conn === undefined) { no(2, `p${i} no call`); no(3, `p${i} no call`); return }
    const own = anyStop.find((x) => x.i === i)
    const est = stop === undefined ? undefined : onPhone(p, stop)
    const endLo = own?.tap.t ?? Math.min(est?.from ?? Infinity, k.ended?.t ?? Infinity) // talking certainly lasted until here
    const endHi = own?.tap.t ?? Math.min(est?.to ?? Infinity, k.ended?.t ?? Infinity) // and certainly not beyond here
    if (!Number.isFinite(endLo)) { no(3, `p${i} end of talking not known`) }
    const beforeEnd = k.rs.filter((r) => k.ended === undefined || r.n < k.ended.n)
    for (const d of ['up', 'down'] as const) {
      const known = beforeEnd.filter((r) => r[d] !== null && r[d] !== undefined)
      if (known.length < 48) no(2, `p${i} ${d} ${known.length} known`)
      if (known.some((r) => r[d]!.proto !== 'tcp' || r[d]!.port !== 17881)) bad(2, `p${i} ${d} other transport`)
    }
    for (const f of ['bytesUp', 'bytesDown'] as const) {
      const pts = beforeEnd.filter((r) => r[f] !== null && r[f] !== undefined).map((r) => ({ t: r.t, v: r[f]! }))
      for (let j = 1; j < pts.length; j++) if (pts[j]!.v < pts[j - 1]!.v && pts[j]!.t <= endHi) no(3, `p${i} ${f} fell`)
      const lo = k.conn.t, W15 = 15_500 // the granted slack of 0.5 s
      const inTalk = pts.filter((q) => q.t <= endLo)
      const grew = (a: number, b: number): boolean => { const q = inTalk.filter((x) => x.t >= a && x.t <= b); return q.length >= 2 && q[0]!.v !== q.at(-1)!.v }
      // windows that begin just after a reading, at the start, and the one that ends with the talking
      const starts = [lo, endLo - W15, ...inTalk.map((q) => q.t + 1)].filter((a) => a >= lo && a + W15 <= endLo)
      for (const a of starts) if (!grew(a, a + W15)) { no(3, `p${i} ${f} no growth shown ${a - lo}..`); break }
      for (let x = 0; x < pts.length; x++) for (let y = x + 1; y < pts.length; y++) {
        if (pts[y]!.v < pts[y - 1]!.v) break
        if (pts[y]!.v === pts[x]!.v && pts[y]!.t - pts[x]!.t >= 15 * S && pts[y]!.t <= endHi) { bad(3, `p${i} ${f} stood still ${pts[y]!.t - pts[x]!.t}`); x = pts.length; break }
      }
      const first = pts[0]
      if (first !== undefined && first.v === 0) { const z = pts.filter((q) => q.v === 0).at(-1)!; if (z.t - lo >= 15 * S) bad(3, `p${i} ${f} zero for the first ${z.t - lo}`) }
    }
    // taps
    const hears = k.taps.filter((x) => x.b === 'hear' && x.n > k.conn!.n && x.t <= endHi)
    const goodTap = (x: L): boolean => {
      const next = beforeEnd.find((r) => r.t >= x.t && r.n > x.n)
      if (next !== undefined) return typeof next.energy === 'number' && next.energy > 0
      const back = beforeEnd.filter((r) => typeof r.energy === 'number' && r.t >= x.t - 60 * S && r.t <= x.t)
      return back.length >= 2 && back.at(-1)!.energy! > back[0]!.energy!
    }
    const good = hears.filter(goodTap)
    const firstMin = good.filter((x) => x.t - k.conn!.t <= 60 * S), lastMin = good.filter((x) => endHi - x.t <= 60 * S)
    if (firstMin.length === 0) no(3, `p${i} no good tap in the first minute`)
    if (lastMin.length === 0) no(3, `p${i} no good tap in the last minute`)
    else {
      const grown = lastMin.some((x) => { const es = beforeEnd.filter((r) => typeof r.energy === 'number' && r.t >= x.t - 60 * S && r.t <= x.t + 6 * S); return es.length >= 2 && es.at(-1)!.energy! > es[0]!.energy! })
      if (!grown) no(3, `p${i} energy did not grow before the last tap`)
    }
    const es = beforeEnd.filter((r) => typeof r.energy === 'number')
    if (es.length >= 2 && es.every((r) => r.energy === es[0]!.energy)) bad(3, `p${i} silence`)
    const said = beforeEnd.filter((r) => r.t <= endHi)
    if (said.some((r) => r.mic === false && r.t <= endLo)) bad(3, `p${i} mic false`)
    if (said.length === 0 || said.filter((r) => r.t <= endLo).some((r) => r.mic !== true)) no(3, `p${i} mic not known`)
  })

  // Rule 4
  ps.forEach((p, i) => {
    if (p === undefined) return
    if (start === undefined || stop === undefined) { no(4, 'talking not known'); return }
    const inside = p.dumps.filter((d) => d.from >= start.to && d.to <= stop.from)
    const maybe = p.dumps.filter((d) => d.to >= start.from && d.from <= stop.to)
    void maybe
    for (const d of inside) {
      if (d.rec === 'no' || d.mode === 'normal' || d.mode === 'other' || d.spk === 'on') bad(4, `p${i} wrong at ${d.from}`)
      else if (d.rec !== 'yes' || d.mode !== 'comm' || d.spk !== 'off') no(4, `p${i} unread at ${d.from}`)
    }
    let last = start.to
    for (const d of inside) { if (d.from - last > 5 * S) no(4, `p${i} hole ${d.from - last}`); last = Math.max(last, d.to) }
    if (stop.from - last > 5 * S) no(4, `p${i} hole at the end`)
    if (inside.length === 0) no(4, `p${i} no dump`)
  })

  // Rules 5 and 6
  for (const [r, ks, word] of [[5, main, 'end'], [6, block, 'block']] as const) {
    const taps = tapOf(ks, word)
    const others = tapOf(ks, word === 'end' ? 'block' : 'end')
    if (taps.length !== 1) { no(r, `${taps.length} phones tapped ${word}`) }
    if (others.length > 0) no(r, 'another stop tap in this call')
    if (w.server[word === 'end' ? 'mainEnded' : 'blockEnded'] === false) bad(r, 'server: not ended')
    if (w.server[word === 'end' ? 'mainEnded' : 'blockEnded'] !== true) no(r, 'server not heard')
    if (word === 'block') { if (w.server.refused === false) bad(r, 'server allowed a new call'); if (w.server.refused !== true) no(r, 'refusal not heard') }
    const one = taps[0]
    if (one === undefined) continue
    // with two tappers the first of both is what counts
    const at: Sp = { from: Math.min(...taps.map((x) => x.tap.at.from)), to: Math.min(...taps.map((x) => x.tap.at.to)) }
    ps.forEach((p, i) => {
      if (p === undefined) return
      const k = ks[i]!
      const before = p.dumps.filter((d) => d.to <= at.from).at(-1)
      if (before === undefined || before.rec !== 'yes' || at.from - before.from > 7 * S) no(r, `p${i} not shown on before the tap`)
      if (k.ended === undefined) no(r, `p${i} no ended`)
      else {
        const same = one.i === i && taps.length === 1
        const lo = same ? k.ended.t - one.tap.t : k.ended.at.from - at.to, hi = same ? k.ended.t - one.tap.t : k.ended.at.to - at.from
        if (lo > 5 * S) bad(r, `p${i} ended late ${lo}`)
        if (hi > 5 * S) no(r, `p${i} ended maybe late ${hi}`)
        if (k.ended.why !== (one.i === i ? 'local' : 'remote')) no(r, `p${i} ended ${k.ended.why}`)
      }
      // the next call of this phone: from its first line on the microphone may be on again
      const lastN = k.lines.at(-1)?.n ?? 0
      const next = p.lines.find((l) => l.n > lastN && l.c !== null && l.c > (k.lines[0]?.c ?? 0))
      const until = Math.min(next?.at.from ?? Infinity, Infinity)
      const after = p.dumps.filter((d) => d.from >= at.from && d.to < until)
      const until10 = after.filter((d) => d.from <= at.to + 10 * S)
      const firstOff = after.find((d) => off(d) && d.from >= at.from)
      if (firstOff === undefined || firstOff.to > at.from + 5 * S) no(r, `p${i} not shown off within 5 s`)
      for (const d of after) {
        if (d.from > at.to + 15 * S) continue
        if (onAny(d) && d.from > at.to + 5 * S) bad(r, `p${i} on ${d.from - at.to} after the tap`)
        if (firstOff !== undefined && d.from >= firstOff.to && onAny(d)) bad(r, `p${i} on again`)
      }
      if (firstOff !== undefined) {
        let last = firstOff.to
        for (const d of until10.filter((x) => x.from >= firstOff.to)) {
          if (!off(d)) no(r, `p${i} not clearly off at ${d.from}`)
          if (d.from - last > 2_500) no(r, `p${i} hole ${d.from - last}`)
          last = d.to
        }
        if (at.from + 10 * S - last > 2_500) no(r, `p${i} hole up to 10 s`)
      }
    })
  }

  // Rule 7
  ps.forEach((p, i) => {
    if (p === undefined) return
    for (const [name, k] of [['main', main[i]!], ['block', block[i]!]] as const) {
      if (k.ended === undefined) { no(7, `p${i} ${name} no ended`); continue }
      const e = k.ended.at
      const next = p.lines.find((l) => l.n > k.ended!.n && l.c !== null && l.c > (k.lines[0]?.c ?? 0))
      const until = next?.at.from ?? Infinity
      const ds = p.dumps.filter((d) => d.from >= e.to + 10 * S && d.to <= e.from + 20 * S && d.to < until)
      if (!ds.some(off)) no(7, `p${i} ${name} no clear off dump at 10 s`)
      if (ds.some((d) => d.rec === 'yes')) bad(7, `p${i} ${name} recording at 10 s`)
    }
  })
  return { noPass, fail }
}
