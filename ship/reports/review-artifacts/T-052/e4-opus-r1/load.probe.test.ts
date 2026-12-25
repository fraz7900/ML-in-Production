// Wrong keys: what they cost others (pools of the real server) and what their time says. Tries over the limit beside a held key.
import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HttpError } from "@src/http.js";
import { RateLimiter } from "@src/limits.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, type Kit } from "./kit.js";

const wrong = () => `yr1_${randomBytes(32).toString("base64url")}`;
const at = (all: number[], share: number) => [...all].sort((a, b) => a - b)[Math.floor(all.length * share)]!;

describe("load", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 4, pools: true }); });
  afterAll(async () => { await k?.close(); });
  const ask = (method: "GET" | "DELETE", url: string, token: string) => k.app.inject({ method, url, headers: { authorization: `Bearer ${token}` } });

  it("wrong keys beside a signed-in person", async () => {
    const [who] = await k.two();
    const seen: Record<string, unknown> = {};
    for (const [name, method, url, floods] of [["quiet", "GET", "/v1/me/profile", 0], ["wrong keys, GET", "GET", "/v1/me/profile", 20],
      ["wrong keys, DELETE", "DELETE", "/v1/account", 20], ["wrong keys, GET again", "GET", "/v1/me/profile", 20], ["wrong keys, DELETE again", "DELETE", "/v1/account", 20]] as const) {
      const end = Date.now() + 5_000;
      let flooded = 0;
      const took: number[] = [];
      const codes = new Set<number>();
      let most = 0;
      let waiting = 0;
      const { foreground } = k.pools!;
      const watch = setInterval(() => { most = Math.max(most, foreground.totalCount - foreground.idleCount); waiting = Math.max(waiting, foreground.waitingCount); }, 1);
      await Promise.all([
        ...Array.from({ length: floods }, async () => { while (Date.now() < end) { codes.add((await ask(method, url, wrong())).statusCode); flooded++; } }),
        (async () => {
          while (Date.now() < end) {
            const began = performance.now();
            expect((await k.people.send("GET", "/v1/account/status", who)).statusCode).toBe(200);
            took.push(performance.now() - began);
            await delay(5);
          }
        })()]);
      clearInterval(watch);
      seen[name] = { flooded, codes: [...codes], p50: at(took, 0.5).toFixed(1), p95: at(took, 0.95).toFixed(1), foregroundInUse: most, waiting };
    }
    process.stderr.write(`FLOOD ${JSON.stringify(seen, null, 1)}\n`);
  });

  it("wrong keys while the foreground pool is held: do they wait, and does the pre-auth pool hold them?", async () => {
    const { foreground } = k.pools!;
    const held = await Promise.all(Array.from({ length: 10 }, () => foreground.connect()));
    const out: Record<string, unknown> = {};
    try {
      for (const [method, url] of [["GET", "/v1/me/profile"], ["DELETE", "/v1/account"]] as const) {
        const began = performance.now();
        const reply = await ask(method, url, wrong());
        out[`${method} ${url}`] = [reply.statusCode, Math.round(performance.now() - began)];
      }
    } finally { held.forEach((client) => client.release()); }
    process.stderr.write(`HELD ${JSON.stringify(out)}\n`);
  });

  it("the time of a wrong key, an ended sign-in and another sign-in of a deleted account", async () => {
    const gone = await k.people.person();
    const other = wrong();
    const expired = wrong();
    const living = await k.people.person();
    for (const [token, who, end] of [[other, gone, "1 day"], [expired, living, "-1 day"]] as const) {
      await k.sql("INSERT INTO sessions VALUES (encode(sha256(convert_to($1, 'UTF8')), 'hex'), $2, now() + $3::interval)", [token, who.accountId, end]);
    }
    expect((await k.people.send("DELETE", "/v1/account", gone)).statusCode).toBe(200);
    const took: Record<string, number[]> = { unknown: [], other: [], expired: [], "the one that asked": [] };
    const bodies = new Set<string>();
    for (let n = 0; n < 1_500; n++) {
      for (const [name, token] of [["unknown", wrong()], ["other", other], ["expired", expired], ["the one that asked", gone.sessionToken]] as const) {
        const began = performance.now();
        const reply = await ask("DELETE", "/v1/account", token);
        took[name]!.push(performance.now() - began);
        if (name !== "the one that asked") bodies.add(`${reply.statusCode} ${reply.body} ${JSON.stringify({ ...reply.headers, date: "" })}`);
      }
    }
    process.stderr.write(`TIME ${JSON.stringify(Object.fromEntries(Object.entries(took).map(([name, all]) => [name, [0.1, 0.5, 0.9].map((s) => at(all, s).toFixed(2))])))} ${JSON.stringify([...bodies])}\n`);
    expect(bodies.size).toBe(1);
  });

  it("tries over the limit while the account's key is held", async () => {
    const who: Person = await k.people.person();
    vi.mocked(RateLimiter.prototype.check).mockRejectedValue(new HttpError(429, "rate_limited"));
    const holder = await k.outside.connect();
    const { foreground } = k.pools!;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [who.accountId]);
      const began = performance.now();
      const tries = Array.from({ length: 12 }, () => k.people.send("DELETE", "/v1/account", who).then((r) => [r.statusCode, Math.round(performance.now() - began)]));
      await delay(1_000);
      const inUse = foreground.totalCount - foreground.idleCount;
      const all = await Promise.all(tries);
      process.stderr.write(`OVER ${JSON.stringify({ inUse, all })}\n`);
      expect(inUse).toBeLessThanOrEqual(2);
    } finally { await holder.query("ROLLBACK"); holder.release(); vi.mocked(RateLimiter.prototype.check).mockResolvedValue(); }
  });
});
