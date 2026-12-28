// F-T-030-1901 (T-030): a v3 socket's offer is minted at dispatch with plain reads and no owner-row lock (D-182 item 4), so every
// fact in it (own_version, generation, both toggles) must come from ONE statement. Each schedule pauses the mint AFTER the
// statement that read the facts (event-driven: the test waits for the pause and asserts it was reached; the timers are
// watchdogs only), changes the row from another request, then lets the mint finish. The pause points are written by what the
// statement reads, not by its text, so they hold before and after the fix. Real Postgres (requires compose; YAARIAN_DB_TESTS=0 skips).
import { randomUUID } from "node:crypto";

import { newOpaqueId, OrderedConsentOffer, OrderedConsentReply, RegisterResponse } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import * as v3 from "./consent/v3.js";
import { openReceipt } from "./consent/receipts.js";
import type { V3Delivery } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (id: string) => `/v3/friendships/${id}/call-consent`;
const WATCHDOG_MS = 8_000;
const VALUE_MINE_MUTUAL_WARM = 7;
const VALUE_MINE_WARM = 5;

async function withinWatchdog<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const watchdog = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`watchdog: ${what}`)), WATCHDOG_MS); });
  try {
    return await Promise.race([work, watchdog]);
  } finally {
    clearTimeout(timer);
  }
}

