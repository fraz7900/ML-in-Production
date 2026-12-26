// From projects/yaarian with node --import tsx ../../data/astra-a12/settings.mts
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts";
import {readFileSync} from "node:fs";
import {parseEnv} from "node:util";
import assert from "node:assert/strict";
const block = readFileSync("services/backend/README.md","utf8").split("```env\n")[1].split("```")[0];
const printed=parseEnv(block);
const fill=parseEnv(block.replaceAll(/<[^>]+>/g,"z".repeat(32)));
assert.equal(readConfig(fill).DEPLOY_ENV,"staging");
for(const name of ["DISCOVERY_CURSOR_SECRET","LIVEKIT_API_SECRET","LIVEKIT_API_KEY"]){
 const s=printed[name];
 function accepts(value){
   try{return readConfig({...fill,[name]:value})[name]===value}
   catch{return false}
 }
 let n=0;
 for(const literal of [s,"'"+s+"'","  "+s+"    ",s+" # comment",s+s,"q".repeat(32)+s,"\n"+s+"\n",'"'+s+'"',"#\n"+s+"\n#"]){
   assert(!accepts(literal));n++;
   const node=parseEnv(name+"="+literal)[name];
   if(node.includes(s)){assert(!accepts(node));n++}
 }
 const pad="x".repeat(32);
 console.log(name,"intact refused",n);
 for(const [kind,x] of Object.entries({case:'"'+s.toUpperCase()+'"',space:'"'+s.replace(" ","  ")+'"',line:s.replace(" ","\n\n"),both:"<"+pad+">",left:"<"+pad,right:pad+">",middle:pad+"<abc>"})) console.log(kind,accepts(x));
}
