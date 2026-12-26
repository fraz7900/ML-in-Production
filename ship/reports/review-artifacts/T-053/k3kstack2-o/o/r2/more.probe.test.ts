// Round 2, fresh Opus, second set of own rows: a long outage, m and a declined question, the name when a bio is emptied.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";

import { kit, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => { await k.empty(); });
const people = async (n: number) => Promise.all(Array.from({ length: n }, () => k.people.person()));

describe("K3e 573: the database is away for longer than one try", () => {
  for (const mode of ["done", "unsure"]) for (const again of ["1", "2"]) it(`${mode}, then ${again} is typed while it is still away`, async () => {
    const [a, b] = await people(2);
    await k.report(a!, b!);
    let down = false;
    const pool = { connect: async () => {
      if (down) throw new Error("offline");
      const c = await k.command.connect();
      let wrote = false;
      return Object.create(c, { release: { value: (...x: unknown[]) => (c.release as (...y: unknown[]) => void)(...x) },
        query: { value: async (q: unknown, ...x: unknown[]) => {
          const got = await (c.query as unknown as (...y: unknown[]) => Promise<unknown>).call(c, q, ...x);
          if (typeof q === "string" && q.includes("UPDATE accounts SET status")) wrote = true;
          if (wrote && q === "COMMIT") { down = true; if (mode === "unsure") throw new Error("lost acknowledgement"); }
          return got;
        } } });
    } } as never;
    const printed = await k.stand(["1", "1", "x", "1", "ban", again, async () => { down = false; return "q"; }],
      { pool, act: decisionsOn(pool, "s1") });
    const menus = printed.join("\n").split("<clear>").filter((one) => one.includes("1 open reports")).map((one) => one.trim().split("\n").slice(1, -2));
    say(`573 LONG ${mode} ${again}`, { row: await k.row(b!.accountId), menus });
    const known = mode === "done" ? "Done." : "Look again in a minute.";
    expect(menus.at(-2)!.join(" ")).toContain(known);
    expect.soft(menus.at(-1)!.join(" ")).toContain(known);
  });
});

it("K3e 556 and 577: a reader who knows the reporter declines the second of three; is the third reached?", async () => {
  const [a, b, me] = await people(3);
  for (const n of [1, 2, 3]) await k.report(a!, b!, { text: `words number ${n} end` });
  await k.friends(me!, a!);
  const printed = await k.stand(["1", "1", "yes", "m", "no", "1", "yes", "m", "no", "b", "q"], { account: me!.accountId });
  const text = printed.join("\n");
  say("DECLINED", { seen: [1, 2, 3].filter((n) => text.includes(`words number ${n} end`)), last: printed.slice(-8) });
});

it("b2 547: the name on the confirmation of `empty bio` after the person registered anew", async () => {
  const [a, b] = await people(2);
  const profile = (who: typeof b) => k.people.send("PUT", "/v1/me/profile", who!, { interests: ["music"], languages: ["en"], bio: "The same text" });
  await profile(b);
  await k.report(a!, b!);
  let anew = "";
  const printed = await k.stand(["1", async () => "1", async () => {
    const next = await k.reinstall(b!, `new${b!.handle}`.slice(0, 20));
    await profile(next); anew = next.accountId; return "e";
  }, "empty", "b", "b", "q"]);
  const from = printed.findIndex((line) => line.startsWith("Empty the bio of this person"));
  say("EMPTY NAME", { old: b!.handle, confirmation: printed.slice(from, from + 8), after: printed.filter((line) => /^Done|newer account/.test(line)),
    newBio: (await k.sql("SELECT handle, bio FROM accounts WHERE id = $1", [anew]))[0] });
});

it("b2 migration 041: which log lines the database takes, and which it refuses", async () => {
  const c = await k.suite.pool.connect();
  const out: Record<string, string> = {};
  try {
    const columns = "staff, action, account_id, report_id";
    const cases: [string, unknown[]][] = [["empty_bio account", ["s1", "empty_bio", "acct_" + "a".repeat(24), null]], ["empty_bio nothing", ["s1", "empty_bio", null, null]],
      ["empty_bio report", ["s1", "empty_bio", null, "rpt_" + "a".repeat(24)]], ["empty_bio both", ["s1", "empty_bio", "acct_" + "a".repeat(24), "rpt_" + "a".repeat(24)]],
      ["lift account", ["s1", "lift", "acct_" + "a".repeat(24), null]], ["preserve account", ["s1", "preserve", "acct_" + "a".repeat(24), null]],
      ["list", ["s1", "list", null, null]], ["unknown word", ["s1", "empty_all", null, null]]];
    for (const [name, values] of cases) {
      await c.query("BEGIN");
      out[name] = await c.query(`INSERT INTO staff_log (${columns}) VALUES ($1, $2, $3, $4)`, values).then(() => "taken", (e: { code: string; constraint?: string }) => `${e.code} ${e.constraint ?? ""}`);
      await c.query("ROLLBACK");
    }
  } finally { c.release(); }
  say("041 LINES", out);
  expect(out["empty_bio account"]).toBe("taken");
  for (const name of ["empty_bio nothing", "empty_bio report", "empty_bio both", "unknown word", "preserve account"]) expect(out[name]).toMatch(/^23514/);
});
