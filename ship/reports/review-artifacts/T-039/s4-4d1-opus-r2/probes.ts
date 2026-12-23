// By hand: what I suspected after reading the code. Each line: the case, what the code says, what my model says.
import { at, build, judge, model, OFF, ON, paint, plain, show, sort, type P, type Plan, type W } from "./world.js";

const run = (name: string, plan: Partial<Plan>, change: (w: W) => void = () => {}) => {
  const w = build({ ...plain(), ...plan });
  change(w);
  const m = model(w);
  console.log(`${name}\n    code : ${show(judge(w))}\n    model: ${m.length === 0 ? "ok" : m.join("; ")}`);
};
const one = (w: W, counting: number | null, silent: number | null) => { w.proof = "tone-peer"; w.phones = [w.phones[0]!]; w.peer = { counting, silent }; };
const rd = (p: P, c: number) => p.lines.filter((l) => l.k === "reading" && l.c === c);

run("0  good run, two phones", {});
run("0b good run, tone peer", {}, (w) => one(w, 0.2, 0.01));
console.log("\n--- must not be PASS");
run("P1 the microphone is off from 4 s into call 2 on, Block 26 s later", {}, (w) => w.phones.forEach((p) => paint(p, 404_000, 430_000, { recording: "no" })));
run("P1b the same, and the whole phone back in normal mode", {}, (w) => w.phones.forEach((p) => paint(p, 404_000, 430_000, OFF)));
run("P1c speaker on through all of call 2", {}, (w) => w.phones.forEach((p) => paint(p, 399_000, 430_400, { speakerOff: "no" })));
run("P2 mic:false in every reading of call 2", {}, (w) => w.phones.forEach((p) => rd(p, 2).forEach((r) => { r.mic = false; })));
run("P3 the same phone given twice", {}, (w) => { w.phones = [w.phones[0]!, w.phones[0]!]; });
run("P4 End tapped in call 2 one second after Block, the call ends by End", { ended: [[20, 300], [1_050, 1_300]], release: [[200, 500], [1_200, 1_500]] }, (w) => { const p = w.phones[0]!; p.lines.push({ t: at(p, 431_000), k: "tap", b: "end", c: 2 }); sort(p); });
run("P4b End tapped in call 2 just BEFORE Block", { ended: [[20, 300], [600, 800]] }, (w) => { const p = w.phones[0]!; p.lines.push({ t: at(p, 429_700), k: "tap", b: "end", c: 2 }); sort(p); });
run("P5 298 s on both phones", { con1: [10_000, 10_000], end: 308_100, hearLast: [290_000, 290_000] });
run("P5b 298 s on the one phone", { con1: [10_000, 10_000], end: 308_100, hearLast: [290_000, 290_000] }, (w) => one(w, 0.2, 0.01));
run("P6 received energy grows 10 s, then stays the same for 5 minutes", {}, (w) => w.phones.forEach((p) => rd(p, 1).forEach((r) => { if (r.energy !== null) r.energy = Math.min(r.energy, 0.1); })));
run("P7 'stopped' in the middle of call 1", {}, (w) => { const p = w.phones[0]!; p.lines.push({ t: at(p, 100_000), k: "phase", p: "stopped", c: 1, why: "no_connection" }); sort(p); });
run("P8 peer: 0.000001 against 0", {}, (w) => one(w, 0.000001, 0));
run("P8b peer in dB: -20 against -50", {}, (w) => one(w, -20, -50));
run("P8c peer: silent -50, counting 0.001", {}, (w) => one(w, 0.001, -50));
run("P9 both phones say the other one ended it, although End was tapped here", {}, (w) => { w.phones[0]!.lines.find((l) => l.p === "ended" && l.c === 1)!.why = "remote"; });
run("P10 the other phone was over 0.9 s before the tap", { ended: [[20, -900], [20, 300]], release: [[200, -900], [200, 500]] });
run("P11 phone 2 says connected 100 s before phone 1", { con1: [110_000, 10_000], end: 415_000, hearFirst: [130_000, 30_000], hearLast: [400_000, 400_000], con2: [500_000, 500_000], block: 530_000 });

console.log("\n--- must not be FAIL or UNKNOWN");
run("H1 'I hear' tapped 3 s after connected (phone 1)", { hearFirst: [13_000, 30_000] });
run("H1b tapped at 3 s AND again at 25 s", {}, (w) => { const p = w.phones[0]!; p.lines.push({ t: at(p, 13_000), k: "tap", b: "hear", c: 1 }); sort(p); });
run("H2 the other side first speaks at 6 s; 'I hear' at 7.5 s", { hearFirst: [17_500, 30_000] }, (w) => { const r = rd(w.phones[0]!, 1)[0]!; r.energy = 0; });
run("H3 one reading of call 1 not known (getStats took over 2 s): all its fields null", {}, (w) => { Object.assign(rd(w.phones[0]!, 1)[20]!, { up: null, down: null, bytesUp: null, bytesDown: null, energy: null }); });
run("H4 one side called before, the other phone never saw it: numbers differ by one (calls 2 and 3)", {}, (w) => {
  const p = w.phones[0]!;
  for (const l of p.lines) if (l.c !== null) l.c += 1;
  p.lines.push({ t: at(p, 4_000), k: "phase", p: "calling", c: 1, why: null }, { t: at(p, 4_300), k: "phase", p: "ended", c: 1, why: "refused" }); sort(p);
  w.calls = { main: 2, block: 3 };
});
run("H4b the same with calls 1 and 2", {}, (w) => {
  const p = w.phones[0]!;
  for (const l of p.lines) if (l.c !== null) l.c += 1;
  p.lines.push({ t: at(p, 4_000), k: "phase", p: "calling", c: 1, why: null }, { t: at(p, 4_300), k: "phase", p: "ended", c: 1, why: "refused" }); sort(p);
});
run("H5 'Call again' tapped at once: call 2 connected 9 s after End (rule 7 cannot be shown; FAIL is wrong)", { con2: [329_000, 329_200], block: 360_000 });
run("H6 dumps of 2.0 to 2.1 s, half a second between them", { dumpMs: () => 2_050, pause: () => 500 });
