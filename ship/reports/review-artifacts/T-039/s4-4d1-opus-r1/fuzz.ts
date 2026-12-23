// A: random damage; a strict model of the seven rules (written from the design, not from the code) against the code's PASS.
// B: random healthy runs with ordinary delays; every FAIL or UNKNOWN is counted by rule.
import { build, judge, OFF, ON, plain, type L, type P, type Shape, type W } from "./world.js";

let seed = Number(process.argv[2] ?? 1);
const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const between = (a: number, b: number) => a + rnd() * (b - a);
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const round = Math.round;

function healthy(): W {
  const c1 = round(between(8_000, 12_000)), c1b = c1 + round(between(-1_500, 1_500));
  const end = Math.max(c1, c1b) + round(between(301_000, 330_000));
  const c2 = end + round(between(20_000, 60_000)), block = c2 + round(between(10_000, 40_000));
  const slow = rnd() < 0.05;
  const shape: Shape = {
    ...plain(), connected: [c1, c1b], endTap: end, release: [round(between(20, 900)), round(between(50, 1500))], ended: [round(between(20, 900)), round(between(50, 2000))],
    connected2: [c2, c2 + round(between(-1000, 1000))], blockTap: block, release2: [round(between(20, 900)), round(between(50, 1500))], ended2: [round(between(20, 900)), round(between(50, 2000))],
    late: () => round(rnd() < 0.05 ? between(200, 3000) : between(5, 80)), dumpMs: () => round(slow && rnd() < 0.01 ? between(400, 1500) : between(60, 350)),
    hearFirst: [c1 + 15_000, c1b + 30_000], hearLast: [end - 12_000, end - 20_000],
  };
  return build(shape);
}

type S = "yes" | "no" | "open";
/** Which rules do not hold in this world, by the design's words. True times, no lateness. */
function broken(w: W): string[] {
  const out: string[] = [];
  const find = (p: P, k: string, c: number, v: string) => p.lines.filter((l) => l.k === k && l.c === c && (l.p === v || l.b === v));
  if (w.phones.length !== 2) out.push("0 two phones");
  const tapOf = (c: number, b: string) => Math.min(...w.phones.flatMap((p) => find(p, "tap", c, b).map((l) => l.t + p.offset)));
  for (const [i, p] of w.phones.entries()) {
    const T = (l: L) => l.t + p.offset;
    const say = (s: string) => out.push(`${s} (p${i + 1})`);
    for (const [c, b, rule] of [[1, "end", 5], [2, "block", 6]] as const) {
      const con = find(p, "phase", c, "connected"), end = find(p, "phase", c, "ended"), tap = tapOf(c, b);
      if (con.length !== 1 || end.length !== 1) { say(`${c === 1 ? 1 : 6} connected and ended exactly once`); continue; }
      const from = T(con[0]!), to = T(end[0]!);
      if (c === 1 && to - from < 300_000) say("1 300 s");
      if (!["local", "remote"].includes(end[0]!.why)) say(`${c === 1 ? 1 : 6} ended why`);
      if (!(tap > from && tap <= to + 1000)) say(`${rule} the tap ended a live call`);
      if (to > tap + 5000) say(`${rule} ended within 5 s`);
      const win = p.dumps.filter((d) => d.at >= tap && d.at <= tap + 5000);
      const lastOn = win.filter((d) => d.audio.recording !== "no" || d.audio.mode !== "normal").at(-1)?.at ?? -1;
      const lastOff = win.filter((d) => d.audio.recording === "no" && d.audio.mode === "normal").at(-1)?.at ?? -2;
      if (lastOff < lastOn || lastOff < 0) say(`${rule} released within 5 s and stays so`);
      const ten = p.dumps.filter((d) => d.at >= tap + 10_000 && d.at < tap + 15_000);
      if (ten.length === 0 || ten.some((d) => d.audio.recording !== "no")) say(`7 off after call ${c}`);
      if (c === 2) { if (!p.dumps.some((d) => d.at > from && d.at < tap && d.audio.recording === "yes")) say("6 seen on"); continue; }
      const during = p.dumps.filter((d) => d.at >= from + 3500 && d.at < Math.min(tap, to));
      if (during.some((d) => d.audio.recording !== "yes" || d.audio.mode !== "communication" || d.audio.speakerOff !== "yes")) say("4 every dump");
      const at = [from + 3000, ...during.map((d) => d.at), Math.min(tap, to)];
      if (at.some((x, k) => k > 0 && x - at[k - 1]! > 6000)) say("4 dumps cover the call");
      const rs = p.lines.filter((l) => l.k === "reading" && l.c === 1);
      for (const way of ["up", "down"]) {
        const known = rs.filter((r) => r[way] !== null);
        if (known.some((r) => r[way].proto !== "tcp" || r[way].port !== 17881)) say("2 tcp only");
        if (new Set(known.map((r) => round(r.s / 5))).size < 48) say("2 48 known");
      }
      for (const f of ["bytesUp", "bytesDown"]) {
        const bad = rs.some((r, k) => r[f] === null || (k > 0 && rs[k - 1]![f] !== null && r[f] < rs[k - 1]![f]));
        let still = false;
        for (let k = 3; k < rs.length; k++) if (rs[k]![f] !== null && rs[k]![f] === rs[k - 3]![f] && rs[k]!.s - rs[k - 3]!.s >= 15) still = true;
        const hole = rs.some((r, k) => k > 0 && r.s - rs[k - 1]!.s > 15);
        if (bad || still || hole || rs.length === 0 || rs[0]!.s > 15 || rs.at(-1)!.s < 285) say(`3 ${f}`);
      }
      const hear = find(p, "tap", 1, "hear").map(T).filter((t) => t >= from && t <= to);
      if (!hear.some((t) => t <= from + 60_000) || !hear.some((t) => t >= to - 90_000 && t >= from + 239_000)) say("3 hear taps");
    }
  }
  for (const k of ["mainEnded", "blockEnded", "newCallRefused"]) if (w.server[k] !== true) out.push(`5 server ${k}`);
  return out;
}

