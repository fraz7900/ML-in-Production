import {registerHooks} from "node:module";
import {execFileSync} from "node:child_process";
import {stripTypeScriptTypes} from "node:module";
registerHooks({load(url,ctx,next){
 if(url.endsWith("/services/backend/src/app.ts")||url.endsWith("/services/backend/src/config.ts")){
  const name=url.slice(url.indexOf("projects/yaarian/"));
  const source=execFileSync("git",["show","15a85acf:"+name],{encoding:"utf8"});
  console.log("BASE LOADED",name);
  return {shortCircuit:true,format:"module",source:stripTypeScriptTypes(source,{mode:"transform"})};
 }
 return next(url,ctx);
}});
