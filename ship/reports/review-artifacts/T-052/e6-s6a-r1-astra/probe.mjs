import { readFileSync } from "node:fs";
export default {test:{testTimeout:15000,hookTimeout:15000}, plugins:[{
 name:"astra",enforce:"pre",transform(code,id) {
  const f=process.env.PROBE;
  const target=f==="bare"?"last-step.test.ts":"last-step-finish.test.ts";
  if(!id.endsWith("/"+target))return;
  const body=readFileSync("../../../../data/t052-s6-a/"+f+".txt","utf8");
  return code.slice(0,code.lastIndexOf("});"))+"\n"+body+"\n});";
 }
}]};
