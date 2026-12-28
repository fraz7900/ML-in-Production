import assert from "node:assert/strict";
import {randomBytes, randomUUID} from "node:crypto";
import {validateHeaderName, validateHeaderValue} from "node:http";
import {registerHooks} from "node:module";
registerHooks({resolve(name, context, next) {
  if (name === "zod") return next(name, {...context, parentURL:new URL("../../projects/yaarian/package.json",import.meta.url).href});
  return next(name,context);
}});
const s = await import("./dist/index.js");
const ids = Object.keys(s).filter(n => /(?:Id|Identity)$/.test(n) && s[n].safeParse);
const samples = {
  AccountId:"acct", FriendRequestId:"freq", FriendshipId:"fshp", MessageId:"msg", CallId:"call",
  ReportId:"rpt", EventId:"evt", FileId:"fil", CallParticipantIdentity:"cp", TalkRequestId:"treq"
};
const sets = {InstallId:[randomUUID()], IntroPromptId:s.IntroPromptId.options, TalkPromptId:s.TalkPromptId.options};
for (const [n,p] of Object.entries(samples)) sets[n] = [s.newOpaqueId(p), ...Array.from({length:43},(_,i)=>p+"_"+"0".repeat(22+i))];
assert.deepEqual(ids,Object.keys(sets).sort());
for (const [name,values] of Object.entries(sets)) for (const v of values) {
  assert.equal(s[name].parse(v),v);
  assert.equal(s.UploadKey.safeParse(v).success,false);
  assert.equal(s.FileId.safeParse(v).success,name==="FileId");
}
console.log("IDs",ids,"prompt lengths", [...new Set([...sets.IntroPromptId,...sets.TalkPromptId].map(x=>x.length))]);
validateHeaderName(s.UPLOAD_KEY_HEADER);
for (let i=0;i<1000;i++) {
  const k=randomBytes(16).toString("base64url");
  assert.equal(s.UploadKey.parse(k),k);
  validateHeaderValue(s.UPLOAD_KEY_HEADER,k);
  for (const id of ids) assert.equal(s[id].safeParse(k).success,false);
}
const alphabet="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_";
let cases=0;
for (let j=0;j<22;j++) for (const ch of [...Array.from({length:256},(_,i)=>String.fromCharCode(i)),"\u2028","\u2029","\u200b","😀","Ａ","\ud800"]) {
  const k="A".repeat(j)+ch+"A".repeat(21-j);
  const ok=alphabet.includes(ch);
  assert.equal(s.UploadKey.safeParse(k).success,ok);
  assert.equal(s.FileId.safeParse("fil_"+k).success,ok);
  if(ok) validateHeaderValue(s.UPLOAD_KEY_HEADER,k);
  cases++;
}
assert.equal(s.FileId.safeParse([sets.FileId[0]]).success,false);
const noncanonical="A".repeat(21)+"B";
assert.equal(s.UploadKey.parse(noncanonical),noncanonical);
assert.equal(Buffer.from(noncanonical,"base64url").toString("base64url"),"A".repeat(22));
console.log(cases,"single substitutions per schema, 1000 generated keys, Node header validation passed. Key comparison must preserve literal text.");
const targetAccountId=sets.AccountId[0];
for (const context of ["profile","chat","call"]) {
  assert(s.Report.safeParse({targetAccountId,context,category:"other"}).success);
}
console.log("All three Report contexts allow a report with no messageId or callId");
