import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
const mode = process.env.REVIEW;
const changes = {
  terminal:["calls/routes.ts",'if (!result) throw new HttpError(404, "not_found");','if (!result) throw new HttpError(409, "conflict");'],
  quiet:["consent/facts.ts",'if (!row) throw new HttpError(500, "internal");','if (!row) throw new HttpError(404, "not_found");'],
  wrong:["calls/routes.ts","      await decideRing(db, services, friendshipId, me);","      await decideRing(db, services, friendshipId, me).catch(() => { throw new HttpError(409, 'conflict'); });"],
  swallow:["calls/routes.ts",'if (!(error instanceof HttpError && error.status === 404 && error.code === "not_found")) throw error;', 'void error;'],
  notice:["consent/routes.ts","if (state.mutual && !wasEnabled) {","if (!body.enabled || (state.mutual && !wasEnabled)) {"],
};
const base = ["calls/routes.ts","consent/confirmation.ts","consent/facts.ts","consent/off.ts","consent/ordering.ts","consent/routes.ts","consent/v3.ts","friends.ts"];
export default {
  test:{testTimeout:15000,hookTimeout:15000},
  plugins:[{name:"delta",enforce:"pre",transform(code,id){
    const path=id.split("/services/backend/src/")[1];
    if (!path) return;
    let marker="LOADED "+mode+" "+path;
    if ((mode==="base" || mode==="prior") && base.includes(path)) {
      code=execFileSync("git",["show",(mode==="base"?"27f2f444":"8db07ae8")+":projects/yaarian/services/backend/src/"+path],{encoding:"utf8"});
    } else if(mode==="trace" && path==="calls/routes.ts") {
      code=code.replace("  await lockPairKeys(db, [initial.caller, initial.callee]", `  if(viewerId && live) globalThis.actionPid=(await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
  await lockPairKeys(db, [initial.caller, initial.callee]`);
    } else if(mode==="trace" && path==="test-call-ends.ts") {
      code=code.replace("      await before();",`      const waiting=await pool.query("SELECT pid,query FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))",[pid]);
      if(waiting.rowCount!==1 || waiting.rows[0].pid!==globalThis.actionPid || !waiting.rows[0].query.includes("pg_advisory_xact_lock_shared($1, $2)")) throw new Error("wrong waiter");
      console.log("EXACT WAITER",globalThis.actionPid,waiting.rows[0].query);
      globalThis.actionPid=undefined;
      await before();`);
    } else if(mode==="limits" && path==="limits.ts") {
      code=code.replace("if (count > LIMITS[operation]) throw", 'if (count > LIMITS[operation]) console.log("LIMIT 429",operation,count); if (count > LIMITS[operation]) throw');
    } else if (changes[mode]?.[0]===path) {
      const [,a,b]=changes[mode];
      if(code.split(a).length!==2) throw Error("wrong number of targets "+path);
      code=code.replace(a,b);
    } else if (path==="t1-ended-pair.test.ts" && process.env.EXTRA==="1") {
      code=code.trim().slice(0,-3)+readFileSync(resolve("../../../../data/t052-t1r2-a/probe.ts"),"utf8")+"\n});";
    } else return;
    return {code:"console.log("+JSON.stringify(marker)+");\n"+code,map:null};
  }}]
};
