import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { test } from "node:test";

import { ServerEvent, roomTokenResponseSchema } from "@yaarian/shared";
import { Client } from "pg";

import { withBackend } from "./e2e-backend.js";
import { HttpClient, parsePrivate } from "./e2e-client.js";
import { assertPrivate } from "./e2e-privacy.js";
import { inspectToken } from "./e2e-token.js";

const callId = `call_${"c".repeat(22)}`;
const frame = { v: 1, type: "call.accepted", eventId: `evt_${"e".repeat(22)}`, callId };
assert.deepEqual(parsePrivate(ServerEvent, frame, "fixture event"), frame);
assert.throws(() => parsePrivate(ServerEvent, { ...frame, extra: true }, "fixture event"), /strict schema/);
assert.throws(() => parsePrivate(ServerEvent, { ...frame, peer: { host: "::1" } }, "fixture event"), /IP literal/);

const accountId = `acct_${"a".repeat(22)}`;
const identity = `cp_${"p".repeat(22)}`;
const handle = "chaiowl";
const exp = 1_800_000_000;
const claims = {
  iss: process.env.LIVEKIT_API_KEY ?? "devkey", sub: identity, name: handle, nbf: exp - 60, exp,
  video: {
    room: callId, roomJoin: true, canPublish: true, canSubscribe: true,
    canPublishData: false, canPublishSources: ["microphone"],
  },
};
const serverUrl = "ws://localhost:7880";
const expiresAt = new Date(exp * 1_000).toISOString();
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const schema = roomTokenResponseSchema({ allowLocalDev: true });

function inspectFixture(payload: object, stableValues = [accountId]) {
  // This fixture exercises claim inspection locally. It has no usable signature.
  const token = `${encode({ alg: "HS256" })}.${encode(payload)}.fixture`;
  return inspectToken(parsePrivate(schema, { token, expiresAt, serverUrl }, "fixture token"),
    callId, handle, [accountId], stableValues);
}

assert.equal(inspectFixture(claims).identity, identity);
assert.throws(() => inspectFixture({ ...claims, metadata: "unexpected" }), /strict schema/);

test("F-T-011-207: underscores delimit phone-like values inside a participant identity", () => {
  assert.equal(inspectFixture(claims).identity, identity);
  assert.throws(() => inspectFixture({ ...claims, sub: `cp_2025550100_${"p".repeat(22)}` }), /phone-like value/);
});

test("F-T-011-302: canonical and compact installation IDs are rejected regardless of case", () => {
  const installId = "abcdefab-cdef-4abc-abcd-efabcdefabcd";
  assert.equal(inspectFixture(claims, [accountId, installId]).identity, identity);
  for (const spelling of [installId, installId.replaceAll("-", "")]) {
    assert.throws(() => inspectFixture({ ...claims, sub: `cp_${spelling.toUpperCase()}` }, [accountId, installId]),
      /contains a stable user value/);
  }
});

const origin = "http://127.0.0.1:4000";
const session = `yr1_${"s".repeat(43)}`;

test("F-T-011-1: room token lifetime is 1–60 seconds", () => {
  for (const ttl of [1, 60]) assert.equal(inspectFixture({ ...claims, nbf: exp - ttl }).identity, identity);
  for (const ttl of [-1, 0, 61, 600, 601]) {
    assert.throws(() => inspectFixture({ ...claims, nbf: exp - ttl }), /invalid LiveKit JWT lifetime/);
  }
});

test("F-T-011-2: offer the ordered protocols and reject credential echo", (t) => {
  let selected = "yaarian.v1";
  let offered: string | string[] | undefined;
  let socketUrl = "";
  t.mock.method(globalThis, "WebSocket", class extends EventTarget {
    static OPEN = 1;
    readonly readyState = 1;
    readonly protocol = selected;
    constructor(url: URL, protocols?: string | string[]) {
      super();
      socketUrl = url.href;
      offered = protocols;
    }
  });
  const client = new HttpClient(new URL(origin), session);
  const stream = client.events();
  assert.equal(socketUrl, "ws://127.0.0.1:4000/v1/events");
  assert(Array.isArray(offered) && offered.length === 2 && offered[0] === "yaarian.v1" && offered[1] === session);
  stream.assertHealthy();
  selected = session;
  assert.throws(() => client.events().assertHealthy(), /unexpected signaling subprotocol/);
});

