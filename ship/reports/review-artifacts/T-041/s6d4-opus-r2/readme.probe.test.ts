// The README's SQL as an operator would use it: each statement twice, a bar with an end as the text describes it, over a
// bar without an end, and whether the server's own read (ownBarSql) agrees after each step.
import { readFileSync } from "node:fs";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { ownBarSql } from "@src/talk/facts.js";
import { isolatedDatabase } from "@src/test-db.js";

const README = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/README.md";
const section = readFileSync(README, "utf8").split("### Practice calls: switching them on and off")[1]!.split("\n### ")[0]!;
const blocks = [...section.matchAll(/```sql\n([\s\S]*?)```/g)].map((found) => found[1]!);

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); }, 60_000);
afterAll(async () => { await suite?.close(); }, 15_000);

it("does what it says, also a second time and over any old bar", async () => {
  const account = newOpaqueId("acct");
  const other = newOpaqueId("acct");
  for (const [id, handle] of [[account, "probe_one"], [other, "probe_two"]]) {
    await suite.pool.query(`INSERT INTO accounts (id, handle, declared_adult, terms_version)
      VALUES ($1, $2, true, '2026-12-16')`, [id, handle]);
  }
  expect(blocks.length).toBe(3);
  const sql = async (text: string) => (await suite.pool.query(text.replaceAll("acct_…", account))).rows;
  const [on, off] = blocks[0]!.trim().split("\n");
  const [bar, lift] = [blocks[1]!.slice(0, blocks[1]!.indexOf("DELETE")), blocks[1]!.slice(blocks[1]!.indexOf("DELETE"))];
  const read = async (who = account) => (await suite.pool.query(ownBarSql("$1"), [who])).rows[0];
  const seen: unknown[] = [];
  const note = async (what: string) => { const r = await read(); seen.push([what, r.kindEnabled, r.restricted]); };
  await note("new");
  await sql(on!); await sql(on!); await note("on twice");
  await sql(bar); await sql(bar); await note("bar twice");
  await sql(lift); await sql(lift); await note("lift twice");
  const timed = bar.replace("(account_id, kind)", "(account_id, kind, restricted_until)")
    .replace("'practice')", "'practice', now() + interval '1 second')");
  await sql(timed); await note("bar with an end");
  await new Promise((done) => setTimeout(done, 1_200));
  await note("its end is past");
  await sql(bar); await note("bar again over the old one");
  await sql(timed); await new Promise((done) => setTimeout(done, 1_200)); await note("a bar with an end over one without");
  await sql(off!); await sql(off!); await note("off twice");
  expect(seen).toEqual([["new", false, false], ["on twice", true, false], ["bar twice", true, true], ["lift twice", true, false],
    ["bar with an end", true, true], ["its end is past", true, false], ["bar again over the old one", true, true],
    ["a bar with an end over one without", true, false], ["off twice", false, false]]);
  expect((await read(other)).restricted).toBe(false);
  expect((await suite.pool.query("SELECT kind, enabled FROM call_kind_switches ORDER BY kind")).rows)
    .toEqual([{ kind: "open", enabled: false }, { kind: "practice", enabled: false }]);
  expect(await sql(blocks[2]!)).toEqual([{ count: "0" }]);
});
