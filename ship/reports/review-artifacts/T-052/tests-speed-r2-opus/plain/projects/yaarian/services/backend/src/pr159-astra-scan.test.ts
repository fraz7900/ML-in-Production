// Copy beside lock-sites.ts and run vitest run src/pr159-astra-scan.test.ts.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";
it("1786 a friendship FOR UPDATE cannot substitute for the call-row lock",()=>{
  const read=(file:string)=>readFileSync(new URL("./"+file,import.meta.url),"utf8");
  const route=read("calls/routes.ts");
  const changed=route.replace(")) FOR UPDATE\", [id, live]", "))\", [id, live]");
  expect(changed).not.toBe(route);
  const mutant=changed.replace("WHERE id = $1\", [call.friendship_id]", "WHERE id = $1 FOR UPDATE\", [call.friendship_id]");
  expect(mutant).not.toBe(changed);
  const failures=(source:string)=>s0Violations(new Map([["calls/routes.ts",source],["db.ts",read("db.ts")]]))
    .filter(v=>v.rule.startsWith("S0-9"));
  expect(failures(route)).toEqual([]);
  expect(failures(changed)).not.toEqual([]);
  expect(failures(mutant)).not.toEqual([]);
});
