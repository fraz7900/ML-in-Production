// From projects/yaarian after npm run build:shared, run node --import tsx --test /path/to/astra-review.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { pathToFileURL } from "node:url";
import { EventEmitter } from "node:events";
import cp from "node:child_process";
import net from "node:net";
const root = pathToFileURL(process.cwd() + "/");
const shared = createRequire(root.href + "package.json")("@yaarian/shared");
const source = name => import(new URL("scripts/e2e-" + name + ".ts", root));
const { HttpClient, parsePrivate } = await source("client");
const { inspectToken } = await source("token");
const { assertPrivate } = await source("privacy");
const { withBackend } = await source("backend");
const local = new URL("http://127.0.0.1:1234");
const session = shared.SessionToken.parse("yr1_" + "s".repeat(43));
const id = prefix => prefix + "_" + "a".repeat(22);
function socket(t, selected) {
  let offerOK = false;
  const original = globalThis.WebSocket;
  t.after(() => { globalThis.WebSocket = original; });
  globalThis.WebSocket = class extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    protocol = selected;
    constructor(url, protocols) {
      super();
      assert(url.href === "ws://127.0.0.1:1234/v1/events");
      offerOK = Array.isArray(protocols) && protocols.length === 2 &&
        protocols[0] === "yaarian.v1" && protocols[1] === session;
    }
  };
  return { stream: new HttpClient(local, session).events(), offerOK };
}
test("F-T-011-1 offer the fixed protocol followed by the session", t => {
  assert(socket(t, "yaarian.v1").offerOK);
});
test("F-T-011-1 accept the documented protocol", async t => {
  await socket(t, "yaarian.v1").stream.ready();
});
test("F-T-011-1 reject credential echo", async t => {
  await assert.rejects(socket(t, session).stream.ready());
});
function inspect(ttl, extra = {}, header = {}) {
  const enc = x => Buffer.from(JSON.stringify(x)).toString("base64url");
  const exp = Math.floor(Date.now()/1000) + ttl;
  const payload = { iss: process.env.LIVEKIT_API_KEY ?? "devkey", sub: id("cp"), name: "chaiowl",
    nbf: exp - ttl, exp, video: {room:id("call"), roomJoin:true, canPublish:true, canSubscribe:true,
    canPublishData:false, canPublishSources:["microphone"]}, ...extra };
  const token = [enc({alg:"HS256", ...header}), enc(payload), "fixture"].join(".");
  try {
    const access = parsePrivate(shared.roomTokenResponseSchema({allowLocalDev:true}),
      {token,expiresAt:new Date(exp*1000).toISOString(),serverUrl:"ws://localhost:7880"}, "response");
    inspectToken(access, id("call"), "chaiowl", [id("acct")]);
  } catch (error) {
    assert(!String(error.stack).includes(token) && !String(error.stack).includes(session), "credential in error");
    throw error;
  }
}
test("control valid lifetime and sanitized JWT failures", () => {
  inspect(1); inspect(60);
  assert.throws(() => inspect(0), /lifetime/);
  for (const extra of [{metadata:session},{attributes:{}},{extra:true},{realName:"Example Person"}])
    assert.throws(() => inspect(60,extra), /schema|private field/);
  assert.throws(() => inspect(60,{}, {kid:session}), /schema/);
});
for (const ttl of [61,600]) test("F-T-011-2 reject " + ttl + " second JWT", () => {
  assert.throws(() => inspect(ttl));
});
function chat(text, extra={}) {
  return parsePrivate(shared.ServerEvent, {v:1, eventId:id("evt"), type:"chat.message",
    message:{id:id("msg"),friendshipId:id("fshp"),from:id("acct"),text,sentAt:"2026-12-18T00:00:00Z",...extra}}, "event");
}
test("control strict fields and typical private values", () => {
  chat("hello");
  for (const field of ["realName","full_name","firstName","email","phone","deviceId","location","lat","lon","userAgent","unknown","ip"])
    assert.throws(() => chat("hello",{[field]:"example"}));
  for (const value of ["a@example.org","+1 (202) 555-0123","192.0.2.1","2001:db8::1","::1"])
    assert.throws(() => chat(value));
});
for (const value of ["ip:2001:db8::1","ip:::1","ip:fe80::a"]) test("F-T-011-3 reject " + value, () => {
  assert.throws(() => chat(value));
});
test("F-T-011-4 isolate child from shared storage without starting any services", async t => {
  const original = { spawn:cp.spawn, server:net.createServer, fetch:globalThis.fetch, env:process.env };
  t.after(() => {
    cp.spawn = original.spawn; net.createServer = original.server; globalThis.fetch = original.fetch;
    process.env = original.env; syncBuiltinESMExports();
  });
  process.env = { DATABASE_URL:"postgres://127.0.0.1:5432/yaarian", REDIS_URL:"redis://127.0.0.1:6379",
    REDIS_PREFIX:"shared:", REDIS_KEY_PREFIX:"shared:" };
  let env;
  net.createServer = () => Object.assign(new EventEmitter(), {
    listen(){queueMicrotask(()=>this.emit("listening"));}, address(){return {port:1234}}, close(cb){cb();}
  });
  cp.spawn = (_cmd,_args,options) => {
    env = options.env;
    return Object.assign(new EventEmitter(), {pid:123,exitCode:null,signalCode:null,kill(){this.emit("exit");}});
  };
  syncBuiltinESMExports();
  globalThis.fetch = async () => Response.json({ok:true});
  await withBackend(async () => {});
  const separateDB = !!env.DATABASE_URL && new URL(env.DATABASE_URL).pathname !== "/yaarian";
  const separatePrefix = [env.REDIS_PREFIX,env.REDIS_KEY_PREFIX].some(x=>x && x !== "shared:");
  assert.deepEqual({separateDB,separatePrefix},{separateDB:true,separatePrefix:true});
});
test("F-T-011-5 reject non-loopback base before fetch", async t => {
  const original = { fetch:globalThis.fetch, env:process.env };
  t.after(()=> {globalThis.fetch=original.fetch;process.env=original.env;});
  process.env = {YAARIAN_E2E_BASE_URL:"http://remote.invalid"};
  let contacted = false;
  globalThis.fetch = async () => {contacted = true; return Response.json({ok:true});};
  await withBackend(async()=>{}).catch(()=>{});
  assert(!contacted);
});
test("F-T-011-5 reject a path changing origin before sending credentials", async t => {
  const original = globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  let forwarded = false;
  globalThis.fetch = async (url,init) => {
    forwarded = url.origin !== local.origin && init.headers.has("Authorization");
    return Response.json({error:"not_found"},{status:404});
  };
  await new HttpClient(local, session).request({method:"GET",path:"//remote.invalid/v1/me/profile"},shared.ProfileCard).catch(()=>{});
  assert(!forwarded);
});
test("F-T-011-6 standalone scanner detects explicit real-name field", () => {
  assert.throws(()=>assertPrivate({realName:"Example Person"},"test"));
});
