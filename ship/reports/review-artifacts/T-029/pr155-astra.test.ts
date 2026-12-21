import { randomUUID } from "node:crypto";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { enforceEraBarrier } from "./consent/era.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (id: string, version = 3) => `/v${version}/friendships/${id}/call-consent`;
const until = async (condition: () => boolean | Promise<boolean>, ms = 6_000) => {
  for (const start = Date.now(); !await condition(); await new Promise<void>(resolve => setTimeout(resolve, 20))) {
    if (Date.now() - start > ms) throw new Error("timed out");
  }
};

describe.skipIf(skipDbTests)("T-029 S2b notice job (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let counter = 0;
  let check: (() => Promise<boolean>) | undefined;
  const pushes: Array<{ account: string; kind: string }> = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true }, push: {
      standard: async (account, payload, _signal, canSend) => { check = canSend; pushes.push({ account, kind: payload.kind }); },
      voip: async () => undefined,
    } });
    port = await startServer(app, 0);
  }, 15_000);
  afterAll(async () => { for (const socket of app?.websocketServer.clients ?? []) socket.terminate(); await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: "GET" | "PUT" | "POST", url: string, who: RegisterResponse, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${who.sessionToken}` }, ...(payload && { payload }) });
  async function user() {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `notice_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(response.json());
  }
  async function friends() {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, a!.accountId, b!.accountId]);
    return { id, a: a!, b: b!, writers: new Map<string, { writer: string; seq: number }>() };
  }
  type Friends = Awaited<ReturnType<typeof friends>>;
  // One writer per account; its sequence only grows.
  function v3(f: Friends, who: RegisterResponse, enabled: boolean) {
    const entry = f.writers.get(who.accountId) ?? { writer: randomUUID(), seq: 0 };
    f.writers.set(who.accountId, entry);
    return send("PUT", path(f.id), who, { friendshipId: f.id, enabled, writer: entry.writer, op: randomUUID(), writeSeq: ++entry.seq, base: 0, era: 1 });
  }
  const legacy = (f: Friends, who: RegisterResponse, enabled: boolean) =>
    send("PUT", path(f.id, 1), who, { friendshipId: f.id, enabled });
  async function watch(who: RegisterResponse, protocol = "yaarian.v3") {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [protocol, who.sessionToken]);
    const frames: Array<Record<string, unknown>> = [];
    socket.addEventListener("message", event => { frames.push(JSON.parse(String(event.data)) as Record<string, unknown>); });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });
    return { frames, mutualHints: () => frames.filter(frame => frame.type === "consent.updated" && JSON.stringify(frame).includes('"mutual":true')) };
  }
  const mutualPushes = (who: RegisterResponse) => pushes.filter(push => push.account === who.accountId && push.kind === "consent.mutual").length;
  const notice = async (f: Friends) => (await suite.pool.query<{ announced_a: string; announced_b: string }>(
    "SELECT announced_a::text, announced_b::text FROM pair_notice WHERE friendship_id = $1", [f.id])).rows[0]!;
  const stamps = async (f: Friends) => (await suite.pool.query<{ write_stamp: string }>(
    `SELECT o.write_stamp::text FROM consent_owners o JOIN friendships fr ON fr.id = o.friendship_id
     WHERE o.friendship_id = $1 ORDER BY (o.account_id = fr.account_a) DESC`, [f.id])).rows.map(row => row.write_stamp);

  it("1541 warm edge must precede a rise on a computed-warm friendship", async () => {
    const f = await friends();
    await suite.pool.query("UPDATE friendships SET warmed_up_at=NULL,since=now()-interval '25 hours' WHERE id=$1",[f.id]);
    for (const sender of [f.a,f.b]) await suite.pool.query(
      "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'hi',now())",
      [newOpaqueId("msg"), f.id, sender.accountId]);
    const viewer = await watch(f.a,"yaarian.v1");
    for (const who of [f.a,f.b]) expect((await v3(f,who,true)).statusCode).toBe(200);
    await app.notice.drain();
    expect((await send("GET",path(f.id,2),f.a)).statusCode).toBe(200);
    await app.notice.sweep();
    await app.notice.drain();
    await until(()=>viewer.frames.length>=2);
    expect(viewer.frames.map(frame=>(frame.state as {mutual:boolean}).mutual)).toEqual([false,true]);
  });

  it("1542 old push must fail reauthorization after OFF/ON before final eligibility query", async () => {
    const f = await friends();
    for (const who of [f.a,f.b]) expect((await v3(f,who,true)).statusCode).toBe(200);
    await until(()=>mutualPushes(f.a)===1);
    const old = check!;
    const query = suite.pool.query;
    let changed=false;
    // Advance stamps immediately before the final push eligibility statement.
    suite.pool.query = function (...args: unknown[]) {
      const execute = () => Reflect.apply(query,suite.pool,args);
      if (!changed && String(args[0]).includes("SELECT clock_timestamp()") && String(args[0]).includes("FROM friendships f")) {
        changed=true;
        return (async()=>{
          for (const enabled of [false,true]) expect((await legacy(f,f.b,enabled)).statusCode).toBe(200);
          return execute();
        })();
      }
      return execute();
    } as typeof query;
    try {
      const allowed = await old();
      expect(changed).toBe(true);
      expect(await stamps(f)).toEqual(["1","3"]);
      expect(allowed).toBe(false);
    } finally { suite.pool.query=query; }
  });

  it("1543 pending work must have a finite capacity under sustained distinct-pair arrivals", async () => {
    const {NoticeQueue} = await import("./consent/notice.js");
    let release!:()=>void;
    const hold = new Promise<void>(resolve=>{release=resolve});
    const queue = new NoticeQueue({run:()=>hold,find:async()=>[],onError:()=>{}});
    try {
      for(let i=0;i<5002;i++) queue.enqueue(String(i));
      expect(queue.state().running).toBe(2);
      // Example stress threshold. Replace with the documented cap once selected.
      expect(queue.state().pending).toBeLessThan(5000);
    } finally {release(); await queue.close();}
  });
});