test("F-T-011-3: IPv6 beside punctuation in a valid chat frame is still private", () => {
  const chat = {
    v: frame.v, eventId: frame.eventId, type: "chat.message", message: {
      id: `msg_${"m".repeat(22)}`, friendshipId: `fshp_${"f".repeat(22)}`, from: accountId,
      text: "hello", sentAt: "2026-12-18T01:02:03Z",
    },
  };
  assert.deepEqual(parsePrivate(ServerEvent, chat, "chat"), chat);
  for (const text of ["ip:2001:db8::1", "Host:fe80::abcd", "2001:db8::1: hello", "ip:::1", "[::1]:443"]) {
    const mutated = ServerEvent.parse({ ...chat, message: { ...chat.message, text } });
    assert.throws(() => parsePrivate(ServerEvent, mutated, "chat"), /IP literal/);
  }
});

test("F-T-011-4: spawned runs isolate Postgres and Redis from parent settings", async (t) => {
  const children: Array<{ args: string[]; env: NodeJS.ProcessEnv }> = [];
  const lifecycle: string[] = [];
  t.mock.method(Client.prototype, "connect", async () => {});
  t.mock.method(Client.prototype, "end", async () => {});
  t.mock.method(Client.prototype, "query", async (sql: string) => { lifecycle.push(sql); });
  t.mock.property(process, "env", {
    DATABASE_URL: "postgresql://127.0.0.1:5432/shared", REDIS_URL: "redis://127.0.0.1:6379/5",
    REDIS_PREFIX: "shared", PGDATABASE: "shared", DEPLOY_ENV: "development",
  });
  t.mock.method(net, "createServer", () => {
    const server = new EventEmitter();
    return Object.assign(server, {
      listen() { queueMicrotask(() => server.emit("listening")); },
      address() { return { port: 4000 }; },
      close(done: () => void) { done(); },
    });
  });
  t.mock.method(childProcess, "spawn", (_bin: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
    children.push({ args, env: options.env });
    const child = new EventEmitter();
    return Object.assign(child, {
      pid: 1, exitCode: null, signalCode: null, kill() { lifecycle.push("stop"); child.emit("exit"); },
    });
  });
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  syncBuiltinESMExports();
  try {
    await assert.rejects(withBackend(async () => { throw new Error("scenario failed"); }), /scenario failed/);
    await withBackend(async () => {});
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.equal(children.length, 2);
  for (const { args, env } of children) {
    const database = new URL(env.DATABASE_URL!).pathname.slice(1);
    assert.match(database, /^yaarian_e2e_[a-f0-9]{24}$/);
    assert.equal(env.REDIS_PREFIX, database);
    assert.equal(env.REDIS_URL, "redis://127.0.0.1:6379");
    assert.equal(env.PGDATABASE, undefined);
    assert.equal(env.DEPLOY_ENV, "test");
    assert(args.some((arg) => arg.endsWith("/e2e-server.ts")));
  }
  assert.notEqual(children[0]!.env.DATABASE_URL, children[1]!.env.DATABASE_URL);
  assert.deepEqual(lifecycle, children.flatMap(({ env }) => [
    `CREATE DATABASE "${env.REDIS_PREFIX}"`, "stop", `DROP DATABASE "${env.REDIS_PREFIX}"`,
  ]));
});

test("F-T-011-5: foreign origins are refused before HTTP can send credentials", async (t) => {
  const requests: Array<{ origin: string; redirect: RequestRedirect | undefined }> = [];
  t.mock.method(globalThis, "fetch", async (url: URL, options: RequestInit) => {
    requests.push({ origin: url.origin, redirect: options.redirect });
    return Response.json({ ok: true });
  });
  const base = new URL(origin);
  const client = new HttpClient(base, session);
  for (const path of ["//other.invalid/test", "https://other.invalid/test", "http://127.0.0.1:4001/test"]) {
    await assert.rejects(client.request({ method: "GET", path }, ServerEvent), /backend origin/);
  }
  t.mock.property(process, "env", { YAARIAN_E2E_BASE_URL: "http://backend.invalid" });
  await assert.rejects(withBackend(async () => {}), /loopback HTTP origin/);
  assert.equal(requests.length, 0);
  base.port = "4001";
  assert.equal(await client.healthy(), true);
  assert.deepEqual(requests, [{ origin, redirect: "error" }]);
});

test("F-T-011-7: identifying field names are refused without a schema", () => {
  for (const field of ["realName", "real_name", "deviceModel", "timeZone"]) {
    assert.throws(() => assertPrivate({ [field]: "Example Value" }, "fixture"), /private field/);
  }
});
