// usage: tsx fuzz.ts damaged|healthy SEED SECONDS
import { STRICT } from "./model.js";
import { at, build, judge, model, NOT_READ, OFF, ON, paint, plain, sort, type L, type P, type Plan, type W } from "./world.js";

const [mode, seedText, secondsText] = process.argv.slice(2);
let seed = Number(seedText ?? 1);
const LIMIT_MS = Number(secondsText ?? 50) * 1000;
const rnd = () => { seed = (seed * 48_271) % 2_147_483_647; return seed / 2_147_483_647; };
const between = (a: number, b: number) => a + rnd() * (b - a);
const whole = (a: number, b: number) => Math.round(between(a, b));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;

interface Factors { earlyTap: boolean; lastNull: boolean; dumps: [number, number]; late: number; oneNull: boolean; quick: boolean }
const EASY: Factors = { earlyTap: false, lastNull: false, dumps: [80, 400], late: 1_000, oneNull: false, quick: false };

function plan(f: Factors): Plan {
  const a = whole(8_000, 12_000), con1 = [a, a + whole(-1_500, 1_500)];
  const shown = Math.max(...con1) + 310_000; // both phones show 5:10
  const end = shown + whole(200, f.quick ? 1_500 : 20_000);
  const b = end + whole(16_000, 60_000), con2 = [b, b + whole(-1_000, 1_000)], block = b + whole(12_000, 40_000);
  const tap = (con: number) => con + (f.earlyTap ? whole(1_500, 55_000) : whole(10_500, 55_000));
  const drift = between(4, 17);
  return {
    ...plain(), con1, end, con2, block, ended: [[whole(5, 60), whole(60, 900)], [whole(5, 60), whole(60, 900)]], release: [[whole(20, 900), whole(80, 1_400)], [whole(20, 900), whole(80, 1_400)]],
    hearFirst: con1.map(tap), hearLast: [end - whole(3_000, 50_000), end - whole(3_000, 50_000)],
    dumpMs: () => between(...f.dumps), pause: () => between(0, 500), lastNull: f.lastNull, statsMs: () => whole(10, 150), tick: () => 5_000 + between(0, drift),
  };
}
const lateness = (max: number) => () => whole(...(rnd() < 0.05 ? [100, max] as [number, number] : [5, 60] as [number, number]));
const none = { up: null, down: null, bytesUp: null, bytesDown: null, energy: null };

function healthy(): void {
  const profiles: Array<[string, Factors]> = [
    ["lines up to 1 s late, dumps under 0.4 s", EASY],
    ["dumps of 0.4 to 1.5 s", { ...EASY, dumps: [400, 1_500] }],
    ["dumps of 1 to 2 s", { ...EASY, dumps: [1_000, 2_000] }],
    ["the first 'I hear' at any time from 1.5 s on", { ...EASY, earlyTap: true }],
    ["the last reading, after the end, is null; End 0.2 to 20 s after 5:10", { ...EASY, lastNull: true }],
    ["the same; End 0.2 to 1.5 s after 5:10", { ...EASY, lastNull: true, quick: true }],
    ["one reading of the call is null", { ...EASY, oneNull: true }],
  ];
  const until = Date.now() + LIMIT_MS;
  const counts = profiles.map(() => ({ runs: 0, FAIL: 0, UNKNOWN: 0, model: 0, says: new Map<string, number>() }));
  for (let i = 0; Date.now() < until; i = (i + 1) % profiles.length) {
    const [, f] = profiles[i]!, c = counts[i]!, w = build(plan(f));
    if (f.oneNull) { const rs = w.phones[0]!.lines.filter((l) => l.k === "reading" && l.c === 1); Object.assign(rs[whole(4, 50)]!, none); }
    const r = judge(w, lateness(f.late));
    c.runs += 1;
    if (model(w).length > 0) c.model += 1;
    if (r.verdict === "PASS") continue;
    c[r.verdict] += 1;
    for (const x of r.rules) if (x.verdict !== "PASS") { const key = `${x.rule} ${x.verdict}: ${x.sentence.split(";")[0]!.replace(/\d+(\.\d+)?/g, "#")}`; c.says.set(key, (c.says.get(key) ?? 0) + 1); }
  }
  profiles.forEach(([name], i) => {
    const c = counts[i]!;
    console.log(`${name}: ${c.runs} runs, FAIL ${c.FAIL}, UNKNOWN ${c.UNKNOWN} (${((100 * (c.FAIL + c.UNKNOWN)) / c.runs).toFixed(1)} %); my model objects to ${c.model}`);
    for (const [k, n] of [...c.says].sort((x, y) => y[1] - x[1]).slice(0, 4)) console.log(`      ${n}  ${k}`);
  });
}