describe.skipIf(skipDbTests)("F-T-030-1901 v3 mint facts come from one snapshot (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let delivery: V3Delivery;
  let counter = 0;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    const real = v3.orderedDelivery;
    vi.spyOn(v3, "orderedDelivery").mockImplementation(services => { delivery = real(services); return delivery; });
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
  }, 15_000);
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: "GET" | "PUT" | "POST", url: string, who?: RegisterResponse, payload?: object, headers: Record<string, string> = {}) =>
    app.inject({ method, url, headers: { ...(who && { authorization: `Bearer ${who.sessionToken}` }), ...headers }, ...(payload && { payload }) });
  async function user() {
    const response = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `v3_mint_${++counter}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
    expect(response.statusCode).toBe(201);
    return RegisterResponse.parse(response.json());
  }
  async function friends() {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, a!.accountId, b!.accountId]);
    return { id, a: a!, b: b! };
  }
  type Friends = Awaited<ReturnType<typeof friends>>;

  // A legacy-style ON (a consents row, as the v2 route writes it): it changes no owner row, so own_version and generation stay.
  const legacyOn = (f: Friends, who: RegisterResponse) =>
    suite.pool.query("INSERT INTO consents (friendship_id, account_id) VALUES ($1, $2)", [f.id, who.accountId]);
  const put = (f: Friends, who: RegisterResponse, enabled: boolean) => send("PUT", path(f.id), who,
    { friendshipId: f.id, enabled, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 });
  const get = (f: Friends, who: RegisterResponse) => send("GET", path(f.id), who, undefined, { "consent-writer": randomUUID() });
  const confirm = (f: Friends, who: RegisterResponse, receipt: string) => send("POST", `${path(f.id)}/confirm`, who, { receipt });
  async function stored(f: Friends, who: RegisterResponse) {
    return (await suite.pool.query<{ revision: number | null; value: number | null; generation: number }>(`
      SELECT confirmed_revision::int AS revision, confirmed_value AS value, generation::int AS generation FROM consent_owners
      WHERE friendship_id = $1 AND account_id = $2`, [f.id, who.accountId])).rows[0];
  }

  /**
   * Runs the real `mint` on its own connection and transaction (READ COMMITTED, as the socket's authorization transaction is),
   * recording every statement. With `stopAfter`, the mint is parked right after the first statement it matches returns, with
   * that statement's rows already read: `reached` settles when the pause is reached, `release()` lets the mint go on.
   */
  function mint(f: Friends, who: RegisterResponse, stopAfter?: (sql: string) => boolean) {
    const statements: string[] = [];
    let reach!: () => void;
    let release!: () => void;
    const reached = new Promise<void>(resolve => { reach = resolve; });
    const resume = new Promise<void>(resolve => { release = resolve; });
    const offer = (async () => {
      const client: PoolClient = await suite.pool.connect();
      const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
      let parked = false;
      try {
        await query("BEGIN");
        (client as unknown as { query: unknown }).query = async (...args: unknown[]) => {
          const sql = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
          statements.push(sql.replace(/\s+/g, " ").trim());
          const result = await query(...args);
          if (stopAfter && !parked && stopAfter(sql)) {
            parked = true;
            reach();
            await resume;
          }
          return result;
        };
        return await delivery.mint(client, who.accountId, f.id);
      } finally {
        (client as unknown as { query: unknown }).query = query;
        try {
          await query("ROLLBACK");
        } finally {
          client.release();
        }
      }
    })();
    // A failed test must not leave a parked mint holding its connection: the afterAll would wait for it.
    const settle = async () => { release(); await offer.then(() => undefined, () => undefined); };
    return { statements, reached, release, offer, settle };
  }
  // The statement that reads the toggles, and the one that reads own_version: one and the same statement after the fix.
  const readsToggles = (sql: string) => /FROM consents\b/.test(sql);
  const readsOwnVersion = (sql: string) => sql.includes("own_version");

  it("A: a mint whose toggles are old never seals them under a newer generation (the stale offer confirms 409, not 200)", async () => {
    const f = await friends();
    await legacyOn(f, f.a);
    const run = mint(f, f.a, readsToggles);
    try {
      await withinWatchdog(run.reached, "the mint did not reach its pause after the toggle statement");
      // The friend turns ON; the viewer reads and confirms the newer mutual offer: generation 0 -> 1.
      expect((await put(f, f.b, true)).statusCode).toBe(200);
      const fresh = OrderedConsentReply.parse((await get(f, f.a)).json()).offer;
      expect(fresh).toMatchObject({ mine: true, mutual: true, warmedUp: true });
      expect((await confirm(f, f.a, fresh.receipt)).statusCode).toBe(200);
      expect(await stored(f, f.a)).toEqual({ revision: 1, value: VALUE_MINE_MUTUAL_WARM, generation: 1 });

      run.release();
      const stale = OrderedConsentOffer.parse(await withinWatchdog(run.offer, "the mint did not finish"));
      expect(stale).toMatchObject({ mine: true, mutual: false, warmedUp: true });
      const refused = await confirm(f, f.a, stale.receipt);
      expect(refused.statusCode).toBe(409);
      // Whatever the answer, the newer confirmed value is never overwritten by the older offer.
      expect(await stored(f, f.a)).toEqual({ revision: 1, value: VALUE_MINE_MUTUAL_WARM, generation: 1 });
      expect(openReceipt(stale.receipt, f.a.accountId, f.id, 1)).toMatchObject({ value: VALUE_MINE_WARM, generation: "0" });
    } finally {
      await run.settle();
    }
  });

  it("A control: the same pause with nothing changed in between gives an offer that confirms 200", async () => {
    const f = await friends();
    await legacyOn(f, f.a);
    const run = mint(f, f.a, readsToggles);
    try {
      await withinWatchdog(run.reached, "the mint did not reach its pause after the toggle statement");
      run.release();
      const offer = OrderedConsentOffer.parse(await withinWatchdog(run.offer, "the mint did not finish"));
      expect(offer).toMatchObject({ mine: true, mutual: false, warmedUp: true, ownVersion: 0 });
      expect((await confirm(f, f.a, offer.receipt)).statusCode).toBe(200);
      expect(await stored(f, f.a)).toEqual({ revision: 1, value: VALUE_MINE_WARM, generation: 1 });
    } finally {
      await run.settle();
    }
  });

  it("B: a viewer write that commits after the mint's own_version read never goes out with the old ownVersion", async () => {
    const f = await friends();
    await legacyOn(f, f.a);
    const run = mint(f, f.a, readsOwnVersion);
    try {
      await withinWatchdog(run.reached, "the mint did not reach its pause after the own_version statement");
      const off = OrderedConsentReply.parse((await put(f, f.a, false)).json());
      expect(off.offer).toMatchObject({ mine: false, ownVersion: 1 });

      run.release();
      const minted = OrderedConsentOffer.parse(await withinWatchdog(run.offer, "the mint did not finish"));
      // One snapshot: either everything before the viewer's write, or everything after it. Never the new toggles under ownVersion 0.
      expect({ mine: minted.mine, ownVersion: minted.ownVersion }).toEqual({ mine: true, ownVersion: 0 });
    } finally {
      await run.settle();
    }
  });

  it("B control: a mint that starts after the viewer's write reads the new toggle and the new ownVersion", async () => {
    const f = await friends();
    await legacyOn(f, f.a);
    expect((await put(f, f.a, false)).statusCode).toBe(200);
    const run = mint(f, f.a, readsOwnVersion);
    try {
      await withinWatchdog(run.reached, "the mint did not reach its pause after the own_version statement");
      run.release();
      const minted = OrderedConsentOffer.parse(await withinWatchdog(run.offer, "the mint did not finish"));
      expect({ mine: minted.mine, ownVersion: minted.ownVersion }).toEqual({ mine: false, ownVersion: 1 });
    } finally {
      await run.settle();
    }
  });

  // F-T-030-2001 (from #172 Astra review): warm-up comes from the mint snapshot, and the receipt TTL counts from after it.
  it("warm-up and receipt TTL follow the mint snapshot", async () => {
    const f = await friends();
    await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [f.id]);
    let now = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    const run = mint(f, f.a, readsToggles);
    try {
      await withinWatchdog(run.reached, "the mint did not reach its pause after the toggle statement");
      await suite.pool.query("UPDATE friendships SET warmed_up_at = clock_timestamp() WHERE id = $1", [f.id]);
      now += 5_000;
      const earliest = Date.now();
      run.release();
      const offer = OrderedConsentOffer.parse(await withinWatchdog(run.offer, "the mint did not finish"));
      expect(offer.warmedUp).toBe(false);
      expect(openReceipt(offer.receipt, f.a.accountId, f.id, 1)!.expiresAt).toBeGreaterThanOrEqual(earliest + 60_000);
      expect(OrderedConsentOffer.parse(await withinWatchdog(mint(f, f.a).offer, "the second mint did not finish")).warmedUp).toBe(true);
    } finally {
      nowSpy.mockRestore();
      await run.settle();
    }
  });

  it("F-T-030-2022: a warm-up read before the toggles never goes out with newer toggles", async () => {
    const f = await friends();
    await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [f.id]);
    const run = mint(f, f.a, sql => sql.includes("friendship_warmed"));
    try {
      await withinWatchdog(run.reached, "the mint did not reach its pause after the warm-up statement");
      await suite.pool.query("UPDATE friendships SET warmed_up_at = clock_timestamp() WHERE id = $1", [f.id]);
      await legacyOn(f, f.a);
      run.release();
      const { mine, warmedUp } = OrderedConsentOffer.parse(await withinWatchdog(run.offer, "the mint did not finish"));
      expect({ mine, warmedUp }).toEqual({ mine: false, warmedUp: false });
    } finally {
      await run.settle();
    }
  });

  // Gate class 8 (docs/lessons.md Part D): two runs that differ only in the friend's private toggle, the viewer being OFF in both.
  it("the viewer's offer and waiting do not depend on the friend's toggle while the viewer is OFF", async () => {
    async function run(friendOn: boolean) {
      const f = await friends();
      if (friendOn) await legacyOn(f, f.b);
      // The friend's rows are locked by another session for the whole run: a mint or a GET that waited on them would not finish.
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", [f.id, f.b.accountId]);
        await holder.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", [f.id, f.b.accountId]);
        const minting = mint(f, f.a);
        const started = performance.now();
        const minted = OrderedConsentOffer.parse(await withinWatchdog(minting.offer, "the mint waited on the friend's rows"));
        const mintMs = performance.now() - started;
        const read = await get(f, f.a);
        return { minted: { ...minted, friendshipId: "", receipt: "" }, statements: minting.statements, mintMs, status: read.statusCode,
          body: { ...OrderedConsentReply.parse(read.json()).offer, friendshipId: "", receipt: "" }, readMs: performance.now() - started - mintMs };
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    }
    const off = await run(false);
    const on = await run(true);
    expect(on.minted).toMatchObject({ mine: false, mutual: false });
    expect(on.minted).toEqual(off.minted);
    expect(on.status).toBe(off.status);
    expect(on.body).toEqual(off.body);
    expect(on.statements).toEqual(off.statements); // the same statements, so the same waiting
    expect(on.statements.length).toBeGreaterThan(0);
    // The only row lock a mint takes is the shared era fence; no owner, writer or consent row, the friend's least of all.
    expect(on.statements.filter(statement => /\bFOR (UPDATE|NO KEY UPDATE|SHARE|KEY SHARE)\b/.test(statement)))
      .toEqual(["SELECT era::text FROM consent_era FOR SHARE"]);
    expect(Math.abs(on.readMs - off.readMs)).toBeLessThan(600); // both GETs are held to the t+2 s release
  });
});
