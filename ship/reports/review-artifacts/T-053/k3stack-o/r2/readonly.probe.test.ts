// Whatever is typed, reading changes nothing but staff_log's reading lines and `opened_at`. At the head of K3b1 every word is
// typed; at a head with decisions the four words are left out (READONLY_WORDS=all puts them in).
import { createHash } from "node:crypto";

import { afterAll, beforeAll, expect, it } from "vitest";

import { suspend } from "@src/staff/decide.js";

import { kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });

let seed = Number(process.env.SEED ?? 461);
const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
const WORDS = ["preserve", "suspend", "ban", "lift", "close"];

async function everything() {
  const tables = (await k.sql(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema()
    AND table_type = 'BASE TABLE' ORDER BY 1`)).map((row) => row.name as string);
  const all: Record<string, string> = {};
  for (const name of tables) {
    const minus = name === "reports" ? " - 'opened_at'" : "";
    const [{ text }] = await k.sql(name === "staff_log"
      ? "SELECT count(*)::text AS text FROM staff_log WHERE action NOT IN ('list', 'open_report', 'refused')"
      : `SELECT COALESCE(string_agg(line, E'\\n' ORDER BY line), '') AS text FROM (SELECT (to_jsonb(t)${minus})::text AS line FROM "${name}" t) x`);
    all[name] = createHash("sha256").update(text).digest("hex");
  }
  return all;
}

it("nothing is changed by 60 sittings of 40 answers", async () => {
  const [a, b, c, me] = [await k.people.person(), await k.people.person(), await k.people.person(), await k.people.person()];
  await k.friends(a, b);
  await k.friends(me, c);
  for (const [by, about, category] of [[a, b, "harassment"], [c, a, "minor_safety"], [b, me, "other"], [me, b, "other"], [b, c, "self_harm"]] as const) {
    await k.report(by, about, { category });
  }
  await suspend(k.services, "s9", c.accountId, RULES);
  const before = await everything();
  const words = process.env.READONLY_WORDS === "all" ? WORDS : [];
  const odd = ["0", "-1", "1.5", "1e0", "01", "0x1", " 1", "Preserve", "SUSPEND", "ban!", "\u0000", "'; DROP TABLE reports; --", "\u200Blift", "999999999999", "NaN"];
  const seen = new Map<string, number>();
  for (let sitting = 0; sitting < 60; sitting++) {
    let left = 40;
    const { runMenu } = await import("@src/staff/menu.js");
    const { decisionsOn } = await import("./kit.js");
    const answer = (prompt: string) => {
      seen.set(prompt.slice(0, 30), (seen.get(prompt.slice(0, 30)) ?? 0) + 1);
      if (left-- <= 0) return prompt === "> " ? "q" : "b";
      return pick(["1", "1", "2", "3", "4", "n", "p", "b", "s", "x", "c", "p", "yes", "no", "", "One sentence.", ...words, ...odd]);
    };
    await runMenu({ pool: k.command, reader: { staff: "s1", ...sitting % 2 && { account: me.accountId } }, retentionDays: 30,
      adultsOnly: sitting % 3 === 0, act: decisionsOn(k.command, "s1"),
      terminal: { width: () => 60, print: () => undefined, clear: () => undefined, ask: async (prompt) => answer(prompt) } } as never);
  }
  say("ASKED", Object.fromEntries(seen));
  const after = await everything();
  expect(Object.keys(before).filter((name) => before[name] !== after[name])).toEqual([]);
});
