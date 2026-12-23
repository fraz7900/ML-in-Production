import { readAudioDump } from "../../projects/yaarian/scripts/phone-audio-dump.js";
import { parseHarnessLine, readPhoneStream } from "../../projects/yaarian/scripts/phone-line.js";
import { build, judge, OFF, ON, plain, show, type L, type P, type Shape, type W } from "./world.js";

const cases: Array<[string, () => W]> = [];
const add = (name: string, shape: Partial<Shape>, change: (w: W) => void = () => {}) =>
  cases.push([name, () => { const w = build({ ...plain(), ...shape }); change(w); return w; }]);
const line = (p: P, f: (l: L) => boolean) => p.lines.find(f)!;
const T0 = 1_000_000;
const setDumps = (p: P, from: number, to: number, audio: typeof ON | null) => {
  p.dumps = p.dumps.flatMap((d) => (d.at < T0 + from || d.at >= T0 + to ? [d] : audio ? [{ at: d.at, audio }] : []));
};
const resort = (p: P) => { p.lines.sort((a, b) => a.t - b.t); };

add("0 control: good", {});
// --- must not be PASS
add("A1 call 2 is LOST at 410 s on both phones, Block tapped 20 s later", {}, (w) => {
  for (const p of w.phones) { const e = line(p, (l) => l.p === "ended" && l.c === 2); e.t = 410_000; e.why = "lost"; resort(p); setDumps(p, 410_000, 431_000, OFF); }
});
add("A2 call 2 ended by itself (remote on both) at 410 s, Block tapped 20 s later", {}, (w) => {
  for (const p of w.phones) { const e = line(p, (l) => l.p === "ended" && l.c === 2); e.t = 410_000; e.why = "remote"; resort(p); setDumps(p, 410_000, 431_000, OFF); }
});
add("A3 call 1 ended by itself at 312 s, End tapped at 320 s", {}, (w) => {
  for (const p of w.phones) { const e = line(p, (l) => l.p === "ended" && l.c === 1); e.t = 312_000; e.why = "remote"; resort(p); setDumps(p, 312_000, 321_000, OFF); }
});
add("A4 call 2 lost 1 s after Block tap (why lost)", {}, (w) => { for (const p of w.phones) line(p, (l) => l.p === "ended" && l.c === 2).why = "lost"; });
add("B1 only one phone in the evidence (phone 2 missing)", {}, (w) => { w.phones = [w.phones[0]!]; });
add("B2 the same phone given twice", {}, (w) => { w.phones = [w.phones[0]!, w.phones[0]!]; });
add("C1 second hear tap AFTER the call ended", { hearLast: [325_000, 325_000] });
add("C2 call of 600 s, second hear tap at 245 s", { endTap: 610_000, hearLast: [255_000, 255_000], connected2: [700_000, 700_000], blockTap: 730_000 });
add("D1 off at 1 s, on again 1.5 s to 4.5 s, then no dump until 10 s", {}, (w) => {
  for (const p of w.phones) { setDumps(p, 321_500, 324_400, ON); setDumps(p, 324_400, 330_100, null); }
});
add("D2 off at 1 s, on again to 4.5 s, then not understood until 10 s", {}, (w) => {
  for (const p of w.phones) { setDumps(p, 321_500, 324_400, ON); setDumps(p, 324_400, 330_100, { recording: "unknown", mode: "unknown", speakerOff: "unknown" }); }
});
add("E1 received energy 0 for the whole call", {}, (w) => { for (const p of w.phones) for (const l of p.lines) if (l.k === "reading") l.energy = 0; });
add("E2 mic false in every reading", {}, (w) => { for (const p of w.phones) for (const l of p.lines) if (l.k === "reading") l.mic = false; });
add("F1 connected twice in one call (interrupted 100 to 130 s)", {}, (w) => {
  const p = w.phones[0]!; p.lines.push({ t: 100_100, k: "phase", p: "connecting", c: 1, why: null }, { t: 130_100, k: "phase", p: "connected", c: 1, why: null }); resort(p);
});
add("F2 two ended lines, the second says lost", {}, (w) => { const p = w.phones[0]!; p.lines.push({ t: 321_000, k: "phase", p: "ended", c: 1, why: "lost" }); resort(p); });
add("G1 readings stop at 296 s of a 600 s call", { endTap: 610_000, hearLast: [290_000, 290_000], connected2: [700_000, 700_000], blockTap: 730_000 }, (w) => { for (const p of w.phones) p.lines = p.lines.filter((l) => l.k !== "reading" || l.s <= 296); });
add("H1 time goes back, numbers go on (restart with first lines lost)", {}, (w) => {
  const p = w.phones[0]!; p.lines.forEach((l, i) => { l.n = i + 1 + (i > 65 ? 3 : 0); if (l.c === 2) l.t -= 395_000; });
});
// --- must not be FAIL
add("X1 phone 2 connects 1.5 s after phone 1, End 301 s after phone 1 connected", { connected: [10_000, 11_500], endTap: 311_000, ended: [100, 300], release: [50, 200] });
add("X2 End tapped at 299 s", { endTap: 309_000, ended: [100, 300], release: [50, 200] });
add("X3 the line of the End tap is lost, all else good", {}, (w) => { const p = w.phones[0]!; p.lines.forEach((l, i) => { l.n = i + 1; }); p.lines = p.lines.filter((l) => l.b !== "end"); });
add("X4 one dump hangs 4 s just after the End tap", {}, (w) => { const p = w.phones[1]!; const d = p.dumps.find((x) => x.at > T0 + 320_300)!; d.at = T0 + 324_700; p.dumps = p.dumps.filter((x) => x === d || x.at < T0 + 320_300 || x.at > T0 + 324_700).sort((a, b) => a.at - b.at); });
add("X5 a line comes twice (log replayed)", {}, (w) => { const p = w.phones[1]!; p.lines.forEach((l, i) => { l.n = i + 1; }); p.lines.splice(30, 0, { ...p.lines[29]! }); });
for (const [name, make] of cases) console.log(name, "\n    ->", show(judge(make())));

