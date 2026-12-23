// Opus r1 probe: records every SQL text, reply, event and push of the friend-call flows, normalized, so that head and 0e6d2018 can be compared.
import { writeFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { expireRingingCalls, reconcileAcceptedCalls } from "./calls/routes.js";
import { PairLockScenario, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";

const trace: string[] = [];
let on = false;
const names = new Map<string, string>();
const norm = (text: string) => text
  .replace(/\b(acct|call|frnd|friendship|fr|room|cp|evt|treq|syn|RM)_[A-Za-z0-9_-]{10,}/g, (id) => {
    if (!names.has(id)) names.set(id, `<${id.split("_")[0]}${names.size}>`);
    return names.get(id)!;
  })
  .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>").replace(/\s+/g, " ").trim();

const real = Client.prototype.query;
(Client.prototype as unknown as { query: unknown }).query = function (this: Client, ...args: unknown[]) {
  const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string })?.text;
  if (on && text) trace.push(`sql ${norm(text)}`);
  return (real as (...a: unknown[]) => unknown).apply(this, args);
};

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
const rooms = new Map<string, { nonce: string; sid: string }>();
const media: Media = {
  probe: async (id) => rooms.get(id) ?? null,
  open: async (id, nonce) => { const sid = `RM_${id.slice(5)}`; rooms.set(id, { nonce, sid }); return sid; },
  occupied: async () => false, close: async (id) => { rooms.delete(id); },
  rooms: async () => [], participants: async () => [], remove: async () => undefined,
};
beforeAll(async () => { suite = await isolatedDatabase(); s = new PairLockScenario(suite, {}, media); }, 30_000);
afterAll(async () => { await s?.finish(); await suite?.close(); }, 30_000);

it("records friend flows", async () => {
  const role = s.role("setup");
  const services = {
    pool: suite.pool, config: suite.config, media, warnRoomCleanup: () => { trace.push("warnRoomCleanup"); },
    delivery: {
      event: (accounts: string[], body: object) => { trace.push(`event ${norm(JSON.stringify([accounts, body]))}`); },
      standard: (account: string, body: object) => { trace.push(`push ${norm(JSON.stringify([account, body]))}`); },
      voip: () => { trace.push("voip"); }, warnDropped: () => { trace.push("dropped"); },
    },
  } as never;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
  const row = async (id: string) => trace.push(`row ${norm(JSON.stringify((await suite.pool.query("SELECT * FROM calls WHERE id = $1", [id])).rows[0]))}`);
  const step = async (label: string, run: () => Promise<{ statusCode: number; body: string; headers: object }>) => {
    trace.push(`== ${label}`);
    on = true;
    const res = await run();
    await settle();
    on = false;
    const { "cache-control": cc, vary, "content-type": ct } = res.headers as Record<string, string>;
    trace.push(`reply ${res.statusCode} ${cc} ${vary} ${ct} ${norm(res.body)}`);
    return res;
  };
  const pair = async (): Promise<[User, User, string]> => {
    const [a, b] = await s.users(2) as [User, User];
    const ab = await s.callEnabled(a, b);
    return [a, b, ab];
  };
  const view = { "Call-View": "2" };
  const act = (u: User, id: string, action: string, h = {}) => () => s.send(role, "POST", `/v1/calls/${id}/actions`, u, { callId: id, action }, h);
  const get = (u: User, id: string, h = {}) => () => s.send(role, "GET", `/v1/calls/${id}`, u, undefined, h);
  const ring = (u: User, f: string) => () => s.send(role, "POST", "/v1/calls", u, { friendshipId: f });

  {
    const [a, b, f] = await pair();
    const id = (await step("ring", ring(a, f))).body.match(/call_[A-Za-z0-9_-]+/)![0];
    await step("get ringing", get(b, id, view));
    for (const [who, u] of [["caller", a], ["callee", b]] as const) if (who === "caller") { await step("caller accept", act(u, id, "accept")); await step("caller decline", act(u, id, "decline")); }
    await step("callee cancel", act(b, id, "cancel"));
    await step("end ringing", act(b, id, "end"));
    await step("accept", act(b, id, "accept", view));
    await step("accept again", act(b, id, "accept", view));
    await step("decline accepted", act(b, id, "decline"));
    await step("get accepted", get(a, id, view));
    await step("token", () => s.send(role, "POST", `/v1/calls/${id}/token`, a).then((r) => ({ ...r, statusCode: r.statusCode, headers: r.headers, body: String(r.statusCode) })));
    await step("end", act(a, id, "end", view));
    await step("end again", act(b, id, "end"));
    await step("accept ended", act(b, id, "accept"));
    await step("get ended", get(b, id));
    await row(id);
    const second = (await step("ring after end", ring(b, f))).body.match(/call_[A-Za-z0-9_-]+/)![0];
    await step("decline", act(a, second, "decline"));
    await row(second);
    const third = (await step("ring 3", ring(b, f))).body.match(/call_[A-Za-z0-9_-]+/)![0];
    await step("cancel", act(b, third, "cancel"));
    await row(third);
  }
  {
    const [a, b, f] = await pair();
    const id = (await step("ring expiring", ring(a, f))).body.match(/call_[A-Za-z0-9_-]+/)![0];
    await suite.pool.query("UPDATE calls SET ring_expires_at = clock_timestamp() - interval '1 ms', created_at = clock_timestamp() - interval '2 s' WHERE id = $1", [id]);
    await step("get expired", get(b, id));
    await step("accept expired", act(b, id, "accept"));
    await row(id);
    const second = (await step("ring sweep", ring(a, f))).body.match(/call_[A-Za-z0-9_-]+/)![0];
    await suite.pool.query("UPDATE calls SET ring_expires_at = clock_timestamp() - interval '1 ms', created_at = clock_timestamp() - interval '2 s' WHERE id = $1", [second]);
    trace.push("== ring sweep"); on = true; await expireRingingCalls(services); await settle(); on = false;
    await row(second);
    const third = (await step("ring overdue", ring(a, f))).body.match(/call_[A-Za-z0-9_-]+/)![0];
    await step("accept overdue", act(b, third, "accept"));
    await suite.pool.query("UPDATE calls SET ring_expires_at = clock_timestamp() - interval '121 min', created_at = clock_timestamp() - interval '122 min', accepted_at = clock_timestamp() - interval '121 min' WHERE id = $1", [third]);
    await step("get overdue", get(a, third, view));
    trace.push("== deadline sweep"); on = true; await reconcileAcceptedCalls(services); await settle(); on = false;
    await row(third);
    const fourth = (await step("ring 4", ring(a, f))).body.match(/call_[A-Za-z0-9_-]+/)![0];
    await step("accept 4", act(b, fourth, "accept"));
    await step("replace accepted empty", ring(b, f));
    await row(fourth);
  }
  for (const accepted of [false, true]) {
    const [a, b, f] = await pair();
    const id = (await step("ring before block", ring(a, f))).body.match(/call_[A-Za-z0-9_-]+/)![0];
    if (accepted) await step("accept before block", act(b, id, "accept"));
    await step("block", () => s.send(role, "POST", "/v1/blocks", b, { accountId: a.accountId }));
    await row(id);
    await step("get after block", get(a, id));
  }
  writeFileSync(process.env.TRACE_OUT!, `${trace.join("\n")}\n`);
  expect(trace.length).toBeGreaterThan(100);
}, 60_000);
