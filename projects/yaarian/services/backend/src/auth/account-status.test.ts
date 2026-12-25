// T-053 S1b: a suspended or banned person can read until when and why, in broad words. Nothing here suspends anybody.
import { readFileSync } from "node:fs";

import { AccountStatusView } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { RateLimiter } from "../limits.js";
import { PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import * as sessionLookup from "./session-lookup.js";

describe.skipIf(skipDbTests)("T-053 S1b the status of one's own account (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let api: Role;
  const UNTIL = "2027-01-02T03:04:05.000Z";

  beforeAll(async () => {
    suite = await isolatedDatabase();
    s = new PairLockScenario(suite);
    api = s.role("api");
  });
  afterAll(async () => { await s.finish(); await suite.close(); });

  const person = async () => (await s.users(1))[0]!;
  const set = (who: User, status: string, until: string | null = null, reason: string | null = null) => suite.pool.query(
    `UPDATE accounts SET status = $2, suspended_until = $3, status_reason = $4, closed_at = NULL WHERE id = $1`,
    [who.accountId, status, until, reason]);
  const read = async (who?: User) => {
    const reply = await s.send(api, "GET", "/v1/account/status", who);
    return { got: [reply.statusCode, reply.json()], cache: reply.headers["cache-control"] };
  };

  it.each([
    ["active", null, null, { status: "active" }],
    ["suspended", UNTIL, "review", { status: "suspended", until: UNTIL, reason: "review" }],
    ["suspended", null, "adults_only", { status: "suspended", until: null, reason: "adults_only" }],
    ["banned", null, "harassment", { status: "banned", reason: "harassment" }],
    // A row from before the two columns.
    ["suspended", null, null, { status: "suspended", until: null, reason: "rules" }],
    ["banned", null, null, { status: "banned", reason: "rules" }],
  ] as const)("tells a %s person, until %s, why %s", async (status, until, reason, expected) => {
    const who = await person();
    await set(who, status, until, reason);
    const { got, cache } = await read(who);
    expect(got).toEqual([200, AccountStatusView.parse(expected)]);
    expect(cache).toBe("no-store");
  });

  it("answers 401 without a sign-in and to a closed account, also one closed while it was asking", async () => {
    const who = await person();
    const signedOut = [401, { error: "unauthorized" }];
    expect((await read()).got).toEqual(signedOut);
    const close = () => suite.pool.query(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(),
      line_id = COALESCE(line_id, gen_random_uuid()), install_hash = NULL, install_id = NULL WHERE id = $1`, [who.accountId]);
    const lookup = sessionLookup.lookupSession;
    vi.spyOn(sessionLookup, "lookupSession").mockImplementationOnce(async (...args) => {
      const found = await lookup(...args);
      await close();
      return found;
    });
    expect((await read(who)).got).toEqual(signedOut);
    vi.restoreAllMocks();
    expect((await read(who)).got).toEqual(signedOut);
  });

  it("limits how often it is asked, each account for itself", async () => {
    const [who, other] = [await person(), await person()];
    const check = vi.spyOn(RateLimiter.prototype, "check");
    for (let n = 0; n < 30; n += 1) expect((await read(who)).got[0]).toBe(200);
    expect(await read(who)).toEqual({ got: [429, { error: "rate_limited" }], cache: "no-store" });
    expect((await read(other)).got[0]).toBe(200);
    expect(check).toHaveBeenCalledWith("accountStatus", who.accountId);
    vi.restoreAllMocks();
  });

  it.each(["2020-01-01T00:00:00.000Z", "9999-12-31T23:59:59.999Z"])("can say the end %s, the edge of what is stored", async (end) => {
    const who = await person();
    await set(who, "suspended", end);
    expect((await read(who)).got).toEqual([200, { status: "suspended", until: end, reason: "rules" }]);
  });

  it("suspends, bans and lifts with the statements of the README (F-T-053-122)", async () => {
    const who = await person();
    const section = readFileSync(new URL("../../README.md", import.meta.url), "utf8")
      .split("## 401 and 403: a suspended person keeps the sign-in")[1]!.split("\n## ")[0]!;
    const statements = [...section.matchAll(/```sql\n([\s\S]*?)```/g)].flatMap((found) => found[1]!.split(";"))
      .map((text) => text.replace(/--.*$/gm, "").trim().replace("acct_…", who.accountId)).filter(Boolean);
    const seen = [];
    for (const statement of statements) {
      expect((await suite.pool.query(statement)).rowCount).toBe(1);
      seen.push((await read(who)).got[1].status);
    }
    expect(seen).toEqual(["suspended", "banned", "active"]);
  });

  it("keeps in the database only what fits the status", async () => {
    const who = await person();
    for (const [status, until, reason] of [
      ["active", null, "rules"], ["active", UNTIL, null], ["banned", UNTIL, null], ["suspended", null, "reported"],
      ["suspended", "infinity", null],
      // Ends that the contract cannot say (F-T-053-121).
      ["suspended", "-infinity", null], ["suspended", "2019-12-31T23:59:59.999Z", null],
      ["suspended", "9999-12-31T23:59:59-05:00", null], ["suspended", "12026-01-01T00:00:00Z", null],
      ["suspended", "0044-03-15 00:00:00 BC", null],
    ] as const) {
      await expect(set(who, status, until, reason), `${status} ${until} ${reason}`).rejects.toMatchObject({ code: "23514" });
    }
    await expect(suite.pool.query(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(),
      line_id = COALESCE(line_id, gen_random_uuid()), install_hash = NULL, install_id = NULL, status_reason = 'spam' WHERE id = $1`, [who.accountId])).rejects.toMatchObject({ code: "23514" });
    // Not validated: adding it read no row, so the table was never held for a scan.
    const { rows } = await suite.pool.query("SELECT convalidated FROM pg_constraint WHERE conname = 'accounts_status_detail_check' AND conrelid = 'accounts'::regclass");
    expect(rows).toEqual([{ convalidated: false }]);
  });
});
