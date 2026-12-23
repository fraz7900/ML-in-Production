import { createHash, randomUUID } from "node:crypto";

import {
  CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, ExistingAccountValue, FriendRequest, RegisterResponse,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { EVENT_PROTOCOL } from "../../projects/yaarian/services/backend/src/delivery.js";
import { PairLockScenario, type Role } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../../projects/yaarian/services/backend/src/test-db.js";
import { REGISTRATION_BUDGET_MS, registerAccount } from "../../projects/yaarian/services/backend/src/auth/replace.js";

const sha256 = (value: string, encoding: "hex" | "base64url" = "hex") =>
  createHash("sha256").update(value).digest(encoding);
const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
const body = (installId: string, handle: string) =>
  ({ installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
// The account key of `$1`, shared, as every action of a person with that account takes it.
const SHARE_KEY = "SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts WHERE id = $1";
const REPLACEMENT_KEY = "SELECT pg_advisory_xact_lock(0, 0)";

describe.skipIf(skipDbTests)("T-048 S3a: a phone may close its old account and make a new one", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  let origin: string;
  let handles = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db });
    origin = await app.listen({ host: "127.0.0.1", port: 0 });
    redis = new Redis(db.config.REDIS_URL);
  });
  // The tests register more often than real phones may in a minute: each starts with fresh counters.
  const forgetLimits = async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  beforeEach(forgetLimits);
  afterAll(async () => {
    await app?.close();
    await redis?.quit();
    await db?.close();
  });

  const handle = () => `rp_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;
  const register = (installId: string, name: string, close?: string, target = app) => target.inject({ method: "POST",
    url: "/v1/accounts", headers: close === undefined ? {} : { [CLOSE_ACCOUNT_HEADER]: close },
    payload: body(installId, name) });
  const created = async (installId: string = randomUUID(), name = handle(), close?: string) => {
    const response = await register(installId, name, close);
    expect(response.statusCode, response.body).toBe(201);
    return RegisterResponse.parse(response.json());
  };
  const call = (user: RegisterResponse, method: HTTPMethods, url: string, payload?: object) => app.inject({
    method, url, headers: { authorization: `Bearer ${user.sessionToken}` }, ...(payload ? { payload } : {}) });
  const succeed = async (user: RegisterResponse, method: HTTPMethods, url: string, payload?: object) => {
    const response = await call(user, method, url, payload);
    expect(response.statusCode, `${method} ${url} ${response.body}`).toBeLessThan(300);
    return response;
  };
  // A saved profile is the plainest use of an account.
  const use = (user: RegisterResponse) =>
    succeed(user, "PUT", "/v1/me/profile", { interests: ["music"], languages: ["en"] });
  const signedIn = async (user: RegisterResponse) => (await call(user, "GET", "/v1/me/call-settings")).statusCode;
  // What a registration could write: every account and every sign-in of the suite.
  const written = async () => (await db.pool.query(`SELECT
    (SELECT json_agg(a ORDER BY a.id) FROM accounts a) AS accounts,
    (SELECT json_agg(s ORDER BY s.token_hash) FROM sessions s) AS sessions`)).rows[0];
  // A refusal: nothing written. Returns the reply.
  const refused = async (status: number, error: string, installId: string, name = handle(), close?: string) => {
    const before = await written();
    const response = await register(installId, name, close);
    expect([response.statusCode, response.json()]).toEqual([status, { error }]);
    expect(await written()).toEqual(before);
    return response;
  };
  // The refusal that asks: returns the value that would confirm it.
  const asked = async (installId: string, close?: string) => {
    const response = await refused(409, "conflict", installId, handle(), close);
    expect(response.headers["cache-control"]).toBe("no-store");
    return ExistingAccountValue.parse(response.headers[HEADER]);
  };
  const row = async (id: string) => (await db.pool.query<{ status: string; handle: string; line_id: string | null;
    install_hash: string | null; closed_at: Date | null }>("SELECT * FROM accounts WHERE id = $1", [id])).rows[0]!;
  const request = async (from: RegisterResponse, to: RegisterResponse) => FriendRequest.parse((await succeed(from,
    "POST", "/v1/friend-requests", { to: to.accountId, introPromptId: "new_here" })).json()).id;
  const act = (user: RegisterResponse, requestId: string, action: "accept" | "decline" | "cancel") =>
    succeed(user, "POST", `/v1/friend-requests/${requestId}/actions`, { requestId, action });
  const report = (by: RegisterResponse, of: RegisterResponse) => succeed(by, "POST", "/v1/reports",
    { targetAccountId: of.accountId, context: "profile", category: "harassment" });


  it.each([["/v1/me/profile",'profile_set AS "profileSet"'],["/v1/me/call-settings",'quiet_hours AS "quietHours"']])('same handle claimed while GET %s is between its two reads',async(url,marker)=>{
    const phone=randomUUID(), user=await created(phone)
    await use(user)
    const yes=await asked(phone)
    const query=db.pool.query.bind(db.pool)
    let reached=false
    const spy=vi.spyOn(db.pool,'query').mockImplementation(async(sql,...args)=>{
      if(!reached && typeof sql==='string' && sql.includes(marker)){
        reached=true
        await created(phone,user.handle,yes)
      }
      return query(sql,...args)
    })
    try {
      const res=await call(user,'GET',url)
      expect(reached).toBe(true)
      expect([res.statusCode,res.json()]).toEqual([401,{error:'unauthorized'}])
      const after=await call(user,'GET',url)
      expect([after.statusCode,after.body]).toEqual([res.statusCode,res.body])
    } finally {spy.mockRestore()}
  })
  it('pending in either direction until expiry with 404 for both parties',async()=>{
    const phone=randomUUID(), old=await created(phone), a=await created(), b=await created()
    const outgoing=await request(old,a), incoming=await request(b,old)
    await created(phone,old.handle,await asked(phone))
    for (const [user,id,actions] of [[a,outgoing,['accept','decline']],[b,incoming,['cancel']]] as const) {
      expect((await succeed(user,'GET','/v1/friend-requests')).json().items).toMatchObject([{id,status:'pending'}])
      for(const action of actions) expect((await call(user,'POST','/v1/friend-requests/'+id+'/actions',{requestId:id,action})).statusCode).toBe(404)
    }
  })
  it('two identical confirmations, then delayed retry after use',async()=>{
    const phone=randomUUID(), old=await created(phone)
    await use(old)
    const yes=await asked(phone)
    const both=await Promise.all([created(phone,old.handle,yes),created(phone,old.handle,yes)])
    const living=both[(await row(both[0].accountId)).status==='active'?0:1]
    await use(living)
    expect((await refused(409,'conflict',phone,old.handle,yes)).headers[HEADER]).toBeTruthy()
    expect(await signedIn(living)).toBe(200)
  })
  it('save starts after closing UPDATE, before commit',async()=>{
    const phone=randomUUID(), old=await created(phone)
    const s=new PairLockScenario(db)
    try{
      const holder=s.role('holder'),newRole=s.role('new'),save=s.role('save')
      const gate=await s.hold(holder,["LOCK TABLE sessions IN SHARE ROW EXCLUSIVE MODE"])
      // Sessions DELETE also waits here, so use a trigger on INSERT instead.
      await gate.release()
      await db.pool.query("CREATE TABLE local_gate(i int); CREATE FUNCTION gate_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN INSERT INTO local_gate VALUES(1); RETURN NEW; END $$; CREATE TRIGGER local_wait BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION gate_fn()")
      const h=await s.hold(holder,["LOCK TABLE local_gate IN SHARE MODE"])
      const replacing=await s.park(newRole,()=>s.send(newRole,'POST','/v1/accounts',undefined,body(phone,old.handle)),holder)
      const saving=await s.park(save,()=>s.send(save,'PUT','/v1/me/profile',old,{interests:['music'],languages:['en']}),newRole)
      await h.release()
      expect([(await replacing.promise).statusCode,(await saving.promise).statusCode]).toEqual([201,401])
    }finally{await s.finish()}
  })

  it("own reads before and after profile setup and suspension",async()=>{
    const user=await created()
    const reads=async()=>Promise.all(["/v1/me/profile","/v1/me/call-settings"].map(async url=>(await call(user,"GET",url)).statusCode))
    expect(await reads()).toEqual([404,200])
    await use(user)
    expect(await reads()).toEqual([200,200])
    await db.pool.query("UPDATE accounts SET status='suspended' WHERE id=$1",[user.accountId])
    expect(await reads()).toEqual([401,401])
  })
})
