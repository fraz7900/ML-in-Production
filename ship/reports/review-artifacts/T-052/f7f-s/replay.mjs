import {readFileSync,writeFileSync,appendFileSync} from "node:fs";
import {resolve} from "node:path";
import {spawnSync} from "node:child_process";
import assert from "node:assert/strict";
const backend=resolve("projects/yaarian/services/backend");
const here=resolve("data/f7f-s");
const story="safety/erase/f7-story.test.ts", clock="safety/erase/f7-clock.test.ts";
const f7=["src/"+story,"src/"+clock];
const ended="safety/erase/ended.ts", routes="safety/routes.ts";
const jobs={
  skew:[routes,'m.sent_at::text AS sent_at',"(m.sent_at + interval '1 microsecond')::text AS sent_at",[f7[1],"-t","case 5: report",]],
  miss:[routes,'const callEnded = endedAtSql("f", "$3");',
    'if (evidence && !missOnce) {missOnce=true; logS("first read, skip INSERT, 204"); return;} const callEnded = endedAtSql("f", "$3");',[f7[1],"-t","case 5: report"]],
  early:[ended,'  ${friendship}.removed_at,\n  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a)',
   '  CASE WHEN ${friendship}.removed_at IS NOT NULL THEN ${friendship}.since END,\n  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a)'],
  never:["safety/erase/loop.ts",'       ORDER BY ${ended} ASC, f.id ASC\n       LIMIT $1',
    '         AND EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)\n       ORDER BY ${ended} ASC, f.id ASC\n       LIMIT $1'],
  caller:[routes,'const callEnded = endedAtSql("f", "$3");','const callEnded = endedAtSql("f", "c.caller");'],
  suspension:[ended,'  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),',
    "  (SELECT min(a.barred_at) + interval '24 hours' FROM accounts a WHERE a.status = 'suspended' AND a.id IN (${friendship}.account_a, ${friendship}.account_b)),\n  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),"],
  lost:[routes,'if (body.messageId && !evidence) throw new HttpError(404, "not_found");',
    `if (body.messageId && !evidence) {
        if (!lostOnce) {
          lostOnce=true;
          await new Promise(resolve => setTimeout(resolve, 320));
          return;
        }
        throw new HttpError(404, "not_found");
      }`,[f7[1],"-t","case 5: erase"]],
  truncated:["chat.ts","listResponse(ChatMessage, rows.map","listResponse(ChatMessage, rows.slice(1).map",[f7[0],"-t","case 2:|case 9:"]]
};
const extra={
 caller:[story,'"/v1/calls", d,','"/v1/calls", l,','action(l, callId, "decline")','action(d, callId, "decline")',[f7[0],"-t","case 1: (D deletes with|D blocks)"]],
 truncated:[story,'expect(await chat.view()).toEqual(agedView(open, 96));','expect(await chat.view()).toEqual(agedView(open, 96));\n    expect(JSON.parse((await chat.view())[0]![1]).items).toHaveLength(2);',null,null,[f7[0],"-t","case 2:"]],
 lost:[clock,'const reply = await due.report();',`const reply = await due.report();
          logS("report "+JSON.stringify(reply)+" rows="+(await pool.query("SELECT count(*) AS n FROM reports")).rows[0].n);
          if (process.env.S_STRICT) expect(reply).toEqual(missing);`,null,null,[f7[1],"-t","case 5: erase"]]
};
const env={...process.env,YAARIAN_DB_TESTS:"1",YAARIAN_TEST_DATABASE:"yaarian_f7fs_test"};
delete env.DATABASE_URL; delete env.REDIS_URL; delete env.S_STRICT;
for(const arg of process.argv.slice(2)){
 const [id,mode="f7"]=arg.split(".");
 const [file,a,b,tests=f7]=jobs[id];
 const prefix=here+"/"+arg;
 const saved=new Map();
 const edit=(name,fn)=>{
   const path=backend+"/src/"+name;
   const original=readFileSync(path,"utf8");
   assert.equal(original,spawnSync("git",["show","HEAD:projects/yaarian/services/backend/src/"+name],{encoding:"utf8"}).stdout);
   const changed=fn(original);
   saved.set(path,original);
   writeFileSync(path,changed);
 };
 function sub(s,x,y){assert.equal(s.split(x).length,2,x);return s.replace(x,()=>y);}
 writeFileSync(prefix+".loaded","");
 const mark='import {appendFileSync as logFileS} from "node:fs";\nconst logS=(message:string)=>logFileS('+JSON.stringify(prefix+".loaded")+',message+"\\n");\n';
 const log=s=>{console.log(arg,s);appendFileSync(here+"/runs.log",arg+" "+s+"\n");};
 try {
   if(mode!=="control") edit(file,s=>mark+'let missOnce=false; logS("loaded '+id+'");\n'+(id==="lost"?"let lostOnce=false;\n":"")+sub(s,a,mode==="raw"?b.replace("lostOnce=true;",`lostOnce=true;
          logS(JSON.stringify((await db.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND classid=81045 AND objid=7 AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND NOT granted) AS waiting, (SELECT count(*) FROM reports) AS reports")).rows));
          logS("return without INSERT, then 204");`):b));
   let args=tests;
   if(mode==="older") args=["src/safety/erase/","--exclude","**/f7-*.test.ts"];
   if(mode==="probe" || mode==="control" || (id==="lost" && mode==="f7")){
      const [name,x,y,p,q,list]=extra[id];
      edit(name,s=>(id==="lost"?mark:"")+(p?sub(sub(s,x,y),p,q):sub(s,x,y)));
      args=list;
   }
   if(id==="lost" && mode==="probe") env.S_STRICT="1"; else delete env.S_STRICT;
   const result=spawnSync("../../node_modules/.bin/vitest",["run","--maxWorkers=1","--no-fsModuleCache","--reporter=verbose",...args],{cwd:backend,env,encoding:"utf8"});
   writeFileSync(prefix+".log",result.stdout+result.stderr);
   log("exit="+result.status+" "+(result.stdout.match(/Tests +[^\n]+/g)?.at(-1)??"see log"));
   assert.equal(result.status,1);
   const output=result.stdout+result.stderr;
   assert.match(output,/Tests\s+[1-9]\d* failed/);
   assert.match(output,/AssertionError:/);
   const expected={lost:"5: erase",truncated:"2:",caller:"1: D deletes",miss:"5: report",skew:"5: report"}[id];
   assert(output.split("\n").some(line=>line.includes("FAIL ") && line.includes("F7 case "+expected)));
   log("confirmed failed test and AssertionError, case "+expected);
   if(mode!=="control")assert(readFileSync(prefix+".loaded","utf8").includes("loaded "+id));
 } finally {
   for(const [path,original] of saved)writeFileSync(path,original);
   for(const [path,original] of saved)assert.equal(readFileSync(path,"utf8"),original);
   log("restored "+saved.size+" file(s), byte checked");
 }
}
