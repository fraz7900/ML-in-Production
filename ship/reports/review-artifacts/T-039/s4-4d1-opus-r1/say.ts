import { build, judge, OFF, plain } from "./world.js";

const print = (name: string, r: ReturnType<typeof judge>) => { console.log(`\n${name}: ${r.verdict}`); for (const x of r.rules) console.log(` ${x.rule} ${x.verdict} ${x.sentence}`); };
print("good", judge(build(plain())));
const lost = build(plain());
for (const p of lost.phones) {
  Object.assign(p.lines.find((l) => l.p === "ended" && l.c === 2)!, { t: 410_000, why: "lost" });
  p.lines.sort((a, b) => a.t - b.t);
  p.dumps = p.dumps.map((d) => (d.at >= 1_410_000 ? { at: d.at, audio: OFF } : d));
}
print("call 2 lost before Block", judge(lost));
const one = build(plain());
one.phones = [one.phones[0]!];
print("phone 2 missing", judge(one));
const said = build(plain());
said.server = { mainEnded: false, blockEnded: null, newCallRefused: false };
print("server", judge(said));
