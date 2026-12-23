// My own model of the seven rules, written BEFORE reading the code or the first reviewer's model.
// Source: harness.md section 4, line-format.md (with D-435), fix1-brief (rulings 1111..1120).
// `why(obs)` lists every reason for which PASS would be a claim that was not shown. Empty list = PASS is allowed.
// All times are ms. `at` = arrival on the computer (computer clock), `t` = phone clock inside the line.

export type Proto = { proto: "tcp" | "udp" | "tls"; port: number } | null;
export type Line =
  | { n: number; t: number; k: "phase"; p: string; c: number | null; why: string | null }
  | { n: number; t: number; k: "reading"; c: number; s: number; up: Proto; down: Proto; bytesUp: number | null; bytesDown: number | null; energy: number | null; mic: boolean | null }
  | { n: number; t: number; k: "tap"; c: number | null; b: string };
export interface Dump { from: number; to: number; clear: boolean; rec: boolean; comm: boolean; speaker: boolean }
export interface PhoneObs { lines: { at: number; line: Line }[]; dumps: Dump[] }
export interface Obs {
  phones: PhoneObs[];
  expected: 1 | 2;
  tone: { counting: number; silent: number } | null; // what the tone peer measured, linear level
  refused: boolean | null; // server refused a new call after the block
}
export interface Limits { hold: number; offMs: number; toneRatio: number }

export const STRICT: Limits = { hold: 298_000, offMs: 4_500, toneRatio: 2 };
const TCP = 17881;

interface Call { c: number; up: number; upAt: number; down: number; downAt: number; end: string | null; lines: { at: number; line: Line }[] }

function dedupe(lines: PhoneObs["lines"]): PhoneObs["lines"] {
  const seen = new Set<string>();
  return lines.filter(({ line }) => { const key = JSON.stringify(line); if (seen.has(key)) return false; seen.add(key); return true; });
}

function calls(p: PhoneObs, bad: string[], who: string): Call[] {
  const lines = dedupe(p.lines);
  const out: Call[] = [];
  let lastN = 0;
  for (const { line } of lines) {
    if (line.n <= lastN) bad.push(`${who}: n went back (restart or disorder)`);
    lastN = Math.max(lastN, line.n);
  }
  const ids = [...new Set(lines.map((l) => l.line.c).filter((c): c is number => c !== null))];
  for (const c of ids) {
    const mine = lines.filter((l) => l.line.c === c);
    const phases = mine.filter((l) => l.line.k === "phase") as { at: number; line: Extract<Line, { k: "phase" }> }[];
    const words = phases.map((x) => x.line.p);
    const shape = words.filter((w) => w !== "blocked").join(",");
    const ok = /^((calling|ringing),)?(connecting,)?connected,ended$/.test(shape);
    const con = phases.find((x) => x.line.p === "connected");
    const end = phases.find((x) => x.line.p === "ended");
    if (con === undefined && end === undefined) continue;
    if (!ok) bad.push(`${who} call ${c}: phases ${shape}`);
    if (con === undefined || end === undefined) continue;
    const first = lines.indexOf(mine[0]!), last = lines.lastIndexOf(mine[mine.length - 1]!);
    let missing = 0;
    for (let i = first + 1; i <= last; i++) missing += Math.max(0, lines[i]!.line.n - lines[i - 1]!.line.n - 1);
    if (missing > 3) bad.push(`${who} call ${c}: ${missing} lines missing`);
    out.push({ c, up: con.line.t, upAt: con.at, down: end.line.t, downAt: end.at, end: end.line.why, lines: mine });
  }
  return out;
}

const isOff = (d: Dump) => d.clear && !d.rec && !d.comm;
const isOn = (d: Dump) => d.clear && d.rec && d.comm && !d.speaker;

function longCall(p: PhoneObs, k: Call, lim: Limits, who: string, bad: string[]): void {
  if (k.down - k.up < lim.hold) bad.push(`${who}: held ${k.down - k.up} ms`);
  const rs = k.lines.map((l) => l.line).filter((l): l is Extract<Line, { k: "reading" }> => l.k === "reading");
  for (const dir of ["up", "down"] as const) {
    const known = rs.filter((r) => r[dir] !== null);
    if (known.length < 48) bad.push(`${who}: ${dir} known ${known.length}`);
    if (known.some((r) => r[dir]!.proto !== "tcp" || r[dir]!.port !== TCP)) bad.push(`${who}: ${dir} other transport`);
  }
  for (const f of ["bytesUp", "bytesDown"] as const) {
    const pts = rs.filter((r) => r[f] !== null).map((r) => ({ s: r.s, v: r[f]! }));
    for (let i = 1; i < pts.length; i++) if (pts[i]!.v < pts[i - 1]!.v) bad.push(`${who}: ${f} fell`);
    // Every 15-second window has two known values and the later one is larger. A window of 15 s with 5 s readings has 3 to 4.
    for (let w = 0; w + 15 <= Math.floor((k.down - k.up) / 1000); w += 15) {
      const before = pts.filter((q) => q.s <= w + 1).pop() ?? { s: 0, v: 0 };
      const after = pts.filter((q) => q.s > w + 1 && q.s <= w + 16).pop();
      if (after === undefined || after.v <= before.v) bad.push(`${who}: ${f} did not grow in window ${w}`);
    }
  }
  const hear = k.lines.filter((l) => l.line.k === "tap" && l.line.b === "hear" && l.line.t >= k.up && l.line.t <= k.down).map((l) => l.line.t);
  const firstTap = hear.find((t) => t - k.up <= 60_000);
  const lastTap = hear.filter((t) => k.down - t <= 60_000).pop();
  if (firstTap === undefined || lastTap === undefined) bad.push(`${who}: hear tap missing`);
  const en = rs.filter((r) => r.energy !== null);
  if (en.length < 2 || en[en.length - 1]!.energy! <= en[0]!.energy!) bad.push(`${who}: energy did not grow`);
}

