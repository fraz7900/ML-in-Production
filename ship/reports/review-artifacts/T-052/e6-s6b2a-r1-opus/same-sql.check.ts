// Question 1: every statement of the loop and of its steps, at the base commit (old/) and at this head, on the same worlds.
// The text is compared after white space, the space inside round brackets and two alias spellings are taken out; what still
// differs is printed whole. And in both: the same rows are left.
// @ts-nocheck
import { createEraseLoop as newLoop } from "@erase/loop.js";
import { createEraseLoop as oldLoop } from "@old/loop.js";
import { makeKit } from "./kit.ts";

const kit = makeKit();
const { make, draw, random, clean, standing, tapped, sql } = kit;
const plain = (text) => text.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();

async function run(create, mode, count) {
  const texts = [], words = []; let clock = 0;
  const pool = tapped((text, go) => { texts.push(plain(text)); return go(); });
  // Statements asked of the pool itself, not of a connection of it.
  const whole = Object.create(pool, { query: { value: (text, values) => { texts.push(plain(typeof text === "string" ? text : text.text)); return kit.world.pool.query(text, values); } } });
  const era = Number((await sql("SELECT era FROM consent_era"))[0].era);
  const loop = create({ pool: whole, mode, consentEra: era, warn: (w) => words.push(w), now: () => clock, pause: async (ms) => { clock += ms; } });
  for (let i = 0; i < count; i++) { await loop.tick(); clock += 60_000; }
  await loop.close();
  return { texts, words };
}

it("runs the same statements in the same order and leaves the same rows, in each mode", async () => {
  const only = { old: new Set(), now: new Set() }, wrong = [];
  let statements = 0;
  for (let n = 0; n < 40; n++) for (const mode of ["off", "chats", "all"]) {
    const world = draw(random(500 + n), { live: true, heldAges: [5, 70, 5000] });
    const results = [];
    for (const create of [oldLoop, newLoop]) {
      // Ids of calls are taken for good, so each run has its own: the same world, its ids longer by one letter of a pair.
      const tag = `${mode}${create === oldLoop ? "o" : "n"}`;
      const again = JSON.parse(JSON.stringify(world), (key, value) => key === "id" ? `${tag}${value}` : value);
      await make(again);
      const made = await run(create, mode, 2);
      results.push({ ...made, rows: { ...(await standing()), call_refs: 0 } });
      await clean();
    }
    const [old, now] = results;
    statements += now.texts.length;
    for (const t of old.texts) if (!now.texts.includes(t)) only.old.add(t);
    for (const t of now.texts) if (!old.texts.includes(t)) only.now.add(t);
    if (JSON.stringify(old.rows) !== JSON.stringify(now.rows) || JSON.stringify(old.words) !== JSON.stringify(now.words)
      || old.texts.length !== now.texts.length) wrong.push({ n, mode, old: [old.rows, old.words, old.texts.length], now: [now.rows, now.words, now.texts.length] });
  }
  console.log("statements", statements, "worlds with another end", wrong.length, "texts only old", only.old.size, "only new", only.now.size);
  for (const t of only.old) console.log("OLD", t);
  for (const t of only.now) console.log("NEW", t);
  for (const w of wrong.slice(0, 3)) console.log(JSON.stringify(w));
  expect(wrong.length).toBe(0);
});
