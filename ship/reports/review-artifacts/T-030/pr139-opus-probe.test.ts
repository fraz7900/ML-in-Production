// PR #139 round-1 Opus probes (F-T-030-1121, F-T-030-1122). Run from services/backend:
//   npx vitest run data/pr139-opus/pr139-opus-probe.test.ts
// Each `it` asserts the behaviour the PR documents; a failure is the reproduction.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

import { CallConsentOffer, Friendship, FriendRequest, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { isolatedDatabase } from "../../src/test-db.js";

describe("PR #139 Opus probes", { timeout: 60_000 }, () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);
  const setEra = (era: number) => db.pool.query("UPDATE consent_era SET era = $1", [era]);

  // F-T-030-1121: README step 4 says "If it fails with `consent_era_behind`, the number was too low". The executable the
  // operator runs (src/index.ts) prints only `startup_failed`, and the logger allowlist never emits consent_era_behind.
  it("1121: the executable tells the operator consent_era_behind when CONSENT_ERA is below the stored era", async () => {
    await setEra(5);
    const env = { ...process.env, DEPLOY_ENV: "development", DATABASE_URL: db.config.DATABASE_URL,
      REDIS_URL: db.config.REDIS_URL, CONSENT_ERA: "4", PORT: "0" };
    const child = spawn("../../node_modules/.bin/tsx", ["src/index.ts"], { env, cwd: process.cwd() });
    let output = "";
    child.stdout.on("data", chunk => { output += String(chunk); });
    child.stderr.on("data", chunk => { output += String(chunk); });
    const code = await new Promise<number | null>(resolve => child.on("exit", resolve));
    await setEra(1);
    expect(code).toBe(1);
    expect(output).toContain("startup_failed"); // what the operator actually sees
    expect(output).toContain("consent_era_behind"); // what README step 4 tells the operator to look for: FAILS
  });

  // F-T-030-1123 (suggested test; PASSES at 6c61949, FAILS with the LOCK TABLE line in era.ts resetConsent removed, which
  // no test in consent-era.test.ts catches): a v1/v2 ON in flight when the barrier starts (it holds the friendship row,
  // as activeFriendship's FOR UPDATE does) must not survive the reset.
  it("1123: an in-flight v1/v2-style ON does not survive the barrier (the table lock bites)", async () => {
    const [a, b] = ["acct_" + randomUUID().replace(/-/g, "").slice(0, 26), "acct_" + randomUUID().replace(/-/g, "").slice(0, 26)].sort();
    const id = "fshp_" + randomUUID().replace(/-/g, "").slice(0, 26);
    const { newOpaqueId } = await import("@yaarian/shared");
    const [x, y] = [newOpaqueId("acct"), newOpaqueId("acct")].sort() as [string, string];
    const f = newOpaqueId("fshp");
    void a; void b; void id;
    await db.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
      ($1, $1, '2026-12-16', true), ($2, $2, '2026-12-16', true)`, [x, y]);
    await db.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())", [f, x, y]);
    const { enforceEraBarrier } = await import("../../src/consent/era.js");
    const tx = await db.pool.connect();
    let barrier: Promise<string> = Promise.resolve("not started");
    let writer = "committed";
    try {
      await tx.query("BEGIN");
      await tx.query("SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", [f]); // activeFriendship's row lock
      barrier = enforceEraBarrier(db.pool, 2).then(r => `reset=${r.reset}`, (e: { code?: string }) => `failed ${e.code}`);
      await new Promise(resolve => setTimeout(resolve, 300));
      await tx.query("INSERT INTO consents VALUES ($1, $2)", [f, x]); // the v1/v2 PUT's ON
      await tx.query("COMMIT");
    } catch (e) {
      writer = `failed ${(e as { code?: string }).code}`;
      await tx.query("ROLLBACK");
    } finally { tx.release(); }
    const outcome = { barrier: await barrier, writer,
      left: (await db.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1", [f])).rowCount };
    await setEra(1);
    // Expected: the barrier waits for the writer, then resets. At 6c61949 one side dies with 40P01 deadlock_detected,
    // because LOCK TABLE takes consents EXCLUSIVE before friendships, the reverse of the writer's order.
    expect(outcome).toEqual({ barrier: "reset=true", writer: "committed", left: 0 });
  });

  // F-T-030-1122: era.ts says a process whose configured era differs from the stored era (a stale primary, or a database
  // restored beneath a running process) "is fenced with 503 and serves nothing". No route calls readServingEra, so a
  // mismatched process keeps serving v2 consent GET/PUT (and mint/join/ring) from the stored rows.
  it("1122: a process whose CONSENT_ERA differs from the stored era refuses consent writes (D-180 runtime fence)", async () => {
    const app = buildApp({ ...db, config: { ...db.config, CONSENT_ERA: 1 } }); // no maintenance: a running process
    await app.ready();
    let n = 0;
    const send = (method: HTTPMethods, url: string, who?: RegisterResponse, payload?: object) => app.inject({
      method, url, ...(who && { headers: { authorization: `Bearer ${who.sessionToken}` } }), ...(payload && { payload }),
    });
    const user = async () => RegisterResponse.parse((await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(), handle: `opus_${randomUUID().replace(/[^a-f]/g, "").slice(0, 10)}${"xy"[++n % 2]}`, clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    })).json());
    const [a, b] = [await user(), await user()];
    const request = FriendRequest.parse((await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" })).json());
    await send("POST", `/v1/friend-requests/${request.id}/actions`, b, { requestId: request.id, action: "accept" });
    const id = Friendship.parse((await send("GET", "/v1/friendships", a)).json<{ items: Friendship[] }>().items[0]).id;
    await db.pool.query("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [id]);

    await setEra(2); // the stored era moved on (another process ran the barrier, or the database was swapped)
    const put = await send("PUT", `/v2/friendships/${id}/call-consent`, a, { friendshipId: id, enabled: true });
    const served = put.statusCode;
    const on = (await db.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, a.accountId])).rowCount;
    await setEra(1);
    await app.close();
    expect({ served, on }).toEqual({ served: 503, on: 0 }); // FAILS: { served: 200, on: 1 }
    expect(CallConsentOffer.safeParse(put.json()).success).toBe(false);
  });
});