function damage(w: W): string {
  const p = pick(w.phones);
  const rs = p.lines.filter((l) => l.k === "reading");
  const resort = () => p.lines.sort((a, b) => a.t - b.t);
  const span = (from: number, to: number, audio: typeof ON | null, ps = [p]) => {
    for (const q of ps) q.dumps = q.dumps.flatMap((d) => (d.at < from || d.at >= to ? [d] : audio ? [{ at: d.at, audio }] : []));
  };
  const any = () => p.offset + between(0, 440_000);
  const end = (c: number) => p.lines.find((l) => l.p === "ended" && l.c === c);
  const options: Array<[string, () => void]> = [
    ["drop a line", () => { p.lines.splice(Math.floor(rnd() * p.lines.length), 1); }],
    ["repeat a phase or tap later", () => { const l = pick(p.lines.filter((x) => x.k !== "reading")); p.lines.push({ ...l, t: round(l.t + between(100, 60_000)) }); resort(); }],
    ["move a phase or tap", () => { const l = pick(p.lines.filter((x) => x.k !== "reading")); l.t = Math.max(0, round(l.t + between(-60_000, 60_000))); resort(); }],
    ["other why", () => { const e = end(pick([1, 2])); if (e) e.why = pick(["lost", "refused", "missed", "local", "remote"]); }],
    ["other call number", () => { const l = pick(p.lines); l.c = pick([1, 2, 3]); }],
    ["dumps missing", () => { const a = any(); span(a, a + between(500, 20_000), null); }],
    ["dumps on", () => { const a = any(); span(a, a + between(500, 8_000), ON); }],
    ["dumps off", () => { const a = any(); span(a, a + between(500, 8_000), OFF); }],
    ["dumps around an end", () => { const e = end(pick([1, 2])); if (e) { const a = p.offset + e.t + between(-1000, 9000); span(a, a + between(500, 8000), pick([ON, null, { recording: "unknown", mode: "unknown", speakerOff: "unknown" }])); } }],
    ["bytes still", () => { const k = Math.floor(rnd() * (rs.length - 6)); const f = pick(["bytesUp", "bytesDown"]); for (let j = k; j < k + 5; j++) rs[j]![f] = rs[k]![f]; }],
    ["bytes null", () => { pick(rs)[pick(["bytesUp", "bytesDown"])] = null; }],
    ["bytes fall", () => { pick(rs)[pick(["bytesUp", "bytesDown"])] = 0; }],
    ["transport", () => { pick(rs)[pick(["up", "down"])] = pick([{ proto: "udp", port: 17881 }, { proto: "tcp", port: 443 }]); }],
    ["readings end early", () => { const s = between(200, 299); p.lines = p.lines.filter((l) => l.k !== "reading" || l.s < s); }],
    ["server", () => { w.server[pick(["mainEnded", "blockEnded", "newCallRefused"])] = pick([null, false]); }],
    ["phone missing", () => { w.phones = [p]; }],
    ["both end early", () => { const t = pick([1, 2]); const by = between(500, 20_000); for (const q of w.phones) { const e = q.lines.find((l) => l.p === "ended" && l.c === t); if (!e) continue; const was = e.t; e.t = round(e.t - by); q.lines.sort((a, b) => a.t - b.t); span(q.offset + e.t, q.offset + was + 500, OFF, [q]); } }],
  ];
  const [name, act] = pick(options);
  act();
  return name;
}

const start = Date.now();
const wrong = new Map<string, number>();
let passes = 0, runs = 0;
for (; Date.now() - start < 22_000; runs++) {
  const w = healthy();
  const names = Array.from({ length: rnd() < 0.7 ? 1 : 2 }, () => damage(w));
  if (judge(w).verdict !== "PASS") continue;
  passes += 1;
  const b = broken(w);
  if (b.length > 0) { const key = `${[...names].sort().join(" + ")} => ${b.map((x) => x.replace(/ \(p\d\)/, "")).filter((x, i, a) => a.indexOf(x) === i).join("; ")}`; wrong.set(key, (wrong.get(key) ?? 0) + 1); }
}
console.log(`A: ${runs} damaged runs, ${passes} PASS, of them against the model: ${[...wrong.values()].reduce((a, b) => a + b, 0)}`);
const single = [...wrong].filter(([k]) => !k.split("=>")[0]!.includes(" + "));
for (const [k, n] of single.sort((a, b) => b[1] - a[1])) console.log(`  ${n}  ${k}`);
const reasons = new Map<string, number>();
for (const [k, n] of wrong) for (const r of k.split("=> ")[1]!.split("; ")) reasons.set(r, (reasons.get(r) ?? 0) + n);
console.log("  by rule, all:", JSON.stringify(Object.fromEntries(reasons)));

const from = Date.now();
const not = new Map<string, number>();
let good = 0, model = 0;
for (; Date.now() - from < 22_000; good++) {
  const w = healthy();
  if (broken(w).length > 0) model += 1;
  const r = judge(w);
  if (r.verdict !== "PASS") for (const x of r.rules.filter((y) => y.verdict !== "PASS")) { const key = `${x.rule} ${x.verdict} ${x.sentence.replace(/\d+(\.\d+)?/g, "N")}`; not.set(key, (not.get(key) ?? 0) + 1); }
}
console.log(`B: ${good} healthy runs (model objects to ${model}); not PASS:`);
for (const [k, n] of not) console.log(`  ${n}  ${k}`);
