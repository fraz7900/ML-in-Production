// Part 1, question 4: every statement that the loop and its steps send, at S6b2a1 (old/) and at the head, with no database:
// a pool that writes down each text and its values, and answers in three ways (rows, no rows, other rows).
// node --import tsx same-sql.mjs <root of the new src>
import { createRequire } from "node:module";
const mine = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus";
const NEW = `${mine}/projects/yaarian/services/backend/src/safety/erase`, OLD = `${mine}/data/t052-s6b2r2-o/old/projects/yaarian/services/backend/src/safety/erase`;
void createRequire;

function recorder(answer) {
  const texts = [];
  const reply = (q, values) => {
    const text = typeof q === "string" ? q : q.text, vals = typeof q === "string" ? values : q.values;
    if (!/^\s*SET LOCAL statement_timeout/.test(text)) texts.push(`${text.replace(/\s+/g, " ").trim()} <- ${JSON.stringify(vals ?? [])}`);
    return Promise.resolve(answer(text));
  };
  const client = { query: reply, release: () => undefined };
  return { texts, pool: { query: reply, connect: async () => client } };
}
const line = { line: new Date(0), behind: false, ahead: false };
const row = { id: "x1", ended: "2026-01-01T00:00:00.000000Z", account_a: "a", account_b: "b", sender: "a", recipient: "b", status: "declined", era: "1", c: 0, profile: true, done: false, ...line };
const ANSWERS = {
  rows: () => ({ rows: [row], rowCount: 1 }),
  none: (t) => /WITH sample/.test(t) ? { rows: [line], rowCount: 1 } : / AS ended/.test(t) ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 },
  waits: (t) => /WITH sample/.test(t) ? { rows: [{ ...line, ahead: true }], rowCount: 1 } : { rows: [row], rowCount: 1 },
  deletesNothing: (t) => /^\s*(DELETE|UPDATE|WITH victim)/.test(t) ? { rows: [], rowCount: 0 } : { rows: [row], rowCount: 1 },
};
async function run(root) {
  const { createEraseLoop } = await import(`${root}/loop.ts`);
  const { goOnLine } = await import(`${root}/line.ts`);
  const out = {};
  for (const mode of ["off", "chats", "all"]) for (const [name, answer] of Object.entries(ANSWERS)) {
    const { texts, pool } = recorder(answer); let clock = 0; const words = [];
    const loop = createEraseLoop({ pool, mode, consentEra: 1, warn: (w) => words.push(w), now: () => (clock += 200), pause: async () => undefined });
    await loop.tick(); await loop.tick(); await loop.close();
    out[`${mode}/${name}`] = [...texts, `words ${words}`];
  }
  const { texts, pool } = recorder(ANSWERS.rows); await goOnLine(pool); out.goOn = texts;
  return out;
}
const [a, b] = [await run(OLD), await run(NEW)];
let total = 0, differ = 0; const kinds = new Set();
for (const key of Object.keys(a)) {
  total += b[key].length;
  b[key].forEach((t) => kinds.add(t));
  if (JSON.stringify(a[key]) === JSON.stringify(b[key])) continue;
  differ++;
  const bare = (list) => JSON.stringify(list.map((t) => t.replace(/[()\s]/g, "")));
  console.log(key, "same without brackets and spaces:", bare(a[key]) === bare(b[key]));
  b[key].filter((t) => !a[key].includes(t)).slice(0, 1).forEach((t) => console.log("NEW TAIL", t.slice(-420)));
  a[key].filter((t) => !b[key].includes(t)).slice(0, 1).forEach((t) => console.log("OLD TAIL", t.slice(-420)));
  const only = (x, y) =>[...new Set(x.filter((t) => !y.includes(t)))];
  console.log("DIFFERS", key, a[key].length, b[key].length, "\n OLD", only(a[key], b[key]).slice(0, 3).join("\n     "), "\n NEW", only(b[key], a[key]).slice(0, 3).join("\n     "));
}
console.log(`runs ${Object.keys(a).length}, statements ${total}, different texts ${kinds.size}, runs that differ ${differ}`);
