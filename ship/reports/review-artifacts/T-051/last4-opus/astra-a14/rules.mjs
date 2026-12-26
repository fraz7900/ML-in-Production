import {Bio,bioProblem,tidyBio,ProfileUpdate,ProfileCard,FriendshipOpener,FriendRequestCreate} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/packages/shared/dist/index.js";
import assert from "node:assert/strict";
import {isIP} from "node:net";
import {createRequire} from "node:module";
import {readFileSync, writeFileSync} from "node:fs";
const require=createRequire(new URL("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/package.json",import.meta.url));
const t=require("typescript");
const at=(ref,file)=>readFileSync(ref+"-"+file+".ts","utf8");
function old(ref,file){
 const js=t.transpileModule(at(ref,file),{compilerOptions:{target:t.ScriptTarget.ES2022,module:t.ModuleKind.CommonJS}}).outputText;
 const out={};
 new Function("exports","require",js)(out,x=>x.startsWith("./")?old(ref,x.slice(2,-3)):require(x));
 return out;
}
const b1=old("6296d1a4","bio"),pre=old("0d21de63","friends");
const accountId="acct_"+"A".repeat(22),profile={languages:["en"],interests:[]};
const write=bio=>ProfileUpdate.safeParse({...profile,bio}).success;
const read=bio=>ProfileCard.safeParse({...profile,accountId,handle:"quiet_owl",bio}).success;
const initial=old("0d21de63","profiles");
const q={to:accountId,introPromptId:"ask_tea"};
console.log("version",process.version,process.versions.unicode,"pre-T055/new create question",pre.FriendRequestCreate.safeParse(q).success,FriendRequestCreate.safeParse(q).success);
for(const s of ["Teacher 2010-2015, 2 kids","0300*123*4567","Words","example.com"]) console.log("b1 alone vs joined",s,b1.bioProblem(s),bioProblem(s));
for(const k of ["extra","__proto__","constructor","hasOwnProperty","toString","opener","text"]){
 for(const [schema,obj] of [[ProfileUpdate,profile],[FriendRequestCreate,q],[FriendshipOpener,{askedBy:accountId,introPromptId:"ask_tea"}],[ProfileCard,{...profile,accountId,handle:"quiet_owl",bio:"Test"}]]){
 assert.equal(schema.safeParse(JSON.parse(JSON.stringify({...obj,[k]:"secret"}))).success,false,k);
 }}
console.log("unknowns rejected, old card readable",initial.ProfileCard.safeParse({...profile,accountId,handle:"quiet_owl"}).success,read(undefined));
assert(write(null)&&write(undefined)&&!write("")&&!read(null)&&read("example.com")&&!write("example.com"));
const examples=["192.0.2.1","2001:db8::1","test@[192.0.2.1]","test@[IPv6:2001:db8::1]","192.0.2.1/chat","test@example.org","0300$123$4567","0300₨123₨4567","0300﷼123﷼4567"];
for(const s of examples)console.log(s,isIP(s),bioProblem(s),Bio.safeParse(s).success,write(s),read(s));
const digits=(n,s)=>Array.from(s,x=>x==="-"?x:String.fromCodePoint(n+Number(x))).join("");
const years=[],signs=[];let rows=0,signCount=0;
for(let i=0;i<=0x10ffff;i++){
 const letter=String.fromCodePoint(i);
 if(/[\p{P}\p{Sc}\p{Sm}\p{Sk}]/u.test(letter)){
 signCount++;if(write(tidyBio("0300"+letter+"123"+letter+"4567")))signs.push([i.toString(16),letter.normalize("NFKD")])
 }
 if(!/\p{Nd}/u.test(letter))continue;
 const n=i;while(/\p{Nd}/u.test(String.fromCodePoint(i+1)))i++;
 for(let j=n;j<=i;j+=10){
 rows++;if(!write(digits(j,"2010-2015")))years.push(j.toString(16));
 assert(!write(digits(j,"03001234567")))
 }
}
console.log("Nd rows",rows,"year errors",years,"signs",signCount,"accepted",signs);
const h="/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/node_modules/hermes-compiler/hermesc/linux64-bin/hermesc";
const reg=readFileSync("h.txt","utf8");
assert(reg.includes("0x116d0-0x116e3"));
console.log("Hermes Nd also includes 116d0 to 116e3");
const raw=readFileSync("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/packages/shared/dist/bio.js","utf8");
const {code}=require("@babel/core").transformSync(raw,{babelrc:false,configFile:false,filename:"bio.js",presets:[require.resolve("babel-preset-expo")],caller:{name:"metro",platform:"android",engine:"hermes",isDev:false}});
writeFileSync("android.js",code);
const transformed={};
new Function("exports","require",code)(transformed,require);
console.log("Expo Android transform, testing emitted JS on Node");
let seed=533,checks=0;
const random=n=>(seed=(Math.imul(1664525,seed)+1013904223)>>>0)%n;
const alphabet=Array.from(" 🌧️@\n.20\u0000\u200c\u200d\u2067\u202e\ud800\udc00\u00ad\uFFFD\u0301र漢あاa/_\u0300\u20e3\u2189\u1160\uFEFF\u3002");
for(let k=0;k<30000;k++){
 const s=Array.from({length:random(170)},()=>alphabet[random(alphabet.length)]).join("");
 const v=tidyBio(s);assert.equal(tidyBio(v),v);assert.equal(transformed.tidyBio(s),v);
 const answer=bioProblem(v);assert.equal(transformed.bioProblem(v),answer);assert.equal(Bio.safeParse(v).success,answer===null);checks++
}
console.log(checks,"agreed");
for(const s of ["1"+",".repeat(153)+"123456","1"+",".repeat(313)+"123456","👨".repeat(160),"\ufdfa".repeat(160),"\ufdfa".repeat(320),"a"+"\u0301".repeat(159),"a"+"\u0301".repeat(319),"a."+"a".repeat(158),"2010-".repeat(64),"1".repeat(320),"a".repeat(1000000)]){
 const f=()=>Bio.safeParse(s);f();const times=[];
 for(let k=0;k<100;k++){let start=performance.now();f();times.push(performance.now()-start)}
 times.sort((a,b)=>a-b);console.log(s.slice(0,3),s.length,bioProblem(s),"ms p50 p99",times[50].toFixed(3),times[99].toFixed(3))
}
