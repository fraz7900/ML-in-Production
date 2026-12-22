import {readFileSync} from "node:fs";
import {it,expect} from "vitest";
import {isolatedDatabase,skipDbTests} from "./test-db.js";
it.skipIf(skipDbTests)("H-123 cannot open before either PUT starts",async()=>{
 const src=readFileSync(new URL("./consent-s5b-guards.test.ts",import.meta.url),"utf8");
 const sql=src.match(/const waiting = "([^"]+)"/)![1]!;
 const suite=await isolatedDatabase();
 const clients=await Promise.all([0,1,2].map(()=>suite.pool.connect()));
 const [gate,...waiters]=clients;
 const key=crypto.getRandomValues(new Uint32Array(1))[0]!;
 const lock="SELECT pg_advisory_xact_lock($1::bigint)";
 const pending:Promise<unknown>[]=[];
 try {
   await gate!.query("BEGIN");
   await gate!.query(lock,[key]);
   for(const c of waiters) pending.push(c.query(lock,[key]));
   await expect.poll(async()=> (await suite.pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))",[(gate as any).processID])).rows[0].n).toBe(2);
   expect((await suite.pool.query(sql)).rows[0].n).not.toBe(2);
 } finally {
   await gate!.query("ROLLBACK");
   await Promise.allSettled(pending);
   clients.forEach(c=>c.release());
   await suite.close();
 }
});
