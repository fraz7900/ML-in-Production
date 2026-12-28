// Eight callers of testDatabaseUrl(name) at the same moment for a database that does not exist. Which SQLSTATEs do the losers meet?
import { testDatabaseUrl } from "../../projects/yaarian/services/backend/src/test-db.ts";

process.env.NODE_ENV = "test";
const name = "yaarian_t052s1r4o_race_test";
const start = Date.now();
const all = await Promise.allSettled(Array.from({ length: 8 }, () => testDatabaseUrl(name)));
console.log(all.map((r) => r.status === "fulfilled" ? r.value.pathname : String(r.reason)), `${Date.now() - start} ms`);
for (const bad of ["postgres", "yaarian", "", "yaarian_live_test", "yaarian_a_test; DROP DATABASE x", "yaarian_a_test?host=x", "yaarian_a\n_test", "yaarian_a_test\n"]) {
  console.log(JSON.stringify(bad), await testDatabaseUrl(bad).then((u) => `REACHED ${u.pathname}`, (e: Error) => `refused: ${e.message}`));
}
process.env.YAARIAN_TEST_DATABASE = name;
console.log("no name:", (await testDatabaseUrl()).pathname, "| undefined:", (await testDatabaseUrl(undefined)).pathname);
