// Run only the named cases. Vitest transforms copies in memory, leaving source files intact.
import { readFileSync } from 'node:fs'
export default {plugins:[{
  name:"attendance-review", enforce:"pre",
  transform(code,id) {
    if (id.endsWith("/src/rooms/attendance.ts")) {
      let site=0
      return code.replaceAll("db.query(SET_LIMITS, RECORD_LIMITS)", () =>
        "db.query(SET_LIMITS, globalThis.noLock === "+(++site)+" ? ['0','500'] : RECORD_LIMITS)")
    }
    if(id.endsWith("/src/rooms/join-check.ts")){
      return code.replace(">= RECORD_NEEDS_JOIN_TIME_MS",">= (globalThis.short ? 800 : RECORD_NEEDS_JOIN_TIME_MS)")
    }
    if (id.endsWith("/src/attendance.test.ts")) {
      return code.trimEnd().slice(0,-3)
        .replace('it("S4c-8: the record, the leave and the closing pass give up a locked table by the lock limit", async () => {',
          'it.each([1,2,3])("review lock mutant %i", async (n) => { globalThis.noLock=n;')
        .replace('afterEach(() => {','afterEach(() => {globalThis.noLock=0; globalThis.short=false;')
        .replace('await records[table]!', 'globalThis.short=true; await records[table]!') +
        readFileSync("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/s4c-astra-r1/extra.txt","utf8") + "\n});"
    }
  }
}]}