function damage(w: W, pl: Plan): string {
  const i = w.phones.length < 2 ? 0 : pick([0, 1]), p = w.phones[i]!;
  const of = (c: number) => p.lines.filter((l) => l.k === "reading" && l.c === c);
  const notReading = () => pick(p.lines.filter((l) => l.k !== "reading"));
  const some = () => between(6_000, pl.block + 20_000);
  const inCall2 = () => between(pl.con2[i]!, pl.block);
  const ways: Array<[string, () => void]> = [
    ["a line lost", () => { pick(p.lines).gone = true; }],
    ["2 to 6 lines lost in a row", () => { const k = whole(0, p.lines.length - 7); p.lines.slice(k, k + whole(2, 6)).forEach((l) => { l.gone = true; }); }],
    ["a line twice", () => { p.lines.forEach((l, k) => { l.n = k + 1; }); const k = whole(0, p.lines.length - 1); p.lines.splice(k + whole(1, 5), 0, { ...p.lines[k]! }); }],
    ["two lines change places", () => { p.lines.forEach((l, k) => { l.n = k + 1; }); const k = whole(0, p.lines.length - 2); p.lines.splice(k, 2, p.lines[k + 1]!, p.lines[k]!); }],
    ["a phase or tap written again later", () => { p.lines.push({ ...notReading(), t: at(p, some()) }); sort(p); }],
    ["a phase or tap at another time", () => { notReading().t = at(p, some()); sort(p); }],
    ["another why", () => { const e = pick(p.lines.filter((l) => l.p === "ended")); e.why = pick(["lost", "refused", "missed", "local", "remote"]); }],
    ["a line of the other call", () => { const l = pick(p.lines.filter((x) => x.c !== null)); l.c = 3 - l.c; }],
    ["dumps missing", () => { const a = some(); paint(p, a, a + between(500, 20_000), null); }],
    ["dumps on", () => { const a = some(); paint(p, a, a + between(500, 12_000), ON); }],
    ["dumps off", () => { const a = some(); paint(p, a, a + between(500, 12_000), OFF); }],
    ["dumps off in call 2", () => { const a = inCall2(); paint(p, a, a + between(500, 40_000), pick([OFF, { recording: "no" as const }])); }],
    ["dumps not read", () => { const a = some(); paint(p, a, a + between(500, 12_000), NOT_READ); }],
    ["dumps changed around an end", () => { const a = pick([pl.end, pl.block]) + between(-3_000, 9_000); paint(p, a, a + between(500, 8_000), pick([ON, OFF, null, NOT_READ])); }],
    ["speaker on", () => { const a = some(); paint(p, a, a + between(500, 12_000), { speakerOff: "no" }); }],
    ["bytes stand still", () => { const r = of(1), k = whole(0, r.length - 7), f = pick(["bytesUp", "bytesDown"]); for (let j = k; j < k + 6; j++) r[j]![f] = r[k]![f]; }],
    ["bytes fall", () => { pick(of(1))[pick(["bytesUp", "bytesDown"])] = 0; }],
    ["other transport", () => { pick(of(1))[pick(["up", "down"])] = pick([{ proto: "udp", port: 17881 }, { proto: "tcp", port: 443 }]); }],
    ["transport not known", () => { const f = pick(["up", "down"]); of(1).slice(0, whole(5, 30)).forEach((r) => { r[f] = null; }); }],
    ["no energy", () => { of(1).forEach((r) => { r.energy = pick([0, 0]); }); }],
    ["mic false", () => { pick(of(pick([1, 2])).slice(0, -1)).mic = false; }],
    ["server", () => { w.server[pick(["mainEnded", "blockEnded", "newCallRefused"] as const)] = pick([null, false]); }],
    ["one phone missing", () => { w.phones = [p]; }],
    ["one phone twice", () => { if (w.phones.length < 2) return; w.phones = [p, p]; }],
    ["the lines of one phone for both", () => { if (w.phones.length < 2) return; w.phones[1 - i]!.lines = p.lines.map((l: L) => ({ ...l })); w.phones[1 - i]!.offset = p.offset; }],
    ["call ends by itself before the tap", () => { const by = between(100, 15_000), c = pick([1, 2]), stop = c === 1 ? pl.end : pl.block; w.phones.forEach((q: P) => { const e = q.lines.find((l) => l.p === "ended" && l.c === c); if (!e) return; e.t = at(q, stop - by); e.why = "remote"; sort(q); paint(q, stop - by, stop + 2_000, OFF); }); }],
    ["readings end early", () => { const s = between(200, 299); p.lines = p.lines.filter((l) => l.k !== "reading" || l.c !== 1 || l.s < s); }],
  ];
  const [name, act] = pick(ways);
  act();
  return name;
}

let shown = 0;
function damaged(): void {
  const until = Date.now() + LIMIT_MS;
  let runs = 0, passes = 0, against = 0;
  const table = new Map<string, number>(), reasons = new Map<string, number>();
  for (; Date.now() < until; runs++) {
    const pl = plan(EASY), w = build(pl);
    const names = Array.from({ length: rnd() < 0.7 ? 1 : 2 }, () => damage(w, pl));
    const twice = names.includes("one phone twice") || names.includes("the lines of one phone for both");
    if (judge(w, lateness(1_000)).verdict !== "PASS") continue;
    passes += 1;
    const bad = [...model(w, STRICT), ...(twice ? ["phone 2 was never seen"] : [])];
    if (bad.length === 0) continue;
    against += 1;
    if (process.env.RARE && !twice && !bad.every((b) => /call 2: (not on|mic)/.test(b)) && shown++ < 14) { console.log(names.join(' + '), '=>', bad.join('; ')); if (/went back/.test(bad.join())) console.log(JSON.stringify(w.phones.map((p) => p.lines.map((l, k) => [k, l.n, l.t, l.p ?? l.b ?? 'r', l.c, l.gone]).filter((x, k, a) => k > 0 && x[1] !== undefined && a[k-1]![1] as number >= (x[1] as number))))); }
    const short = [...new Set(bad.map((b) => b.replace(/phone \d:? ?/g, "").replace(/\d{3,}/g, "#")))].sort();
    for (const b of short) reasons.set(b, (reasons.get(b) ?? 0) + 1);
    if (names.length === 1) { const key = `${names[0]} => ${short.join("; ")}`; table.set(key, (table.get(key) ?? 0) + 1); }
  }
  console.log(`seed ${seedText}: ${runs} damaged runs, ${passes} PASS, ${against} of them against my model`);
  for (const [k, n] of [...table].sort((x, y) => y[1] - x[1])) console.log(`  ${n}  ${k}`);
  console.log("  by reason, all:", JSON.stringify(Object.fromEntries([...reasons].sort((x, y) => y[1] - x[1]))));
}
if (mode === "damaged") damaged(); else healthy();
