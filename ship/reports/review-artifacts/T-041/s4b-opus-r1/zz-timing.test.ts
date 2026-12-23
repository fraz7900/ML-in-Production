// Opus r1 measurement for F-T-041-701: the caller's refused token request on an ended practice call, hung up against blocked.
// Requests alternate between the two calls; 18 each per pair (the limit is 20 a minute), four pairs.
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { RegisterResponse } from "@yaarian/shared";
import { expect, it } from "vitest";

import { buildApp } from "./app.js";
import { isolatedDatabase } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";
import { roomStub } from "./test-room-media.js";

it("measures", async () => {
  const suite = await isolatedDatabase();
  const push = { standard: async () => undefined, voip: async () => undefined };
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: roomStub().media, push });
  try {
    await app.ready();
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true");
    let n = 0;
    const person = async () => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `zt${String.fromCharCode(97 + (n += 1))}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json());
    const times: Record<"hungUp" | "blocked", number[]> = { hungUp: [], blocked: [] };
    for (let pair = 0; pair < 4; pair += 1) {
      const calls = [];
      for (const kind of ["hungUp", "blocked"] as const) {
        const [caller, callee] = [await person(), await person()];
        const { callId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, { state: "ended", endedAt: new Date(), endKind: "hangup" });
        if (kind === "blocked") await suite.pool.query("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [callee.accountId, caller.accountId]);
        calls.push({ kind, callId, caller });
      }
      await suite.pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp()");
      for (let turn = 0; turn < 18; turn += 1) for (const { kind, callId, caller } of turn % 2 ? calls : [...calls].reverse()) {
        const from = performance.now();
        const reply = await app.inject({ method: "POST", url: `/v1/calls/${callId}/token`, headers: { authorization: `Bearer ${caller.sessionToken}` } });
        const took = performance.now() - from;
        expect(reply.statusCode).toBe(403);
        if (turn > 1) times[kind].push(took);
      }
    }
    const at = (list: number[], q: number) => [...list].sort((a, b) => a - b)[Math.floor(list.length * q)]!.toFixed(2);
    const result = Object.fromEntries(Object.entries(times).map(([kind, list]) => [kind, { n: list.length, p10: at(list, 0.1), median: at(list, 0.5), p90: at(list, 0.9) }]));
    writeFileSync(new URL("../zz-timing.json", import.meta.url), JSON.stringify(result));
  } finally {
    await app.close();
    await suite.close();
  }
}, 50_000);
