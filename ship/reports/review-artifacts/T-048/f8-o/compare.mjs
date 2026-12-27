// Review only (F8, O): first step at which head and base differ, grouped by what differs; the shortest orders of each group.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => JSON.parse(readFileSync(path.join(here, `trace-${name}.json`), "utf8"));
const FROMS = process.argv.slice(2);
const head = FROMS.flatMap((from) => read(`none-${from}`));
const base = FROMS.flatMap((from) => read(`base964-${from}`));
let lost = 0; // a draft that the base still had and the head has not, at the first difference
for (const [i, h] of head.entries()) {
  const at = h.steps.findIndex((step, n) => JSON.stringify(step) !== JSON.stringify(base[i].steps[n]));
  if (at < 0) continue;
  const b = base[i].steps[at].drafts;
  if (Object.entries(h.steps[at].drafts).some(([k, v]) => v === "" && b[k] !== "")) { lost += 1; console.log(`LOST seed ${h.seed}: ${h.steps.slice(0, at + 1).map((s) => s.did).join(" > ")}`); }
}
console.log(`words the base kept and the head lost: ${lost}`);
const flat = (step) => ({ ...Object.fromEntries(Object.entries(step.drafts).map(([k, v]) => [`draft.${k}`, v])), formWords: step.form?.words, sendable: step.form?.sendable, form: step.form?.name, posts: step.posts.join("|"), box: step.box, waiting: step.waiting });
const groups = new Map();
let same = 0;
for (const [i, h] of head.entries()) {
  const b = base[i];
  const at = h.steps.findIndex((step, n) => JSON.stringify(flat(step)) !== JSON.stringify(flat(b.steps[n])));
  if (at < 0) { same += 1; continue; }
  const x = flat(h.steps[at]), y = flat(b.steps[at]);
  const what = Object.keys(x).filter((k) => x[k] !== y[k]).map((k) => `${k}: base ${JSON.stringify(y[k])} head ${JSON.stringify(x[k])}`);
  const kind = `${h.steps[at].did.replace(/\d+/, "n")} => ${what.map((w) => w.replace(/(chat|profile|m1|m2|call1)\b/, "X")).join("; ")}`;
  const list = groups.get(kind) ?? [];
  list.push({ seed: h.seed, order: h.steps.slice(0, at + 1).map((s) => s.did).filter((d) => d !== "-"), what });
  groups.set(kind, list);
}
console.log(`orders ${head.length}, no difference ${same}`);
for (const [kind, list] of [...groups].sort((p, q) => q[1].length - p[1].length).slice(0, 40)) {
  const best = [...list].sort((p, q) => p.order.length - q.order.length)[0];
  console.log(`\n${list.length}x ${kind}\n   seed ${best.seed}: ${best.order.join(" > ")}\n   ${best.what.join("; ")}`);
}