function everyCall(p: PhoneObs, k: Call, who: string, bad: string[]): void {
  const rs = k.lines.map((l) => l.line).filter((l): l is Extract<Line, { k: "reading" }> => l.k === "reading");
  if (rs.some((r) => r.mic === false && r.t < k.down)) bad.push(`${who} call ${k.c}: mic false`);
  // A dump wholly inside the call (2 s of settling, 1 s of late line) must be on; at least one must exist.
  const inside = p.dumps.filter((d) => d.from >= k.upAt + 2_000 && d.to <= k.downAt - 1_500);
  const clear = inside.filter((d) => d.clear);
  if (clear.length === 0) bad.push(`${who} call ${k.c}: no clear dump inside`);
  if (clear.some((d) => !isOn(d))) bad.push(`${who} call ${k.c}: not on inside`);
  // Rule 7: a dump that ENDED at or after 10 s shows off; and nothing on between "off" and then.
  const later = p.dumps.filter((d) => d.to >= k.downAt + 10_000 && d.from <= k.downAt + 20_000);
  if (!later.some(isOff)) bad.push(`${who} call ${k.c}: nothing shown at 10 s`);
  if (p.dumps.some((d) => d.clear && d.rec && d.from >= k.downAt + 5_000 && d.to <= k.downAt + 10_000)) bad.push(`${who} call ${k.c}: on again before 10 s`);
}

/** End or Block: on both phones, off within the limit after the tap arrived, and the call ended within it. */
function stops(obs: Obs, ks: Call[], tapWord: "end" | "block", lim: Limits, bad: string[]): boolean {
  let tapAt: number | null = null;
  obs.phones.forEach((p, i) => {
    const k = ks[i]!;
    for (const { at, line } of k.lines) if (line.k === "tap" && line.b === tapWord && line.t >= k.up && line.t <= k.down) tapAt = tapAt === null ? at : Math.min(tapAt, at);
  });
  if (tapAt === null) return false;
  const start: number = tapAt;
  obs.phones.forEach((p, i) => {
    if (ks[i]!.downAt - start > lim.offMs) bad.push(`phone ${i + 1}: ended ${ks[i]!.downAt - start} ms after ${tapWord}`);
    if (!p.dumps.some((d) => isOff(d) && d.from >= start && d.to <= start + lim.offMs)) bad.push(`phone ${i + 1}: not shown off in time after ${tapWord}`);
  });
  return true;
}

export function why(obs: Obs, lim: Limits = STRICT): string[] {
  const bad: string[] = [];
  if (obs.phones.length !== obs.expected) bad.push("number of phones");
  if (obs.phones.some((p) => p.lines.length === 0 || p.dumps.length === 0)) bad.push("a phone said nothing");
  if (bad.length > 0) return bad;
  const per = obs.phones.map((p, i) => calls(p, bad, `phone ${i + 1}`));
  const count = per[0]!.length;
  if (per.some((x) => x.length !== count)) { bad.push("calls differ"); return bad; }
  if (count === 0) { bad.push("no call"); return bad; }
  let long = false, ended = false, blocked = false;
  for (let i = 0; i < count; i++) {
    const ks = per.map((x) => x[i]!);
    if (ks.some((k) => k.end !== "local" && k.end !== "remote")) bad.push(`call ${i + 1}: ended by ${ks.map((k) => k.end).join("/")}`);
    obs.phones.forEach((p, j) => everyCall(p, ks[j]!, `phone ${j + 1}`, bad));
    if (ks.some((k) => k.down - k.up > 150_000)) { long = true; ks.forEach((k, j) => longCall(obs.phones[j]!, k, lim, `phone ${j + 1}`, bad)); }
    if (stops(obs, ks, "end", lim, bad)) ended = true;
    if (stops(obs, ks, "block", lim, bad)) blocked = true;
  }
  if (!long) bad.push("no long call");
  if (!ended) bad.push("End not shown");
  if (!blocked) bad.push("Block not shown");
  if (obs.refused !== true) bad.push("refusal after the block not shown");
  if (obs.expected === 1 && (obs.tone === null || !(obs.tone.counting >= lim.toneRatio * obs.tone.silent) || obs.tone.counting <= 0)) bad.push("tone peer did not hear the phone");
  return bad;
}