console.log("\n--- line reader");
const ok = { v: 1, n: 1, t: 0, k: "tap", c: 1, b: "hear" };
const s = (o: unknown) => JSON.stringify(o);
const texts: Array<[string, string]> = [
  ["plain", `YHARNESS1 ${s(ok)}`], ["CR at end", `YHARNESS1 ${s(ok)}\r`], ["prefix inside a word", `xYHARNESS1 ${s(ok)}`],
  ["quoted inside other text", `other app said YHARNESS1 ${s(ok)}`], ["text after it", `YHARNESS1 ${s(ok)} x`], ["two in one", `YHARNESS1 ${s(ok)} YHARNESS1 ${s(ok)}`],
  ["key twice", `YHARNESS1 {"v":1,"n":1,"t":0,"k":"tap","c":1,"c":2,"b":"hear"}`], ["spaces inside", `YHARNESS1 { "v": 1, "n":1,"t":0,"k":"tap","c":1,"b":"hear"}`],
  ["half", `YHARNESS1 ${s(ok).slice(0, 30)}`], ["no space", `YHARNESS1${s(ok)}`], ["prefix only", "YHARNESS1 "], ["prefix no space, end", "YHARNESS1"], ["array", `YHARNESS1 [${s(ok)}]`],
  ["proto key", `YHARNESS1 {"__proto__":{},"v":1,"n":1,"t":0,"k":"tap","c":1,"b":"hear"}`], ["exp number", `YHARNESS1 {"v":1,"n":1e0,"t":0.0,"k":"tap","c":1,"b":"hear"}`],
  ["energy 1e400", `YHARNESS1 {"v":1,"n":1,"t":0,"k":"reading","c":1,"s":5,"up":null,"down":null,"bytesUp":null,"bytesDown":null,"energy":1e400,"mic":null}`],
  ["10 MB", `YHARNESS1 {"v":"${"a".repeat(10_000_000)}"}`],
];
for (const [name, text] of texts) { const r = parseHarnessLine(text); console.log(name.padEnd(26), r === undefined ? "not ours" : r === null ? "invalid" : s(r)); }
const longest = { v: 1, n: 999999, t: 9999999999, k: "reading", c: 99, s: 99999, up: { proto: "tcp", port: 17881 }, down: { proto: "tcp", port: 17881 }, bytesUp: 9007199254740991, bytesDown: 9007199254740991, energy: 0.12345678901234567, mic: false };
console.log("longest plausible line", `YHARNESS1 ${s(longest)}`.length);
const st = readPhoneStream([5, 6, 7].map((n) => ({ at: 0, text: `YHARNESS1 ${s({ ...ok, n })}` })));
console.log("first line has n=5:", s(st.gaps));

console.log("\n--- dump reader");
const cfg = (pack: string, silenced = false) => `  session:9 -- source client=VOICE_COMMUNICATION, dev=1ch 48000Hz x -- uid:1 -- patch:2 -- pack:${pack} -- format client=1ch 48000Hz x, dev=1ch 48000Hz x -- silenced:${silenced} -- effects client='AEC' , dev=`;
const dump = (recs: string[], dev = "AudioDeviceAttributes: role:output type:earpiece addr: name: profiles:[] descriptors:[]") => ["", "Audio mode: ", "- Requested mode = MODE_IN_COMMUNICATION", "- Actual mode = MODE_IN_COMMUNICATION", "", "RecordActivityMonitor dump time: 10:00:00", ...recs, "", "", "Events log: recording activity received by AudioService", "", "AudioDeviceBroker:", `  Active communication device: ${dev}`, ""].join("\n");
const d = (name: string, recs: string[], dev?: string) => console.log(name.padEnd(60), s(readAudioDump(dump(recs, dev), "our.app")));
d("ours active", ["riid 7; active? true", cfg("our.app")]);
d("other recorder made but never started, then ours active", ["riid 3; active? false", "  no config", "riid 7; active? true", cfg("our.app")]);
d("other recorder made but never started, ours gone", ["riid 3; active? false", "  no config"]);
d("nothing", []);
d("ours twice, first silenced", ["riid 3; active? true", cfg("our.app", true), "riid 7; active? true", cfg("our.app")]);
d("device None", ["riid 7; active? true", cfg("our.app")], "None");
d("ble headset", ["riid 7; active? true", cfg("our.app")], "AudioDeviceAttributes: role:output type:ble_headset addr:XX name: ");
