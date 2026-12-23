import {randomUUID} from "node:crypto";
import {buildApp} from "../projects/yaarian/services/backend/src/app.ts";
import {isolatedDatabase} from "../projects/yaarian/services/backend/src/test-db.ts";
import {migrate, readAccounts} from "../projects/yaarian/services/backend/src/db.ts";

const state = vi.hoisted(() => ({old:true}));
vi.mock("node:fs/promises", async original => {
  const fs = await original();
  return {...fs, readdir: async (...args) => {
    const entries = await fs.readdir(...args);
    return state.old ? entries.filter(e => e !== "028_email_confirmed_at.sql") : entries;
  }};
});

it("keeps a running pre-028 app and stored reports compatible across upgrade and reruns", async () => {
  const db = await isolatedDatabase();
  const logs = [];
  const app = buildApp({...db, log: line => logs.push(line)});
  const {pool} = db;
  const register = async handle => {
    const r = await app.inject({method:"POST",url:"/v1/accounts",payload:{
      installId: randomUUID(), handle, clientVersion:"1.0.0", acceptedTermsVersion:"2026-12-16", declaredAdult:true}});
    expect(r.statusCode).toBe(201);
    return r.json();
  };
  try {
    const a = await register("as_viewer"), b = await register("as_subject");
    expect((await readAccounts(pool,a.accountId)).get(a.accountId)).not.toHaveProperty("email_confirmed_at");
    await pool.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult)
      SELECT 'acct_fill_'||i,'fill_'||i,'2026-12-16',true FROM generate_series(1,10000) i`);
    const node = async () => (await pool.query("SELECT pg_relation_filenode('accounts') AS n")).rows[0].n;
    const before = await node();
    state.old = false;
    await migrate(pool);
    expect(await node()).toBe(before);
    expect((await pool.query("SELECT count(*)::int AS n, count(email_confirmed_at)::int AS c FROM accounts")).rows).toEqual([{n:10002,c:0}]);
    const marker = "1997-04-03T05:06:07.000Z";
    await pool.query("UPDATE accounts SET email_confirmed_at=$1 WHERE id IN ($2,$3)",[marker,a.accountId,b.accountId]);
    await migrate(pool);
    state.old = true;
    await migrate(pool);
    const c = await register("as_after");
    const rows = await readAccounts(pool,a.accountId,b.accountId,c.accountId);
    expect(rows.get(c.accountId).email_confirmed_at).toBeNull();
    for(const u of [a,b]) expect(rows.get(u.accountId).email_confirmed_at.toISOString()).toBe(marker);
    const report = await app.inject({method:"POST",url:"/v1/reports",headers:{authorization:"Bearer "+a.sessionToken},
      payload:{targetAccountId:b.accountId,context:"profile",category:"other"}});
    expect(report.statusCode).toBe(204);
    const saved = (await pool.query("SELECT * FROM reports")).rows;
    expect(saved).toHaveLength(1);
    expect(logs.join("")).toContain("/v1/reports");
    expect(JSON.stringify([saved,logs,c,report.body])).not.toMatch(/1997-04-03|email_?confirmed/i);
  } finally { await app.close(); await db.close(); }
},40000);
