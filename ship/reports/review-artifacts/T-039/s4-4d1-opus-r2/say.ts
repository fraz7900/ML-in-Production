import { build, judge, OFF, paint, plain, type W } from "./world.js";
const say = (name: string, w: W, rules: number[]) => { const r = judge(w); console.log(name, r.verdict); for (const x of r.rules) if (rules.includes(x.rule)) console.log("   ", x.rule, x.verdict, x.sentence); };
say("good", build(plain()), [0, 1, 2, 3, 4, 5, 6, 7]);
const w = build(plain()); w.phones.forEach((p) => paint(p, 404_000, 430_000, OFF)); say("mic off before Block", w, [6]);
const e = build({ ...plain(), con1: [10_000, 10_000], end: 308_100, hearLast: [290_000, 290_000] }); say("298 s", e, [1]);
const u = build(plain()); u.phones = []; say("no phones", u, [0, 1, 5]);
