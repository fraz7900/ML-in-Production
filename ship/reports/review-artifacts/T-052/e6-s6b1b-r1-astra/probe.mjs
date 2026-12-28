import {readFileSync} from "node:fs";
const tests=readFileSync(new URL("./probe.txt",import.meta.url),"utf8");
export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{
 name:"add-probes",enforce:"pre",transform(code,id){
 if(id.endsWith("/erase/loop-all.test.ts"))return code.slice(0,code.lastIndexOf("});"))+tests+"\n});"
 }}]}
