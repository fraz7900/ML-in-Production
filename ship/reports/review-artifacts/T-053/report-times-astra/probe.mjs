import {readFileSync} from "node:fs"
const old = process.env.ASTRA_BASE === "yes"
export default {
  test: { testTimeout: 15000, hookTimeout: 15000 },
  plugins: [{
    name:"astra-report-times", enforce:"pre",
    transform(code,id){
      if(old && id.endsWith("/src/staff/test-read-fixtures.ts")) return readFileSync("../../../../data/t053-rt-a/base.ts","utf8")
      if(!id.endsWith("/src/staff/k3n-repro.test.ts")) return
      const start=code.indexOf('  it("782:')
      const end=code.indexOf('  it("lostRetry',start)
      if(start<0 || end<0) throw Error("782 not found")
      return `import {vi} from "vitest";
import {newOpaqueId} from "@yaarian/shared";
import {listReports} from "./read.js";
import {livePairOf} from "./report.js";
`+code.slice(0,start)+readFileSync("../../../../data/t053-rt-a/probes.ts","utf8")+code.slice(end)
    }
  }]
}
