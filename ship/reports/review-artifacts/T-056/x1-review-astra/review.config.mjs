import {execFileSync} from "node:child_process"
import {readFileSync} from "node:fs"
const mode=process.env.CASE
const target="projects/yaarian/services/backend/src/"
export default {
 test:{testTimeout:15000, hookTimeout:15000},
 plugins:[{name:"x1",enforce:"pre",transform(src,id){
   if(process.env.MATRIX && id.endsWith(target+"app-body-limit.test.ts"))return {code:src+"\n"+readFileSync("../../../../data/t056x1-a/matrix.ts","utf8"),map:null}
   if (!id.endsWith(target+"app.ts")) return
   let code=src
   if(mode==="base") code=execFileSync("git",["show","27f2f4440073a7f1bb05e019b8bc930d3cbaa705:"+target+"app.ts"],{encoding:"utf8"})
   if(mode==="byte") code=src.replace("16 * 1024;","16 * 1024 + 1;")
   if(mode==="late") code=src.replace("registerSafety(app, services);",`
     app.addHook("onRoute", r => { if (r.url==="/v1/reports"){ r.bodyLimit=32768; console.log("LATE SET",r.url,r.bodyLimit) } })
     registerSafety(app, services);`)
   if(mode==="code") code=src.replace("statusCode < 500 ?",'statusCode === 413 ? "invalid_request" : statusCode < 500 ?')
   if(code===src && mode!=="head") throw Error("no transform")
   return {code:'console.log("LOADED '+mode+'");\n'+code,map:null}
 }}]
}
