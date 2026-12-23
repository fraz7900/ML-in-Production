// From repository root after npm ci in projects/yaarian. Only writes new copies under data.
import {readFileSync, writeFileSync, mkdtempSync,cpSync, symlinkSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {resolve} from "node:path";
const ya=resolve("projects/yaarian"), src=ya+"/packages/shared/src", dir=mkdtempSync("data/astra193-");
symlinkSync(ya+"/node_modules",dir+"/node_modules","dir");
const read=name=>readFileSync(src+"/"+name+".ts","utf8");
function check(label,file="talk",old="",replacement=""){
 const root=mkdtempSync(dir+"/test-");
 cpSync(src,root+"/src",{recursive:true});
 writeFileSync(root+"/package.json",'{"type":"module"}');
 const initial=read(file), mutant=initial.replace(old,replacement);
 if (old && initial===mutant) throw Error(label);
 writeFileSync(root+"/src/"+file+".ts",mutant);
 console.log("CASE",label);
 const result=spawnSync(ya+"/node_modules/.bin/vitest",["run","--no-cache"],{cwd:resolve(root),stdio:"inherit"});
 if(result.error||result.signal) throw Error(String(result.error||result.signal));
 console.log("RESULT",label,result.status);
}
check("baseline");
const code=read("talk").split("\n");
for(const n of [267,268,269,270,271,272,278,280,281,282,294,295,296,302,303,304,305,307,308,309,320]){
 const line=code[n-1]; if(!line.includes("facts.")) throw Error(line);
 // Anchor duplicate guards by their position
 const before=code.slice(0,n-1).join("\n")+"\n";
 check("remove "+n+" "+line.trim(),"talk",before+line,before);
}
check("remove session","talk","!facts.sessionAllowed","false");
check("remove identity","talk","!facts.identityBound","false");
for(const term of ["request.id === call.requestId","request.kind === call.kind","request.requester === call.caller","request.recipient === call.callee"]){
 check("omit "+term,"talk",term,"true");
}
check("credential after binding","talk","  credential,\n  [!facts.requestBindingValid, \"binding_invalid\"],","  [!facts.requestBindingValid, \"binding_invalid\"],\n  credential,");
check("friend wrapper ignores quiet hours","talk","CallRingFacts.parse(input)","{...CallRingFacts.parse(input),calleeInQuietHours:false}");
check("friend rule loses quiet hours","calls",'facts.calleeInQuietHours ? "quiet_hours" : null','null');
check("friend rule reorders refusals","calls",'if (!facts.areFriends) return "not_friends";\n  if (facts.blockedEitherWay) return "blocked";','if (facts.blockedEitherWay) return "blocked";\n  if (!facts.areFriends) return "not_friends";');
check("accept free prompt on read","talk","    ...requestChoice,","    ...requestChoice, promptId: z.string(),");
check("any string push id","notifications","requestId: TalkRequestId","requestId: z.string()");
check("allow extra envelope reason","talk","    status: TalkRequestStatus,","    status: TalkRequestStatus, declineReason: z.string().optional(),");
check("open stage inspected before kind","talk","const kind = CallKind.safeParse(input.kind);","void input.facts; const kind = CallKind.safeParse(input.kind);");
