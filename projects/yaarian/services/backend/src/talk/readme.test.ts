// T-041 S6d4: what the README tells an operator about practice calls. The list of what must hold before they are switched
// on keeps its two last conditions (F-T-041-2439), and the SQL it gives works as written (F-T-041-2440).
import { readFileSync } from "node:fs";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isolatedDatabase, skipDbTests } from "../test-db.js";

const README = readFileSync(new URL("../../README.md", import.meta.url), "utf8");
const section = README.split("### Practice calls: switching them on and off")[1]!.split("\n### ")[0]!;

it("names the legal and age work, and last the user's own yes, before practice calls go on (D-276)", () => {
  const list = section.split("**Before they are switched on**")[1]!.split("\n**")[0]!;
  expect(list).toContain("legal and age work");
  expect(list.trimEnd().split("\n").at(-1)).toContain("the user's own separate yes");
});

describe.skipIf(skipDbTests)("the SQL of the README (requires compose)", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 60_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  it("switches the kind on and off, bars a person also over an old bar, lifts it, and counts running calls", async () => {
    const account = newOpaqueId("acct");
    await suite.pool.query(`INSERT INTO accounts (id, handle, declared_adult, accepted_terms_version)
      VALUES ($1, 'readme_one', true, '2026-12-16')`, [account]);
    const blocks = [...section.matchAll(/```sql\n([\s\S]*?)```/g)].map((found) => found[1]!);
    const [on, off, bar, lift, running] = blocks.join("\n").split(";").map((text) => text.replace(/--.*$/gm, "").trim())
      .filter(Boolean).map((text) => text.replace("acct_…", account));
    const enabled = async () => (await suite.pool.query("SELECT enabled FROM call_kind_switches WHERE kind = 'practice'")).rows[0];
    await suite.pool.query(on!);
    expect(await enabled()).toEqual({ enabled: true });
    await suite.pool.query(off!);
    expect(await enabled()).toEqual({ enabled: false });
    await suite.pool.query(`INSERT INTO call_kind_restrictions (account_id, kind, restricted_until)
      VALUES ($1, 'practice', clock_timestamp() - interval '1 day')`, [account]);
    await suite.pool.query(bar!);
    const bars = async () => (await suite.pool.query("SELECT restricted_until FROM call_kind_restrictions")).rows;
    expect(await bars()).toEqual([{ restricted_until: null }]);
    await suite.pool.query(lift!);
    expect(await bars()).toEqual([]);
    expect((await suite.pool.query(running!)).rows).toEqual([{ count: "0" }]);
  });
});
